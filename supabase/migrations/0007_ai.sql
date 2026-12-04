-- ════════════════════════════════════════════════════════════════════════════
-- DentoSys v2 — 0007: AI assistant.
--   • Patient "Quick look" AI brief (cached per patient in ai_summaries)
--   • "Ask DentoSys" chat over the clinic's own data
-- One shared daily allowance per organisation (summaries + questions):
--   trial 3 · starter 5 · growth (Pro) 10 · enterprise 30   (see app.ai_limit)
-- The AI call itself runs in the `ai` Edge Function (supabase/functions/ai); the
-- provider key is a server secret and never reaches the browser. Context comes
-- from the security-definer functions below, which check membership and
-- permissions for the signed-in user. Idempotent.
-- ════════════════════════════════════════════════════════════════════════════

create table if not exists public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid,
  kind text not null check (kind in ('chat', 'summary')),
  ref text,
  day date not null,
  created_at timestamptz not null default now()
);
create index if not exists ai_usage_org_day on public.ai_usage (org_id, day);

create table if not exists public.ai_summaries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  patient_id uuid not null unique references public.patients(id) on delete cascade,
  summary jsonb not null default '{}'::jsonb,
  model text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.ai_usage enable row level security;
alter table public.ai_summaries enable row level security;
drop policy if exists "ai_usage_read" on public.ai_usage;
create policy "ai_usage_read" on public.ai_usage for select using (app.is_member(org_id) or app.is_superadmin());
drop policy if exists "ai_summaries_read" on public.ai_summaries;
create policy "ai_summaries_read" on public.ai_summaries for select using (app.has_perm(org_id, 'clinical.view'));
-- No write policies: rows are written by the Edge Function with the service role.

drop trigger if exists touch_ai_summaries on public.ai_summaries;
create trigger touch_ai_summaries before update on public.ai_summaries for each row execute function app.touch();

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'ai_summaries') then
    alter publication supabase_realtime add table public.ai_summaries;
  end if;
end $$;

-- ── Allowance ───────────────────────────────────────────────────────────────
create or replace function app.ai_limit(p_org uuid) returns int language sql stable security definer set search_path = public as $$
  select case when o.status = 'trial' then 3
              when o.plan = 'enterprise' then 30
              when o.plan = 'growth' then 10
              else 5 end
  from organizations o where o.id = p_org
$$;

create or replace function app.org_today(p_org uuid) returns date language sql stable security definer set search_path = public as $$
  select (now() at time zone coalesce(nullif(o.settings ->> 'timezone', ''), 'Asia/Kolkata'))::date from organizations o where o.id = p_org
$$;

