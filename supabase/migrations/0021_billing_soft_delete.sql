-- ════════════════════════════════════════════════════════════════════════════
-- 0021 · Billing corrections: owners can edit and soft-delete invoices and payments.
--   • Rows are never removed from the database. A delete sets deleted_at / deleted_by / delete_reason.
--   • Deleted rows disappear from every app query (RLS) and from every SQL function that reads billing.
--   • Each soft delete is written to audit_logs (action 'soft_delete') with a full snapshot of the row
--     in audit_logs.before, so the owner can see exactly what was removed.
--   • Permission billing.correct: owners only by default (admin role does not get it).
--   • Deleting an invoice also soft-deletes its payments, in the same transaction.
-- ════════════════════════════════════════════════════════════════════════════

-- ── 1. Columns ──────────────────────────────────────────────────────────────
alter table public.invoices add column if not exists deleted_at timestamptz;
alter table public.invoices add column if not exists deleted_by uuid;
alter table public.invoices add column if not exists delete_reason text;
alter table public.payments add column if not exists deleted_at timestamptz;
alter table public.payments add column if not exists deleted_by uuid;
alter table public.payments add column if not exists delete_reason text;

-- ── 2. Permission: owners get billing.correct (owner role already passes every check) ─
update public.roles set permissions = array_append(permissions, 'billing.correct')
  where key = 'owner' and not ('billing.correct' = any (permissions));

-- ── 3. Row-level security ───────────────────────────────────────────────────
-- Deleted rows are invisible to everyone, so every existing screen and query hides them with no code change.
drop policy if exists "invoices_read" on public.invoices;
create policy "invoices_read" on public.invoices for select using ((app.is_member(org_id) or app.is_superadmin()) and deleted_at is null);
drop policy if exists "payments_read" on public.payments;
create policy "payments_read" on public.payments for select using ((app.is_member(org_id) or app.is_superadmin()) and deleted_at is null);

drop policy if exists "invoices_update" on public.invoices;
create policy "invoices_update" on public.invoices for update using (app.has_perm(org_id, 'billing.manage') and deleted_at is null) with check (app.has_perm(org_id, 'billing.manage'));
drop policy if exists "payments_update" on public.payments;
create policy "payments_update" on public.payments for update using (app.has_perm(org_id, 'billing.manage') and deleted_at is null) with check (app.has_perm(org_id, 'billing.manage'));

-- No direct hard deletes of invoices or payments through the API.
drop policy if exists "invoices_delete" on public.invoices;
drop policy if exists "payments_delete" on public.payments;

-- Patient portal: deleted invoices are hidden from the patient too.
drop policy if exists "portal_invoices" on public.invoices;
create policy "portal_invoices" on public.invoices for select using (patient_id in (select app.my_patient_ids()) and deleted_at is null);

-- ── 4. Audit: soft_delete action, before-snapshot column ───────────────────
alter table public.audit_logs add column if not exists before jsonb;
alter table public.audit_logs drop constraint if exists audit_logs_action_check;
alter table public.audit_logs add constraint audit_logs_action_check check (action in ('insert', 'update', 'delete', 'soft_delete'));

