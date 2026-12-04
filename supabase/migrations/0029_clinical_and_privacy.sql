-- ════════════════════════════════════════════════════════════════════════════
-- 0029 · Clinical depth, consultants, ortho, labs, campaigns and DPDP basics
--   1. Procedure note templates: clinical_notes.template + fields (RCT, extraction, implant…; templates live in code).
--   2. Rx templates per procedure (rx_templates). The Indian drug list is imported into medicines from the app.
--   3. Treatment plan options side by side: plans share option_group; the patient signs one choice.
--   4. Visiting consultants: memberships.is_visiting, member_pay payout mode, consultant_cases (payout set by trigger).
--   5. Periodontal chart (perio_charts, one jsonb grid per charting).
--   6. Ortho tracker (ortho_cases, ortho_visits with per-visit fee and invoice).
--   7. Lab case details on lab_orders: shade photo, trials, remake reason, lab bill.
--   8. Recall and reactivation campaigns: app.run_campaigns() hourly (feature 'campaigns', off until the owner turns it on).
--   9. DPDP Act 2023: consent log, data requests, breach log, public privacy notice, erase (anonymise) a patient.
-- ════════════════════════════════════════════════════════════════════════════

-- ── 1. Procedure note templates ─────────────────────────────────────────────
alter table public.clinical_notes add column if not exists template text;
alter table public.clinical_notes add column if not exists fields jsonb not null default '{}';

-- ── 2. Rx templates ─────────────────────────────────────────────────────────
create table if not exists public.rx_templates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  procedure text,
  diagnosis text,
  items jsonb not null default '[]',
  advice text,
  follow_up_days int,
  is_active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists rx_templates_org on public.rx_templates (org_id);

-- ── 3. Treatment plan options ───────────────────────────────────────────────
alter table public.treatment_plans add column if not exists option_group uuid;
alter table public.treatment_plans add column if not exists option_label text;
alter table public.treatment_plans add column if not exists chosen_at timestamptz;
alter table public.treatment_plans add column if not exists chosen_signature text;
alter table public.treatment_plans add column if not exists chosen_by text;
create index if not exists treatment_plans_group on public.treatment_plans (option_group) where option_group is not null;