create or replace function public.ai_quota(p_org uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare lim int; used int; o organizations;
begin
  if not (app.is_member(p_org) or app.is_superadmin()) then raise exception 'not a member of this clinic'; end if;
  select * into o from organizations where id = p_org;
  lim := app.ai_limit(p_org);
  select count(*) into used from ai_usage where org_id = p_org and day = app.org_today(p_org);
  return jsonb_build_object('limit', lim, 'used', used, 'left', greatest(lim - used, 0), 'plan', o.plan, 'status', o.status);
end $$;

-- Called by the Edge Function (service role) before each AI call.
create or replace function public.ai_consume(p_org uuid, p_user uuid, p_kind text, p_ref text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare lim int; used int; v_id uuid; d date := app.org_today(p_org);
begin
  perform pg_advisory_xact_lock(hashtext('ai:' || p_org::text));
  lim := app.ai_limit(p_org);
  select count(*) into used from ai_usage where org_id = p_org and day = d;
  if used >= lim then
    return jsonb_build_object('ok', false, 'limit', lim, 'used', used, 'left', 0);
  end if;
  insert into ai_usage (org_id, user_id, kind, ref, day) values (p_org, p_user, p_kind, p_ref, d) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'limit', lim, 'used', used + 1, 'left', lim - used - 1);
end $$;

-- AI call failed → give the question back.
create or replace function public.ai_refund(p_id uuid) returns void language sql security definer set search_path = public as $$
  delete from ai_usage where id = p_id and created_at > now() - interval '15 minutes'
$$;

revoke all on function public.ai_consume(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.ai_refund(uuid) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.ai_consume(uuid, uuid, text, text) to service_role;
    grant execute on function public.ai_refund(uuid) to service_role;
  end if;
end $$;

-- ── Patient context (Quick look brief) ──────────────────────────────────────
create or replace function public.ai_patient_context(p_patient uuid, p_compact boolean default false) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p patients; tz text; money_ok boolean; n int := case when p_compact then 4 else 12 end;
begin
  select * into p from patients where id = p_patient;
  if p.id is null then raise exception 'patient not found'; end if;
  if not app.has_perm(p.org_id, 'clinical.view') then raise exception 'you do not have access to clinical records'; end if;
  money_ok := app.has_perm(p.org_id, 'billing.view');
  select coalesce(nullif(settings ->> 'timezone', ''), 'Asia/Kolkata') into tz from organizations where id = p.org_id;

  return jsonb_strip_nulls(jsonb_build_object(
    'org_id', p.org_id,
    'today', (now() at time zone tz)::date,
    'patient', jsonb_build_object(
      'id', p.id, 'code', p.code, 'name', trim(p.first_name || ' ' || coalesce(p.last_name, '')), 'gender', p.gender,
      'age', case when p.dob is not null then extract(year from age(p.dob))::int end,
      'allergies', p.allergies, 'medical_conditions', p.medical_conditions, 'regular_medications', p.medications,
      'tags', p.tags, 'notes', p.notes, 'registered_on', p.created_at::date, 'last_visit_at', p.last_visit_at),
    'appointments', (select jsonb_agg(x) from (
        select to_char(a.starts_at at time zone tz, 'YYYY-MM-DD HH24:MI') as at, a.status, t.name as type, m.full_name as doctor, a.notes
        from appointments a left join appointment_types t on t.id = a.type_id left join memberships m on m.id = a.doctor_id
        where a.patient_id = p.id order by a.starts_at desc limit n) x),
    'clinical_notes', (select jsonb_agg(x) from (
        select c.created_at::date as on, c.kind, m.full_name as doctor, c.teeth, c.subjective, c.objective, c.assessment, c.plan, left(c.body, 600) as body
        from clinical_notes c left join memberships m on m.id = c.doctor_id
        where c.patient_id = p.id order by c.created_at desc limit n) x),
    'chart', (select jsonb_agg(x) from (
        select e.tooth, e.condition, e.status, e.surfaces, e.recorded_on, e.notes
        from chart_entries e where e.patient_id = p.id and e.condition <> 'healthy' order by e.recorded_on desc limit 40) x),
    'treatment_plans', (select jsonb_agg(x) from (
        select tp.title, tp.status, tp.created_at::date as created_on, tp.accepted_on, tp.notes,
          (select jsonb_agg(jsonb_build_object('item', i.name, 'tooth', i.tooth, 'phase', i.phase, 'status', i.status,
                    'price', case when money_ok then i.price * i.qty - i.discount end, 'updated_on', i.updated_at::date) order by i.phase, i.sort)
             from plan_items i where i.plan_id = tp.id) as items
        from treatment_plans tp where tp.patient_id = p.id and tp.status <> 'declined' order by tp.created_at desc limit case when p_compact then 2 else 5 end) x),
    'prescriptions', (select jsonb_agg(x) from (
        select r.created_at::date as on, m.full_name as doctor, r.complaints, r.diagnosis, r.advice, r.follow_up_on, r.status,
          (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('name', it ->> 'name', 'dose', it ->> 'dose', 'frequency', it ->> 'frequency',
                    'duration', it ->> 'duration', 'timing', it ->> 'timing', 'instructions', it ->> 'instructions'))) from jsonb_array_elements(r.items) it) as medicines
        from prescriptions r left join memberships m on m.id = r.doctor_id
        where r.patient_id = p.id and r.status <> 'cancelled' order by r.created_at desc limit case when p_compact then 2 else 5 end) x),
    'lab_work', (select jsonb_agg(x) from (
        select l.work_type, l.lab_name, l.teeth, l.status, l.sent_on, l.due_on, l.received_on
        from lab_orders l where l.patient_id = p.id order by l.sent_on desc limit 5) x),
    'billing', case when money_ok then jsonb_build_object(
        'total_billed', (select coalesce(sum(total), 0) from invoices where patient_id = p.id and status <> 'void'),
        'outstanding', (select coalesce(sum(balance), 0) from invoices where patient_id = p.id and status <> 'void'),
        'paid', (select coalesce(sum(case when kind = 'refund' then -amount else amount end), 0) from payments where patient_id = p.id),
        'recent_invoices', (select jsonb_agg(x) from (
            select i.number, i.issued_on, i.status, i.total, i.balance,
              (select string_agg(ii.description, ', ') from invoice_items ii where ii.invoice_id = i.id) as items
            from invoices i where i.patient_id = p.id and i.status <> 'void' order by i.issued_on desc limit n) x)) end
  ));