create or replace function app.audit() returns trigger language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_id text; v_name text; v_action text; v_before jsonb; v_summary text; v_items jsonb;
begin
  v_org := coalesce((to_jsonb(new) ->> 'org_id'), (to_jsonb(old) ->> 'org_id'))::uuid;
  v_id  := coalesce((to_jsonb(new) ->> 'id'), (to_jsonb(old) ->> 'id'));
  select full_name into v_name from profiles where id = app.uid();
  v_action := lower(tg_op);
  -- Billing edits keep the row as it was before the change (and, for invoices, its line items).
  if tg_op = 'UPDATE' and tg_table_name in ('invoices', 'payments') then
    v_before := to_jsonb(old);
  end if;
  if tg_op = 'UPDATE' and tg_table_name = 'invoices' then
    select jsonb_agg(to_jsonb(ii) order by ii.created_at) into v_items from invoice_items ii where ii.invoice_id = old.id;
    v_before := v_before || jsonb_build_object('items', coalesce(v_items, '[]'::jsonb));
  end if;
  if tg_op = 'UPDATE' and (to_jsonb(old) ->> 'deleted_at') is null and (to_jsonb(new) ->> 'deleted_at') is not null then
    v_action := 'soft_delete';
    v_summary := case tg_table_name
      when 'invoices' then 'deleted invoice ' || (to_jsonb(new) ->> 'number') || ' · ₹' || (to_jsonb(new) ->> 'total')
      when 'payments' then 'deleted a ' || (to_jsonb(new) ->> 'method') || ' payment of ₹' || (to_jsonb(new) ->> 'amount')
      else 'deleted a record' end;
    if nullif(to_jsonb(new) ->> 'delete_reason', '') is not null then v_summary := v_summary || ' · reason: ' || (to_jsonb(new) ->> 'delete_reason'); end if;
  end if;
  insert into audit_logs (org_id, actor_id, actor_name, table_name, record_id, action, summary, diff, before)
  values (v_org, app.uid(), v_name, tg_table_name, v_id, v_action, v_summary,
          case when tg_op = 'UPDATE' then (select jsonb_object_agg(n.key, n.value) from jsonb_each(to_jsonb(new)) n where to_jsonb(old) -> n.key is distinct from n.value and n.key <> 'updated_at') end,
          v_before);
  return coalesce(new, old);
end $$;

-- ── 5. Patient balance ignores deleted invoices ────────────────────────────
create or replace function app.sync_patient_balance() returns trigger language plpgsql security definer set search_path = public as $$
declare v_ids uuid[];
begin
  v_ids := array_remove(array[case when tg_op <> 'INSERT' then old.patient_id end, case when tg_op <> 'DELETE' then new.patient_id end], null);
  update patients p set balance = coalesce((select sum(i.balance) from invoices i where i.patient_id = p.id and i.status in ('issued', 'partial') and i.deleted_at is null), 0)
    where p.id = any (v_ids);
  return null;
end $$;
drop trigger if exists sync_patient_balance on public.invoices;
create trigger sync_patient_balance after insert or update of balance, status, patient_id, deleted_at or delete on public.invoices
  for each row execute function app.sync_patient_balance();
update patients p set balance = coalesce((select sum(i.balance) from invoices i where i.patient_id = p.id and i.status in ('issued', 'partial') and i.deleted_at is null), 0)
  where p.balance is distinct from coalesce((select sum(i.balance) from invoices i where i.patient_id = p.id and i.status in ('issued', 'partial') and i.deleted_at is null), 0);