-- Patient signs one option: it becomes accepted, the other options in the group are declined.
create or replace function public.choose_plan_option(p_plan uuid, p_signature text, p_signed_by text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare pl treatment_plans%rowtype;
begin
  select * into pl from treatment_plans where id = p_plan;
  if pl.id is null or not app.has_perm(pl.org_id, 'clinical.edit') then raise exception 'not allowed'; end if;
  if coalesce(p_signature, '') = '' then raise exception 'The patient must sign to choose an option'; end if;
  update treatment_plans set status = 'accepted', accepted_on = current_date, chosen_at = now(), chosen_signature = p_signature,
         chosen_by = nullif(btrim(coalesce(p_signed_by, '')), '')
   where id = pl.id;
  if pl.option_group is not null then
    update treatment_plans set status = 'declined', chosen_at = null, chosen_signature = null, chosen_by = null
     where option_group = pl.option_group and id <> pl.id and status in ('draft', 'proposed', 'accepted');
  end if;
  return jsonb_build_object('id', pl.id);
end $$;
grant execute on function public.choose_plan_option(uuid, text, text) to authenticated;

-- ── 4. Visiting consultants ─────────────────────────────────────────────────
alter table public.memberships add column if not exists is_visiting boolean not null default false;
alter table public.member_pay add column if not exists payout_mode text not null default 'percent';
alter table public.member_pay add column if not exists per_case_fee numeric(12,2);
do $$ begin
  alter table public.member_pay add constraint member_pay_mode check (payout_mode in ('percent', 'per_case'));
exception when duplicate_object then null; end $$;

create table if not exists public.consultant_cases (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  clinic_id uuid references public.clinics(id),
  patient_id uuid not null references public.patients(id) on delete cascade,
  consultant_id uuid not null references public.memberships(id),
  appointment_id uuid references public.appointments(id) on delete set null,
  invoice_id uuid references public.invoices(id) on delete set null,
  case_on date not null default current_date,
  procedure text not null,
  teeth int[] not null default '{}',
  fee_charged numeric(12,2) not null default 0,
  payout_mode text not null default 'percent' check (payout_mode in ('percent', 'per_case')),
  payout_rate numeric(12,2) not null default 0,
  payout numeric(12,2) not null default 0,
  status text not null default 'open' check (status in ('open', 'done', 'paid', 'cancelled')),
  paid_on date,
  expense_id uuid references public.expenses(id) on delete set null,
  notes text,
  created_by uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists consultant_cases_org on public.consultant_cases (org_id, case_on desc);
create index if not exists consultant_cases_consultant on public.consultant_cases (consultant_id, status);

-- Payout terms come from the consultant's pay settings. Only staff.manage / expenses.manage may override them.
create or replace function app.consultant_payout() returns trigger language plpgsql security definer set search_path = public as $$
declare mp member_pay%rowtype; v_admin boolean;
begin
  v_admin := app.uid() is null or app.has_perm(new.org_id, 'staff.manage') or app.has_perm(new.org_id, 'expenses.manage');
  if tg_op = 'UPDATE' and old.status = 'paid' and not v_admin then raise exception 'This case is already paid out'; end if;
  if tg_op = 'UPDATE' and new.status = 'paid' and old.status <> 'paid' and not v_admin then raise exception 'Only accounts can mark a payout as paid'; end if;
  if not v_admin or (tg_op = 'INSERT' and coalesce(new.payout_rate, 0) = 0) then
    select * into mp from member_pay where member_id = new.consultant_id;
    new.payout_mode := coalesce(mp.payout_mode, 'percent');
    new.payout_rate := case when new.payout_mode = 'per_case' then coalesce(mp.per_case_fee, 0) else coalesce(mp.commission_pct, 0) end;
  end if;
  new.payout := case when new.payout_mode = 'per_case' then new.payout_rate else round(coalesce(new.fee_charged, 0) * new.payout_rate / 100, 2) end;
  if tg_op = 'INSERT' then new.created_by := coalesce(new.created_by, app.uid()); end if;
  return new;
end $$;
drop trigger if exists consultant_payout on public.consultant_cases;
create trigger consultant_payout before insert or update on public.consultant_cases for each row execute function app.consultant_payout();

-- ── 5. Periodontal chart ────────────────────────────────────────────────────
create table if not exists public.perio_charts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  doctor_id uuid references public.memberships(id),
  charted_on date not null default current_date,
  -- { "16": { "pd": [b1,b2,b3,l1,l2,l3], "rec": [...6], "bop": [bool x6], "mob": 0-3, "fur": 0-3, "missing": bool } }
  data jsonb not null default '{}',
  notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists perio_charts_patient on public.perio_charts (patient_id, charted_on desc);

-- ── 6. Ortho tracker ────────────────────────────────────────────────────────
create table if not exists public.ortho_cases (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  clinic_id uuid references public.clinics(id),
  patient_id uuid not null references public.patients(id) on delete cascade,
  doctor_id uuid references public.memberships(id),
  appliance text not null default 'metal' check (appliance in ('metal', 'ceramic', 'self_ligating', 'lingual', 'aligners', 'removable', 'other')),
  started_on date not null default current_date,
  est_months int,
  total_stages int,
  current_stage int not null default 0,
  visit_fee numeric(12,2) not null default 0,
  package_fee numeric(12,2),
  status text not null default 'active' check (status in ('active', 'retention', 'completed', 'stopped')),
  notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists ortho_cases_patient on public.ortho_cases (patient_id);
create table if not exists public.ortho_visits (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  case_id uuid not null references public.ortho_cases(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  doctor_id uuid references public.memberships(id),
  visit_on date not null default current_date,
  stage int,
  work text,
  notes text,
  fee numeric(12,2) not null default 0,
  invoice_id uuid references public.invoices(id) on delete set null,
  next_on date,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists ortho_visits_case on public.ortho_visits (case_id, visit_on desc);

-- ── 7. Lab case details ─────────────────────────────────────────────────────
alter table public.lab_orders add column if not exists shade_photo text;
alter table public.lab_orders add column if not exists trial_1_on date;
alter table public.lab_orders add column if not exists trial_2_on date;
alter table public.lab_orders add column if not exists trial_notes text;
alter table public.lab_orders add column if not exists remake_reason text;
alter table public.lab_orders add column if not exists bill_no text;
alter table public.lab_orders add column if not exists bill_amount numeric(12,2);
alter table public.lab_orders add column if not exists bill_on date;

-- ── 9. DPDP tables ──────────────────────────────────────────────────────────
-- Consent log: append-only events. Purposes: treatment (care and records), reminders (visit and bill messages), offers (promotions).
create table if not exists public.privacy_consents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  action text not null default 'given' check (action in ('given', 'withdrawn')),
  purposes text[] not null default '{treatment,reminders}',
  channel text not null default 'clinic' check (channel in ('clinic', 'online', 'portal')),
  notice_version text,
  recorded_by uuid,
  recorded_by_name text,
  at timestamptz not null default now(),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists privacy_consents_patient on public.privacy_consents (patient_id, at desc);

create table if not exists public.data_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  patient_id uuid references public.patients(id) on delete set null,
  patient_name text,
  kind text not null check (kind in ('access', 'correct', 'erase', 'withdraw', 'grievance')),
  details text,
  source text not null default 'clinic' check (source in ('clinic', 'portal', 'email', 'phone')),
  status text not null default 'open' check (status in ('open', 'in_progress', 'done', 'rejected')),
  due_on date not null default (current_date + 30),
  response text,
  resolved_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists data_requests_org on public.data_requests (org_id, status, due_on);

create table if not exists public.privacy_incidents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  title text not null,
  detected_at timestamptz not null default now(),
  description text,
  data_affected text,
  people_affected int,
  severity text not null default 'medium' check (severity in ('low', 'medium', 'high')),
  status text not null default 'open' check (status in ('open', 'contained', 'reported', 'closed')),
  steps jsonb not null default '{}',
  board_notified_at timestamptz,
  patients_notified_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

-- ── Security for the new tables ─────────────────────────────────────────────
do $$
declare r record;
  map jsonb := '{"rx_templates":"rx.write","perio_charts":"clinical.edit","ortho_cases":"clinical.edit","ortho_visits":"clinical.edit",
                 "consultant_cases":"clinical.edit","privacy_consents":"patients.edit","data_requests":"patients.edit","privacy_incidents":"settings.manage"}';
begin
  for r in select key as t, value #>> '{}' as perm from jsonb_each(map) loop
    execute format('alter table public.%I enable row level security', r.t);
    execute format('drop policy if exists "%1$s_read" on public.%1$I', r.t);
    execute format('drop policy if exists "%1$s_insert" on public.%1$I', r.t);
    execute format('drop policy if exists "%1$s_update" on public.%1$I', r.t);
    execute format('drop policy if exists "%1$s_delete" on public.%1$I', r.t);
    execute format('create policy "%1$s_read" on public.%1$I for select using (app.is_member(org_id) or app.is_superadmin())', r.t);
    execute format('create policy "%1$s_insert" on public.%1$I for insert with check (app.has_perm(org_id, %2$L))', r.t, r.perm);
    execute format('create policy "%1$s_update" on public.%1$I for update using (app.has_perm(org_id, %2$L)) with check (app.has_perm(org_id, %2$L))', r.t, r.perm);
    execute format('create policy "%1$s_delete" on public.%1$I for delete using (app.has_perm(org_id, %2$L))', r.t, r.perm);
    execute format('drop trigger if exists touch_%1$s on public.%1$I', r.t);
    execute format('create trigger touch_%1$s before update on public.%1$I for each row execute function app.touch()', r.t);
    execute format('drop trigger if exists audit_%1$s on public.%1$I', r.t);
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$I for each row execute function app.audit()', r.t);
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
       and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = r.t) then
      execute format('alter publication supabase_realtime add table public.%I', r.t);
    end if;
  end loop;
end $$;

-- Consultant cases carry payouts: money people, plus each consultant for their own cases.
drop policy if exists "consultant_cases_read" on public.consultant_cases;
create policy "consultant_cases_read" on public.consultant_cases for select using (app.is_superadmin() or app.can_see_money(org_id)
  or app.has_perm(org_id, 'expenses.manage') or app.has_perm(org_id, 'staff.manage') or consultant_id in (select app.my_member_ids()));
drop policy if exists "consultant_cases_insert" on public.consultant_cases;
create policy "consultant_cases_insert" on public.consultant_cases for insert with check (app.has_perm(org_id, 'clinical.edit') or app.has_perm(org_id, 'appointments.manage') or app.has_perm(org_id, 'expenses.manage'));
drop policy if exists "consultant_cases_update" on public.consultant_cases;
create policy "consultant_cases_update" on public.consultant_cases for update
  using (app.has_perm(org_id, 'expenses.manage') or app.has_perm(org_id, 'staff.manage') or (app.has_perm(org_id, 'clinical.edit') and (consultant_id in (select app.my_member_ids()) or app.can_see_money(org_id))))
  with check (app.has_perm(org_id, 'expenses.manage') or app.has_perm(org_id, 'staff.manage') or app.has_perm(org_id, 'clinical.edit'));
drop policy if exists "consultant_cases_delete" on public.consultant_cases;
create policy "consultant_cases_delete" on public.consultant_cases for delete using (app.has_perm(org_id, 'expenses.manage') or app.has_perm(org_id, 'staff.manage'));

-- Billing an ortho visit links the invoice to the visit, so whoever bills may set invoice_id.
drop policy if exists "ortho_visits_billing" on public.ortho_visits;
create policy "ortho_visits_billing" on public.ortho_visits for update using (app.has_perm(org_id, 'billing.manage')) with check (app.has_perm(org_id, 'billing.manage'));

-- Privacy: requests and the breach log are for the people who handle them; the consent log is read by all staff.
drop policy if exists "data_requests_read" on public.data_requests;
create policy "data_requests_read" on public.data_requests for select using (app.is_superadmin() or app.has_perm(org_id, 'patients.edit') or app.has_perm(org_id, 'settings.manage'));
drop policy if exists "privacy_incidents_read" on public.privacy_incidents;
create policy "privacy_incidents_read" on public.privacy_incidents for select using (app.is_superadmin() or app.has_perm(org_id, 'settings.manage'));
-- Patients see their own consent log and requests (portal).
drop policy if exists "portal_privacy_consents" on public.privacy_consents;
create policy "portal_privacy_consents" on public.privacy_consents for select using (patient_id in (select app.my_patient_ids()));
drop policy if exists "portal_data_requests" on public.data_requests;
create policy "portal_data_requests" on public.data_requests for select using (patient_id in (select app.my_patient_ids()));
-- Consent log is append-only for staff: no edits or deletes (withdrawal is a new row).
drop policy if exists "privacy_consents_update" on public.privacy_consents;
drop policy if exists "privacy_consents_delete" on public.privacy_consents;

-- Patients added through the public booking / self check-in pages agreed to the notice on that page.
create or replace function app.log_online_consent() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if app.uid() is null then
    insert into privacy_consents (org_id, patient_id, action, purposes, channel, notice_version, recorded_by_name)
    values (new.org_id, new.id, 'given', '{treatment,reminders}', 'online', coalesce(app.feature_cfg(new.org_id, 'privacy') ->> 'notice_version', '1'), 'Online form');
  end if;
  return new;
end $$;
drop trigger if exists log_online_consent on public.patients;
create trigger log_online_consent after insert on public.patients for each row execute function app.log_online_consent();

-- Withdrawals switch messaging off: reminders → no messages at all, offers → no promotional messages.
create or replace function app.apply_consent() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.action = 'withdrawn' then
    if 'reminders' = any (new.purposes) then update patients set dnd_all = true where id = new.patient_id; end if;
    if 'offers' = any (new.purposes) then update patients set dnd_promo = true where id = new.patient_id; end if;
  elsif new.action = 'given' then
    if 'reminders' = any (new.purposes) then update patients set dnd_all = false where id = new.patient_id; end if;
    if 'offers' = any (new.purposes) then update patients set dnd_promo = false where id = new.patient_id; end if;
  end if;
  return new;
end $$;
drop trigger if exists apply_consent on public.privacy_consents;
create trigger apply_consent after insert on public.privacy_consents for each row execute function app.apply_consent();

-- Public privacy notice (no login): /privacy/<clinic-slug>
create or replace function public.privacy_notice(p_slug text) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('org', jsonb_build_object('name', o.name, 'slug', o.slug, 'logo_url', o.logo_url),
    'clinic', (select jsonb_build_object('name', c.name, 'phone', c.phone, 'address', c.address, 'city', c.city) from clinics c where c.org_id = o.id order by c.created_at limit 1),
    'privacy', coalesce(app.feature_cfg(o.id, 'privacy'), '{}'::jsonb))
  from organizations o where o.slug = p_slug
$$;
grant execute on function public.privacy_notice(text) to anon, authenticated;

-- Patient portal: raise a request or withdraw consent for a purpose. One login can hold several profiles
-- (family on one phone), so the portal passes the profile it is showing; it must be one of the login's own.
drop function if exists public.portal_privacy_request(text, text, text[]);
create or replace function public.portal_privacy_request(p_kind text, p_details text default null, p_purposes text[] default null, p_patient uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p patients%rowtype; v_id uuid;
begin
  select * into p from patients where id in (select app.my_patient_ids()) and (p_patient is null or id = p_patient) order by (id = p_patient) desc nulls last limit 1;
  if p.id is null then raise exception 'Sign in to the patient portal first'; end if;
  if p_kind not in ('access', 'correct', 'erase', 'withdraw', 'grievance') then raise exception 'Unknown request'; end if;
  if p_kind = 'withdraw' then
    if coalesce(array_length(p_purposes, 1), 0) = 0 then raise exception 'Choose what to withdraw'; end if;
    insert into privacy_consents (org_id, patient_id, action, purposes, channel, recorded_by, recorded_by_name)
    values (p.org_id, p.id, 'withdrawn', p_purposes, 'portal', app.uid(), trim(p.first_name || ' ' || coalesce(p.last_name, '')));
  end if;
  insert into data_requests (org_id, patient_id, patient_name, kind, details, source, status, resolved_at)
  values (p.org_id, p.id, trim(p.first_name || ' ' || coalesce(p.last_name, '')), p_kind,
          coalesce(p_details, case when p_kind = 'withdraw' then 'Withdrew consent: ' || array_to_string(p_purposes, ', ') end), 'portal',
          case when p_kind = 'withdraw' then 'done' else 'open' end, case when p_kind = 'withdraw' then now() end)
  returning id into v_id;
  insert into notifications (org_id, clinic_id, kind, title, body, link)
  values (p.org_id, p.clinic_id, 'privacy', 'Privacy request · ' || p.first_name, initcap(p_kind) || coalesce(': ' || left(p_details, 120), ''), '/app/settings/privacy');
  return jsonb_build_object('id', v_id);
end $$;
grant execute on function public.portal_privacy_request(text, text, text[], uuid) to authenticated;

-- Erase = anonymise. Clinical and billing records stay (the clinic must keep them by law); the person can no longer be identified.
create or replace function public.privacy_erase_patient(p_patient uuid, p_request uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p patients%rowtype;
begin
  select * into p from patients where id = p_patient;
  if p.id is null or not app.has_perm(p.org_id, 'patients.delete') then raise exception 'not allowed'; end if;
  update patients set first_name = 'Erased', last_name = 'patient ' || code, phone = '+910000000000', email = null, address = null, city = null,
         dob = null, emergency_contact = null, notes = null, user_id = null, tags = '{}', source = null, family_id = null, dnd_all = true, dnd_promo = true
   where id = p.id;
  update message_logs set "to" = '', body = '[erased]' where patient_id = p.id;
  delete from ai_summaries where patient_id = p.id;
  if p_request is not null then
    update data_requests set status = 'done', resolved_at = now(), response = coalesce(response, 'Personal details erased; clinical and billing records kept as required by law.')
     where id = p_request and org_id = p.org_id;
  end if;
  return jsonb_build_object('id', p.id);
end $$;
grant execute on function public.privacy_erase_patient(uuid, uuid) to authenticated;

-- ── 8. Campaigns ────────────────────────────────────────────────────────────
-- Birthday wishes and festival greetings are promotional (patients who opted out of offers don't get them).
create or replace function app.is_promotional(p_kind text) returns boolean language sql immutable as $$
  select coalesce(p_kind, '') in ('campaign', 'coupon', 'review_request', 'birthday', 'festival')
$$;

create or replace function app.run_campaigns(p_only_org uuid default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare o record; r record; cfg jsonb; v_tz text; v_today date; v_hour int; v_url text; v_book text; n int := 0; v_months int; v_days int; f text; v_fdate date; v_fname text;
begin
  for o in select * from organizations where status in ('trial', 'active') and (p_only_org is null or id = p_only_org) loop
    cfg := app.feature_cfg(o.id, 'campaigns');
    if cfg is null then continue; end if;
    v_tz := coalesce(o.settings ->> 'timezone', 'Asia/Kolkata');
    v_today := (now() at time zone v_tz)::date;
    v_hour := extract(hour from now() at time zone v_tz);
    if p_only_org is null and v_hour < coalesce((cfg ->> 'send_hour')::int, 10) then continue; end if;
    v_url := app.app_url(o.id);
    v_book := v_url || '/book/' || o.slug;

    -- a) 6-month check-up: last visit N months ago (7-day window so a missed run catches up), nothing booked
    if coalesce((cfg ->> 'checkup')::boolean, false) then
      v_months := coalesce((cfg ->> 'checkup_months')::int, 6);
      for r in select p.* from patients p where p.org_id = o.id and p.next_visit_at is null and p.last_visit_at is not null
                 and (p.last_visit_at at time zone v_tz)::date between v_today - make_interval(months => v_months) - interval '7 days' and v_today - make_interval(months => v_months) loop
        perform app.dispatch(o.id, r.id, 'whatsapp', r.phone,
          app.fill(coalesce(nullif(cfg ->> 'checkup_message', ''), 'Hi {{name}}, it has been {{months}} months since your last visit to {{clinic}}. Time for your check-up and cleaning. Book here: {{link}}'),
            jsonb_build_object('name', r.first_name, 'clinic', o.name, 'months', v_months, 'link', v_book)),
          'cmp:checkup:' || r.id || ':' || (r.last_visit_at at time zone v_tz)::date, 'recall');
        n := n + 1;
      end loop;
    end if;

    -- b) unfinished treatment plans: accepted, steps pending, no visit for N days, nothing booked
    if coalesce((cfg ->> 'unfinished_plans')::boolean, false) then
      v_days := coalesce((cfg ->> 'plan_days')::int, 30);
      for r in select distinct on (p.id) p.*, tp.id as plan_id, tp.title as plan_title from treatment_plans tp join patients p on p.id = tp.patient_id
               where tp.org_id = o.id and tp.status in ('accepted', 'in_progress') and p.next_visit_at is null
                 and exists (select 1 from plan_items pi where pi.plan_id = tp.id and pi.status in ('planned', 'scheduled'))
                 and coalesce(p.last_visit_at, tp.created_at) < now() - make_interval(days => v_days)
               order by p.id, tp.created_at desc loop
        perform app.dispatch(o.id, r.id, 'whatsapp', r.phone,
          app.fill(coalesce(nullif(cfg ->> 'plan_message', ''), 'Hi {{name}}, your treatment ({{plan}}) at {{clinic}} is not finished yet. Leaving it can make it harder and costlier later. Book your next visit: {{link}}'),
            jsonb_build_object('name', r.first_name, 'clinic', o.name, 'plan', r.plan_title, 'link', v_book)),
          'cmp:plan:' || r.plan_id || ':' || to_char(v_today, 'YYYY-MM'), 'plan_reminder');
        n := n + 1;
      end loop;
    end if;

    -- c) birthday wishes
    if coalesce((cfg ->> 'birthday')::boolean, false) then
      for r in select p.* from patients p where p.org_id = o.id and p.dob is not null
                 and extract(month from p.dob) = extract(month from v_today) and extract(day from p.dob) = extract(day from v_today) loop
        perform app.dispatch(o.id, r.id, 'whatsapp', r.phone,
          app.fill(coalesce(nullif(cfg ->> 'birthday_message', ''), 'Happy birthday, {{name}}! Wishing you a year full of smiles. Team {{clinic}}'),
            jsonb_build_object('name', r.first_name, 'clinic', o.name, 'link', v_book)),
          'cmp:bday:' || r.id || ':' || extract(year from v_today), 'birthday');
        n := n + 1;
      end loop;
    end if;

    -- d) festival greetings: list entries "YYYY-MM-DD Name"; patients seen in the last 2 years
    if coalesce((cfg ->> 'festivals')::boolean, false) then
      for f in select jsonb_array_elements_text(coalesce(cfg -> 'festival_list', '[]'::jsonb)) loop
        begin v_fdate := left(btrim(f), 10)::date; exception when others then continue; end;
        if v_fdate <> v_today then continue; end if;
        v_fname := nullif(btrim(substr(btrim(f), 11)), '');
        for r in select p.* from patients p where p.org_id = o.id and p.last_visit_at > now() - interval '2 years' loop
          perform app.dispatch(o.id, r.id, 'whatsapp', r.phone,
            app.fill(coalesce(nullif(cfg ->> 'festival_message', ''), 'Happy {{festival}}, {{name}}! Warm wishes to you and your family from {{clinic}}.'),
              jsonb_build_object('name', r.first_name, 'clinic', o.name, 'festival', coalesce(v_fname, 'festival'), 'link', v_book)),
            'cmp:fest:' || v_fdate || ':' || r.id, 'festival');
          n := n + 1;
        end loop;
      end loop;
    end if;
  end loop;
  return jsonb_build_object('queued', n);
end $$;

-- Owner's "Send due messages now" (Settings → Campaigns).
create or replace function public.run_campaigns_now(p_org uuid) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not app.has_perm(p_org, 'settings.manage') then raise exception 'not allowed'; end if;
  return app.run_campaigns(p_org);
end $$;
grant execute on function public.run_campaigns_now(uuid) to authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'dentosys-campaigns';
    perform cron.schedule('dentosys-campaigns', '20 * * * *', 'select app.run_campaigns()');
  end if;
end $$;