end $$;

-- ── Clinic context (Ask DentoSys chat) ───────────────────────────────────────
create or replace function public.ai_clinic_context(p_org uuid, p_clinic uuid default null, p_question text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare tz text; today date; money_ok boolean; clin_ok boolean; words text[]; digits text; o organizations;
begin
  if not (app.is_member(p_org) or app.is_superadmin()) then raise exception 'not a member of this clinic'; end if;
  select * into o from organizations where id = p_org;
  tz := coalesce(nullif(o.settings ->> 'timezone', ''), 'Asia/Kolkata');
  today := (now() at time zone tz)::date;
  money_ok := app.has_perm(p_org, 'billing.view');
  clin_ok := app.has_perm(p_org, 'clinical.view');
  words := array(select w from regexp_split_to_table(lower(coalesce(p_question, '')), '[^a-z0-9]+') w where length(w) >= 3);
  digits := regexp_replace(coalesce(p_question, ''), '\D', '', 'g');

  return jsonb_strip_nulls(jsonb_build_object(
    'clinic_group', o.name,
    'now', to_char(now() at time zone tz, 'YYYY-MM-DD HH24:MI (Dy)'),
    'branches', (select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'city', c.city)) from clinics c where c.org_id = p_org),
    'branch_filter', (select name from clinics where id = p_clinic),
    'can_see_money', money_ok,
    'doctors_and_staff', (select jsonb_agg(jsonb_build_object('name', m.full_name, 'title', m.title, 'doctor', m.is_clinician))
        from memberships m where m.org_id = p_org and m.is_active),
    'patients_total', (select count(*) from patients where org_id = p_org and (p_clinic is null or clinic_id = p_clinic)),
    'appointments_today', (select jsonb_agg(x) from (
        select to_char(a.starts_at at time zone tz, 'HH24:MI') as time, trim(pt.first_name || ' ' || coalesce(pt.last_name, '')) as patient,
               pt.code, m.full_name as doctor, t.name as type, a.status, a.token_no as token, a.source
        from appointments a join patients pt on pt.id = a.patient_id left join memberships m on m.id = a.doctor_id left join appointment_types t on t.id = a.type_id
        where a.org_id = p_org and (p_clinic is null or a.clinic_id = p_clinic) and (a.starts_at at time zone tz)::date = today
        order by a.starts_at limit 120) x),
    'appointments_tomorrow', (select jsonb_agg(x) from (
        select to_char(a.starts_at at time zone tz, 'HH24:MI') as time, trim(pt.first_name || ' ' || coalesce(pt.last_name, '')) as patient, m.full_name as doctor, a.status
        from appointments a join patients pt on pt.id = a.patient_id left join memberships m on m.id = a.doctor_id
        where a.org_id = p_org and (p_clinic is null or a.clinic_id = p_clinic) and (a.starts_at at time zone tz)::date = today + 1 and a.status not in ('cancelled')
        order by a.starts_at limit 80) x),
    'daily_last_31_days', (select jsonb_agg(x order by x.day desc) from (
        select d::date as day,
          (select count(*) from appointments a where a.org_id = p_org and (p_clinic is null or a.clinic_id = p_clinic) and (a.starts_at at time zone tz)::date = d and a.status not in ('cancelled')) as appointments,
          (select count(*) from appointments a where a.org_id = p_org and (p_clinic is null or a.clinic_id = p_clinic) and (a.starts_at at time zone tz)::date = d and a.status = 'completed') as completed,
          (select count(*) from appointments a where a.org_id = p_org and (p_clinic is null or a.clinic_id = p_clinic) and (a.starts_at at time zone tz)::date = d and a.status = 'no_show') as no_shows,
          (select count(*) from patients pt where pt.org_id = p_org and (p_clinic is null or pt.clinic_id = p_clinic) and (pt.created_at at time zone tz)::date = d) as new_patients,
          case when money_ok then (select coalesce(sum(case when y.kind = 'refund' then -y.amount else y.amount end), 0) from payments y where y.org_id = p_org and (p_clinic is null or y.clinic_id = p_clinic) and y.received_on = d) end as collected,
          case when money_ok then (select coalesce(sum(i.total), 0) from invoices i where i.org_id = p_org and (p_clinic is null or i.clinic_id = p_clinic) and i.issued_on = d and i.status <> 'void') end as billed
        from generate_series(today - 30, today, interval '1 day') d) x),
    'payments_today', case when money_ok then (select jsonb_agg(x) from (
        select trim(pt.first_name || ' ' || coalesce(pt.last_name, '')) as patient, y.amount, y.method, y.kind
        from payments y join patients pt on pt.id = y.patient_id
        where y.org_id = p_org and (p_clinic is null or y.clinic_id = p_clinic) and y.received_on = today order by y.created_at limit 100) x) end,
    'month_to_date', case when money_ok then jsonb_build_object(
        'collected', (select coalesce(sum(case when kind = 'refund' then -amount else amount end), 0) from payments where org_id = p_org and (p_clinic is null or clinic_id = p_clinic) and received_on >= date_trunc('month', today)::date),
        'billed', (select coalesce(sum(total), 0) from invoices where org_id = p_org and (p_clinic is null or clinic_id = p_clinic) and issued_on >= date_trunc('month', today)::date and status <> 'void'),
        'expenses', (select coalesce(sum(amount), 0) from expenses where org_id = p_org and (p_clinic is null or clinic_id = p_clinic) and spent_on >= date_trunc('month', today)::date)) end,
    'pending_dues', case when money_ok then jsonb_build_object(
        'total_outstanding', (select coalesce(sum(balance), 0) from invoices where org_id = p_org and (p_clinic is null or clinic_id = p_clinic) and status not in ('void', 'draft', 'paid')),
        'top_patients', (select jsonb_agg(x) from (
            select trim(pt.first_name || ' ' || coalesce(pt.last_name, '')) as patient, pt.code, sum(i.balance) as due, min(i.issued_on) as oldest_bill
            from invoices i join patients pt on pt.id = i.patient_id
            where i.org_id = p_org and (p_clinic is null or i.clinic_id = p_clinic) and i.status not in ('void', 'draft', 'paid') and i.balance > 0
            group by pt.id order by sum(i.balance) desc limit 15) x)) end,
    'follow_ups_due', case when clin_ok then (select jsonb_agg(x) from (
        select trim(pt.first_name || ' ' || coalesce(pt.last_name, '')) as patient, r.follow_up_on
        from prescriptions r join patients pt on pt.id = r.patient_id
        where r.org_id = p_org and r.follow_up_on between today - 7 and today + 7 and r.status <> 'cancelled'
        order by r.follow_up_on limit 30) x) end,
    'mentioned_patients', (select jsonb_agg(
          case when clin_ok then public.ai_patient_context(x.id, true) - 'org_id' - 'today'
               else jsonb_build_object('patient', jsonb_build_object('name', x.name, 'code', x.code, 'last_visit_at', x.last_visit_at)) end)
        from (
          select pt.id, trim(pt.first_name || ' ' || coalesce(pt.last_name, '')) as name, pt.code, pt.last_visit_at
          from patients pt
          where pt.org_id = p_org and (
                lower(pt.first_name) = any (words) or lower(coalesce(pt.last_name, '')) = any (words)
             or lower(pt.code) = any (words) or position(lower(pt.code) in lower(p_question)) > 0
             or (length(digits) >= 10 and right(regexp_replace(pt.phone, '\D', '', 'g'), 10) = right(digits, 10)))
          order by (lower(pt.first_name) = any (words))::int + (lower(coalesce(pt.last_name, '')) = any (words))::int * 2
                 + (position(lower(pt.code) in lower(p_question)) > 0)::int * 4
                 + (length(digits) >= 10 and right(regexp_replace(pt.phone, '\D', '', 'g'), 10) = right(digits, 10))::int * 4 desc,
                   pt.last_visit_at desc nulls last
          limit 3) x)
  ));
end $$;

grant execute on function public.ai_quota(uuid) to authenticated;
grant execute on function public.ai_patient_context(uuid, boolean) to authenticated;
grant execute on function public.ai_clinic_context(uuid, uuid, text) to authenticated;