-- ── 6. Recalculate an invoice from its live payments (same rules as lib.ts recalcInvoice) ─
create or replace function app.recalc_invoice(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare inv invoices%rowtype; v_paid numeric; v_balance numeric; v_status text;
begin
  select * into inv from invoices where id = p_id;
  if inv.id is null then return; end if;
  select coalesce(sum(case when kind = 'refund' then -amount else amount end), 0) into v_paid from payments where invoice_id = p_id and deleted_at is null;
  v_balance := greatest(0, inv.total - v_paid);
  v_status := case when inv.status = 'void' then 'void' when inv.status = 'draft' then 'draft' when v_balance <= 0 then 'paid' when v_paid > 0 then 'partial' else 'issued' end;
  update invoices set paid = v_paid, balance = case when inv.status = 'void' then 0 else v_balance end, status = v_status where id = p_id;
end $$;

-- ── 7. Soft-delete functions (owners only; reason is required) ──────────────
create or replace function public.soft_delete_invoice(p_invoice_id uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare inv invoices%rowtype; v_reason text := btrim(coalesce(p_reason, ''));
begin
  select * into inv from invoices where id = p_invoice_id;
  if inv.id is null or inv.deleted_at is not null then raise exception 'Invoice not found'; end if;
  if not app.has_perm(inv.org_id, 'billing.correct') then raise exception 'Only the clinic owner can delete invoices'; end if;
  if v_reason = '' then raise exception 'Give a reason for deleting this invoice'; end if;
  update payments set deleted_at = now(), deleted_by = app.uid(), delete_reason = 'Invoice ' || inv.number || ' deleted: ' || v_reason
    where invoice_id = inv.id and deleted_at is null;
  update invoices set deleted_at = now(), deleted_by = app.uid(), delete_reason = v_reason where id = inv.id;
end $$;

create or replace function public.soft_delete_payment(p_payment_id uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare pay payments%rowtype; v_reason text := btrim(coalesce(p_reason, ''));
begin
  select * into pay from payments where id = p_payment_id;
  if pay.id is null or pay.deleted_at is not null then raise exception 'Payment not found'; end if;
  if not app.has_perm(pay.org_id, 'billing.correct') then raise exception 'Only the clinic owner can delete payments'; end if;
  if v_reason = '' then raise exception 'Give a reason for deleting this payment'; end if;
  update payments set deleted_at = now(), deleted_by = app.uid(), delete_reason = v_reason where id = pay.id;
  if pay.invoice_id is not null then perform app.recalc_invoice(pay.invoice_id); end if;
end $$;

revoke execute on function public.soft_delete_invoice(uuid, text) from public, anon;
revoke execute on function public.soft_delete_payment(uuid, text) from public, anon;
grant execute on function public.soft_delete_invoice(uuid, text) to authenticated;
grant execute on function public.soft_delete_payment(uuid, text) to authenticated;

-- ── 8. SQL functions that read billing as definer (they bypass RLS, so they filter deleted rows themselves) ─
create or replace function public.public_document(kind text, token text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_org uuid; v_patient uuid; v_doctor uuid; v_clinic uuid; doc jsonb; extra jsonb := '{}'::jsonb;
begin
  if public_document.kind = 'rx' then
    select to_jsonb(p), p.org_id, p.patient_id, p.doctor_id, p.clinic_id into doc, v_org, v_patient, v_doctor, v_clinic from prescriptions p where p.share_token = public_document.token;
  elsif public_document.kind = 'invoice' then
    select to_jsonb(i), i.org_id, i.patient_id, i.doctor_id, i.clinic_id into doc, v_org, v_patient, v_doctor, v_clinic from invoices i where i.share_token = public_document.token and i.deleted_at is null;
    extra := jsonb_build_object(
      'items', coalesce((select jsonb_agg(to_jsonb(it) order by it.created_at) from invoice_items it where it.invoice_id = (doc ->> 'id')::uuid), '[]'),
      'payments', coalesce((select jsonb_agg(to_jsonb(py) order by py.received_on) from payments py where py.invoice_id = (doc ->> 'id')::uuid and py.deleted_at is null), '[]'));
  end if;
  if doc is null then return null; end if;
  if v_clinic is null then select clinic_id into v_clinic from patients where id = v_patient; end if;
  return jsonb_build_object('kind', public_document.kind, 'doc', doc,
    'org', (select jsonb_build_object('id', o.id, 'name', o.name, 'slug', o.slug, 'logo_url', o.logo_url, 'settings', o.settings) from organizations o where o.id = v_org),
    'clinic', (select to_jsonb(c) from clinics c where c.id = v_clinic),
    'patient', (select jsonb_build_object('id', p.id, 'code', p.code, 'first_name', p.first_name, 'last_name', p.last_name, 'gender', p.gender, 'dob', p.dob, 'phone', p.phone, 'allergies', p.allergies) from patients p where p.id = v_patient),
    'doctor', (select jsonb_build_object('id', m.id, 'full_name', m.full_name, 'title', m.title, 'specialization', m.specialization, 'qualifications', m.qualifications,
                                         'registration_no', m.registration_no, 'signature_url', m.signature_url, 'phone', m.phone) from memberships m where m.id = v_doctor),
    'billing', app.feature_cfg(v_org, 'billing'), 'rx_cfg', app.feature_cfg(v_org, 'prescriptions')) || extra;
end $$;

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
    'health_declaration', app.latest_declaration(p.id),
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
        'total_billed', (select coalesce(sum(total), 0) from invoices where patient_id = p.id and status <> 'void' and deleted_at is null),
        'outstanding', (select coalesce(sum(balance), 0) from invoices where patient_id = p.id and status <> 'void' and deleted_at is null),
        'paid', (select coalesce(sum(case when kind = 'refund' then -amount else amount end), 0) from payments where patient_id = p.id and deleted_at is null),
        'recent_invoices', (select jsonb_agg(x) from (
            select i.number, i.issued_on, i.status, i.total, i.balance,
              (select string_agg(ii.description, ', ') from invoice_items ii where ii.invoice_id = i.id) as items
            from invoices i where i.patient_id = p.id and i.status <> 'void' and i.deleted_at is null order by i.issued_on desc limit n) x)) end
  ));
end $$;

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
          case when money_ok then (select coalesce(sum(case when y.kind = 'refund' then -y.amount else y.amount end), 0) from payments y where y.org_id = p_org and (p_clinic is null or y.clinic_id = p_clinic) and y.received_on = d and y.deleted_at is null) end as collected,
          case when money_ok then (select coalesce(sum(i.total), 0) from invoices i where i.org_id = p_org and (p_clinic is null or i.clinic_id = p_clinic) and i.issued_on = d and i.status <> 'void' and i.deleted_at is null) end as billed
        from generate_series(today - 30, today, interval '1 day') d) x),
    'payments_today', case when money_ok then (select jsonb_agg(x) from (
        select trim(pt.first_name || ' ' || coalesce(pt.last_name, '')) as patient, y.amount, y.method, y.kind
        from payments y join patients pt on pt.id = y.patient_id
        where y.org_id = p_org and (p_clinic is null or y.clinic_id = p_clinic) and y.received_on = today and y.deleted_at is null order by y.created_at limit 100) x) end,
    'month_to_date', case when money_ok then jsonb_build_object(
        'collected', (select coalesce(sum(case when kind = 'refund' then -amount else amount end), 0) from payments where org_id = p_org and (p_clinic is null or clinic_id = p_clinic) and received_on >= date_trunc('month', today)::date and deleted_at is null),
        'billed', (select coalesce(sum(total), 0) from invoices where org_id = p_org and (p_clinic is null or clinic_id = p_clinic) and issued_on >= date_trunc('month', today)::date and status <> 'void' and deleted_at is null),
        'expenses', (select coalesce(sum(amount), 0) from expenses where org_id = p_org and (p_clinic is null or clinic_id = p_clinic) and spent_on >= date_trunc('month', today)::date)) end,
    'pending_dues', case when money_ok then jsonb_build_object(
        'total_outstanding', (select coalesce(sum(balance), 0) from invoices where org_id = p_org and (p_clinic is null or clinic_id = p_clinic) and status not in ('void', 'draft', 'paid') and deleted_at is null),
        'top_patients', (select jsonb_agg(x) from (
            select trim(pt.first_name || ' ' || coalesce(pt.last_name, '')) as patient, pt.code, sum(i.balance) as due, min(i.issued_on) as oldest_bill
            from invoices i join patients pt on pt.id = i.patient_id
            where i.org_id = p_org and (p_clinic is null or i.clinic_id = p_clinic) and i.status not in ('void', 'draft', 'paid') and i.balance > 0 and i.deleted_at is null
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

grant execute on function public.ai_patient_context(uuid, boolean) to authenticated;
grant execute on function public.ai_clinic_context(uuid, uuid, text) to authenticated;
