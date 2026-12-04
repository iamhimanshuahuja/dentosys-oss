-- DentoSys v2 — all-in-one setup (generated: concatenation of supabase/migrations/*.sql). Run once in the Supabase SQL editor.

-- ═══ 0001_schema.sql ═══
-- ════════════════════════════════════════════════════════════════════════════
-- DentoSys v2 — core schema (portable PostgreSQL 15+)
-- Nothing in this file depends on Supabase. Runs on Neon, RDS, Cloud SQL, self-hosted…
-- Table & column names mirror src/data/types.ts 1:1.
-- ════════════════════════════════════════════════════════════════════════════
create extension if not exists pgcrypto;
create schema if not exists app;

-- updated_at helper
create or replace function app.touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

-- ── Tenancy ────────────────────────────────────────────────────────────────
create table public.profiles (
  id uuid primary key,                       -- = auth user id
  full_name text not null default '',
  email text, phone text, avatar_url text,
  is_superadmin boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,40}$'),
  plan text not null default 'starter' check (plan in ('starter','growth','enterprise')),
  status text not null default 'trial' check (status in ('trial','active','past_due','suspended','cancelled')),
  trial_ends_at date default (current_date + 14),
  settings jsonb not null default '{}'::jsonb,
  logo_url text,
  owner_id uuid references public.profiles(id),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.clinics (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null, code text not null,
  city text, address text, phone text, email text, color text,
  working_hours jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (org_id, code)
);

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  key text not null, name text not null, description text, color text,
  permissions text[] not null default '{}',
  is_system boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (org_id, key)
);

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,   -- null = invited, linked on signup by email/phone
  role_id uuid not null references public.roles(id),
  clinic_ids uuid[],                         -- null = all branches
  title text, specialization text, registration_no text,
  commission_pct numeric(5,2) default 0,
  color text,
  is_clinician boolean not null default false,
  is_active boolean not null default true,
  full_name text, email text, phone text,    -- denormalised for lists
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (org_id, user_id)
);

create table public.org_features (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  feature_key text not null,
  enabled boolean not null default true,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (org_id, feature_key)
);

create table public.org_counters (
  org_id uuid not null references public.organizations(id) on delete cascade,
  kind text not null,
  value bigint not null default 0,
  primary key (org_id, kind)
);

-- ── Patients ───────────────────────────────────────────────────────────────
create table public.patients (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id),
  code text not null,
  first_name text not null, last_name text,
  gender text check (gender in ('male','female','other')),
  dob date, phone text not null, email text, address text, city text, blood_group text,
  allergies text[] not null default '{}',
  medical_conditions text[] not null default '{}',
  medications text,
  emergency_contact jsonb,
  family_id uuid,
  source text, tags text[] not null default '{}', notes text,
  is_vip boolean not null default false,
  user_id uuid references public.profiles(id),          -- portal login
  balance numeric(12,2) not null default 0,
  last_visit_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (org_id, code)
);
create index on public.patients (org_id, phone);
create index on public.patients (org_id, last_visit_at desc);
create index patients_search_idx on public.patients using gin (to_tsvector('simple', coalesce(first_name,'')||' '||coalesce(last_name,'')||' '||coalesce(phone,'')||' '||coalesce(code,'')));

create table public.patient_documents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  kind text not null default 'other' check (kind in ('xray','photo','consent','report','other')),
  name text not null, url text not null, notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

-- ── Scheduling ─────────────────────────────────────────────────────────────
create table public.chairs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  name text not null, color text, is_active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.appointment_types (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null, duration int not null default 30, color text not null default '#D2F26B', price numeric(12,2),
  is_active boolean not null default true, online_bookable boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id),
  patient_id uuid not null references public.patients(id) on delete cascade,
  doctor_id uuid not null references public.memberships(id),
  chair_id uuid references public.chairs(id),
  type_id uuid references public.appointment_types(id),
  starts_at timestamptz not null, ends_at timestamptz not null,
  status text not null default 'scheduled' check (status in ('requested','scheduled','confirmed','checked_in','in_progress','completed','cancelled','no_show')),
  source text not null default 'staff' check (source in ('staff','online','walk_in','phone','portal')),
  token_no int, notes text, cancel_reason text, plan_item_id uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index on public.appointments (org_id, clinic_id, starts_at);
create index on public.appointments (patient_id, starts_at desc);
create index on public.appointments (doctor_id, starts_at);

-- ── Clinical ───────────────────────────────────────────────────────────────
create table public.treatments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  code text not null, name text not null, category text not null,
  price numeric(12,2) not null default 0, duration int not null default 30, tax_rate numeric(5,2) not null default 0,
  per_tooth boolean not null default false, is_active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (org_id, code)
);

create table public.chart_entries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  tooth smallint not null check (tooth between 11 and 85),
  surfaces text[] not null default '{}',
  condition text not null,
  status text not null default 'existing' check (status in ('existing','planned','in_progress','completed')),
  notes text, doctor_id uuid references public.memberships(id),
  recorded_on date not null default current_date,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on public.chart_entries (patient_id, tooth);

create table public.treatment_plans (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  doctor_id uuid references public.memberships(id),
  title text not null,
  status text not null default 'draft' check (status in ('draft','proposed','accepted','in_progress','completed','declined')),
  notes text, discount numeric(12,2) not null default 0, accepted_on date,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.plan_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  plan_id uuid not null references public.treatment_plans(id) on delete cascade,
  treatment_id uuid references public.treatments(id),
  name text not null, tooth smallint, surfaces text[] default '{}',
  phase int not null default 1, qty int not null default 1,
  price numeric(12,2) not null default 0, discount numeric(12,2) not null default 0,
  status text not null default 'planned' check (status in ('planned','scheduled','in_progress','completed','cancelled')),
  appointment_id uuid references public.appointments(id), sort int not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.clinical_notes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  appointment_id uuid references public.appointments(id), doctor_id uuid references public.memberships(id),
  kind text not null default 'soap' check (kind in ('soap','free','procedure')),
  subjective text, objective text, assessment text, plan text, body text, teeth smallint[],
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.medicines (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null, generic text, form text not null default 'tablet', strength text,
  default_dose text, default_frequency text, default_duration text, instructions text,
  contraindications text[] not null default '{}',
  is_favourite boolean not null default false, is_active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.prescriptions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  doctor_id uuid references public.memberships(id), appointment_id uuid references public.appointments(id),
  diagnosis text, items jsonb not null default '[]'::jsonb, advice text, follow_up_on date, teeth smallint[],
  status text not null default 'active' check (status in ('active','completed','cancelled')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.lab_orders (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id),
  patient_id uuid not null references public.patients(id) on delete cascade,
  doctor_id uuid references public.memberships(id),
  lab_name text not null, work_type text not null, teeth smallint[], shade text,
  sent_on date not null default current_date, due_on date, received_on date,
  status text not null default 'sent' check (status in ('draft','sent','in_progress','received','fitted','remake')),
  cost numeric(12,2), notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.consent_templates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null, body text not null, is_active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.signed_consents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  template_id uuid references public.consent_templates(id),
  name text not null, body text not null, signature text not null, signed_at timestamptz not null default now(),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

-- ── Billing ────────────────────────────────────────────────────────────────
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id),
  patient_id uuid not null references public.patients(id),
  number text not null,
  issued_on date not null default current_date, due_on date,
  status text not null default 'issued' check (status in ('draft','issued','partial','paid','void')),
  subtotal numeric(12,2) not null default 0, discount numeric(12,2) not null default 0, tax numeric(12,2) not null default 0,
  total numeric(12,2) not null default 0, paid numeric(12,2) not null default 0, balance numeric(12,2) not null default 0,
  notes text, plan_id uuid references public.treatment_plans(id), doctor_id uuid references public.memberships(id),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (org_id, number)
);
create index on public.invoices (org_id, issued_on desc);
create index on public.invoices (patient_id);

create table public.invoice_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  treatment_id uuid references public.treatments(id),
  description text not null, tooth smallint,
  qty numeric(10,2) not null default 1, unit_price numeric(12,2) not null default 0,
  discount numeric(12,2) not null default 0, tax_rate numeric(5,2) not null default 0, amount numeric(12,2) not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id),
  patient_id uuid not null references public.patients(id),
  invoice_id uuid references public.invoices(id) on delete set null,
  amount numeric(12,2) not null check (amount > 0),
  method text not null check (method in ('cash','upi','card','bank','cheque','wallet','insurance','online')),
  kind text not null default 'payment' check (kind in ('payment','advance','refund')),
  reference text, received_on date not null default current_date, received_by uuid references public.memberships(id), notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on public.payments (org_id, received_on desc);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id),
  category text not null, vendor text, description text,
  amount numeric(12,2) not null check (amount >= 0),
  method text not null default 'upi', spent_on date not null default current_date,
  status text not null default 'pending' check (status in ('pending','approved','paid','rejected')),
  receipt_url text, approved_by uuid references public.memberships(id),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

-- ── Inventory ──────────────────────────────────────────────────────────────
create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null, contact text, phone text, email text, gstin text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id),
  name text not null, sku text, category text not null default 'Other', unit text not null default 'pc',
  stock numeric(12,2) not null default 0, reorder_level numeric(12,2) not null default 0, cost numeric(12,2) not null default 0,
  supplier_id uuid references public.suppliers(id), expires_on date,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  item_id uuid not null references public.inventory_items(id) on delete cascade,
  qty numeric(12,2) not null, kind text not null check (kind in ('in','out','adjust')), note text,
  moved_on date not null default current_date,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

-- ── Communication ──────────────────────────────────────────────────────────
create table public.message_templates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  key text not null, name text not null,
  channel text not null check (channel in ('whatsapp','sms','email')),
  subject text, body text not null, is_active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.automations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null, trigger text not null, offset_minutes int not null default 0,
  template_id uuid not null references public.message_templates(id) on delete cascade,
  channels text[] not null default '{whatsapp}', is_active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.message_logs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  patient_id uuid references public.patients(id) on delete set null,
  channel text not null, "to" text not null, body text not null,
  status text not null default 'queued' check (status in ('queued','sent','delivered','read','failed')),
  sent_at timestamptz not null default now(), automation_id uuid references public.automations(id) on delete set null,
  provider_id text, error text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on public.message_logs (org_id, sent_at desc);

-- ── Platform ───────────────────────────────────────────────────────────────
create table public.audit_logs (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  actor_id uuid, actor_name text,
  table_name text not null, record_id text not null,
  action text not null check (action in ('insert','update','delete')),
  summary text, diff jsonb, at timestamptz not null default now()
);
create index on public.audit_logs (org_id, at desc);

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  name text not null, clinic_name text, phone text not null, email text, city text, plan text, message text,
  source text default 'website', utm text,
  status text not null default 'new' check (status in ('new','contacted','demo','won','lost')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  plan text not null, status text not null default 'active', amount numeric(12,2) not null,
  "interval" text not null default 'month', current_period_end date not null,
  provider text default 'razorpay', provider_ref text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

-- updated_at triggers on every table that has the column
do $$ declare t text; begin
  for t in select c.table_name from information_schema.columns c
           where c.table_schema = 'public' and c.column_name = 'updated_at' loop
    execute format('create trigger touch_%1$s before update on public.%1$I for each row execute function app.touch()', t);
  end loop;
end $$;

-- ═══ 0002_security.sql ═══
-- ════════════════════════════════════════════════════════════════════════════
-- DentoSys v2 — security: helpers, row-level security, audit, server functions.
-- Portable: identity comes from the standard PostgREST JWT claim (request.jwt.claims.sub),
-- which Supabase, PostgREST, Neon Authorize and Hasura-style setups all provide.
-- ════════════════════════════════════════════════════════════════════════════

-- current user id (works on Supabase and any PostgREST deployment)
create or replace function app.uid() returns uuid language sql stable as $$
  select nullif(coalesce(current_setting('request.jwt.claims', true)::json ->> 'sub', current_setting('request.jwt.claim.sub', true)), '')::uuid
$$;

create or replace function app.is_superadmin() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_superadmin from profiles where id = app.uid()), false)
$$;

create or replace function app.is_member(p_org uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from memberships where org_id = p_org and user_id = app.uid() and is_active)
$$;

create or replace function app.has_perm(p_org uuid, p_perm text) returns boolean language sql stable security definer set search_path = public as $$
  select app.is_superadmin() or exists (
    select 1 from memberships m join roles r on r.id = m.role_id
    where m.org_id = p_org and m.user_id = app.uid() and m.is_active and (r.key = 'owner' or p_perm = any (r.permissions)))
$$;

create or replace function app.my_patient_ids() returns setof uuid language sql stable security definer set search_path = public as $$
  select id from patients where user_id = app.uid()
$$;

-- ── Row-level security ─────────────────────────────────────────────────────
-- Rule of thumb: members of an org can READ its rows; WRITES need the matching permission.
do $$
declare
  r record;
  map jsonb := '{
    "clinics":"settings.manage", "roles":"staff.manage", "memberships":"staff.manage", "org_features":"settings.manage",
    "patients":"patients.edit", "patient_documents":"documents.manage",
    "chairs":"settings.manage", "appointment_types":"masters.manage", "appointments":"appointments.manage",
    "treatments":"masters.manage", "chart_entries":"clinical.edit", "treatment_plans":"clinical.edit", "plan_items":"clinical.edit",
    "clinical_notes":"clinical.edit", "medicines":"masters.manage", "prescriptions":"rx.write", "lab_orders":"labs.manage",
    "consent_templates":"masters.manage", "signed_consents":"documents.manage",
    "invoices":"billing.manage", "invoice_items":"billing.manage", "payments":"billing.manage", "expenses":"expenses.manage",
    "suppliers":"inventory.manage", "inventory_items":"inventory.manage", "stock_movements":"inventory.manage",
    "message_templates":"comms.manage", "automations":"comms.manage", "message_logs":"comms.send",
    "subscriptions":"settings.manage"
  }';
begin
  for r in select key as t, value #>> '{}' as perm from jsonb_each(map) loop
    execute format('alter table public.%I enable row level security', r.t);
    execute format('create policy "%1$s_read" on public.%1$I for select using (app.is_member(org_id) or app.is_superadmin())', r.t);
    execute format('create policy "%1$s_insert" on public.%1$I for insert with check (app.has_perm(org_id, %2$L))', r.t, r.perm);
    execute format('create policy "%1$s_update" on public.%1$I for update using (app.has_perm(org_id, %2$L)) with check (app.has_perm(org_id, %2$L))', r.t, r.perm);
    execute format('create policy "%1$s_delete" on public.%1$I for delete using (app.has_perm(org_id, %2$L))', r.t, r.perm);
  end loop;
end $$;

-- clinical writes also allowed for doctors on billing-free tables; queue staff may update appointment status
create policy "appointments_queue_update" on public.appointments for update using (app.has_perm(org_id, 'queue.manage'));
create policy "patients_delete_perm" on public.patients for delete using (app.has_perm(org_id, 'patients.delete'));
-- expenses approval
create policy "expenses_approve" on public.expenses for update using (app.has_perm(org_id, 'expenses.approve'));
-- doctors can create invoices only if they have billing.manage (default no) — handled by map above.

-- Patient portal: patients read their own records
create policy "portal_patient_self" on public.patients for select using (user_id = app.uid());
create policy "portal_appointments" on public.appointments for select using (patient_id in (select app.my_patient_ids()));
create policy "portal_appointments_cancel" on public.appointments for update using (patient_id in (select app.my_patient_ids())) with check (status = 'cancelled');
create policy "portal_invoices" on public.invoices for select using (patient_id in (select app.my_patient_ids()));
create policy "portal_prescriptions" on public.prescriptions for select using (patient_id in (select app.my_patient_ids()));
create policy "portal_documents" on public.patient_documents for select using (patient_id in (select app.my_patient_ids()));
create policy "portal_types" on public.appointment_types for select using (org_id in (select org_id from patients where user_id = app.uid()));
create policy "portal_clinics" on public.clinics for select using (org_id in (select org_id from patients where user_id = app.uid()));
create policy "portal_features" on public.org_features for select using (org_id in (select org_id from patients where user_id = app.uid()));
create policy "portal_members" on public.memberships for select using (org_id in (select org_id from patients where user_id = app.uid()));

-- organizations
alter table public.organizations enable row level security;
create policy "org_read" on public.organizations for select using (app.is_member(id) or app.is_superadmin() or id in (select org_id from patients where user_id = app.uid()));
create policy "org_update" on public.organizations for update using (app.has_perm(id, 'settings.manage')) with check (app.has_perm(id, 'settings.manage'));
create policy "org_superadmin" on public.organizations for all using (app.is_superadmin()) with check (app.is_superadmin());

-- profiles
alter table public.profiles enable row level security;
create policy "profile_self" on public.profiles for select using (id = app.uid() or app.is_superadmin()
  or exists (select 1 from memberships a join memberships b on a.org_id = b.org_id where a.user_id = app.uid() and b.user_id = profiles.id));
create policy "profile_self_update" on public.profiles for update using (id = app.uid()) with check (id = app.uid() and is_superadmin = (select is_superadmin from profiles where id = app.uid()));

-- audit, counters, leads
alter table public.audit_logs enable row level security;
create policy "audit_read" on public.audit_logs for select using (app.has_perm(org_id, 'audit.view'));
alter table public.org_counters enable row level security;      -- only via security-definer functions
alter table public.leads enable row level security;
create policy "leads_superadmin" on public.leads for all using (app.is_superadmin()) with check (app.is_superadmin());

-- ── Audit trigger ──────────────────────────────────────────────────────────
create or replace function app.audit() returns trigger language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_id text; v_name text;
begin
  v_org := coalesce((to_jsonb(new) ->> 'org_id'), (to_jsonb(old) ->> 'org_id'))::uuid;
  v_id  := coalesce((to_jsonb(new) ->> 'id'), (to_jsonb(old) ->> 'id'));
  select full_name into v_name from profiles where id = app.uid();
  insert into audit_logs (org_id, actor_id, actor_name, table_name, record_id, action, diff)
  values (v_org, app.uid(), v_name, tg_table_name, v_id, lower(tg_op),
          case when tg_op = 'UPDATE' then (select jsonb_object_agg(n.key, n.value) from jsonb_each(to_jsonb(new)) n where to_jsonb(old) -> n.key is distinct from n.value and n.key <> 'updated_at') end);
  return coalesce(new, old);
end $$;

do $$ declare t text; begin
  foreach t in array array['patients','appointments','chart_entries','treatment_plans','plan_items','prescriptions','invoices','payments','expenses',
                           'roles','memberships','org_features','clinics','treatments','inventory_items','lab_orders','signed_consents'] loop
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$I for each row execute function app.audit()', t);
  end loop;
end $$;

-- ── Server functions (called via db.fn.call in the app) ────────────────────

-- Atomic numbering for invoices / patient codes / daily tokens
create or replace function public.next_number(kind text, prefix text default null, clinic_id uuid default null)
returns text language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare v_org uuid; v bigint; v_key text := next_number.kind; v_kind text := next_number.kind; v_clinic uuid := next_number.clinic_id;
begin
  select m.org_id into v_org from memberships m where m.user_id = app.uid() and m.is_active
    and (v_clinic is null or exists (select 1 from clinics c where c.id = v_clinic and c.org_id = m.org_id)) limit 1;
  if v_org is null then raise exception 'not a member'; end if;
  if v_kind = 'token' then
    v_key := 'token:' || v_clinic::text || ':' || to_char(now() at time zone 'Asia/Kolkata', 'YYYYMMDD');
  end if;
  insert into org_counters as oc (org_id, kind, value)
    values (v_org, v_key, case when v_kind in ('invoice', 'patient') then 1001 else 1 end)
    on conflict (org_id, kind) do update set value = oc.value + 1
    returning oc.value into v;
  return case when v_kind = 'token' then v::text else coalesce(next_number.prefix, '') || v::text end;
end $$;

-- Self-serve onboarding: creates the org; client then seeds clinic/roles/features as owner.
create or replace function public.create_organization(name text, slug text, settings jsonb, owner_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_uid uuid := app.uid();
begin
  if v_uid is null then raise exception 'sign in first'; end if;
  insert into profiles (id, full_name) values (v_uid, '') on conflict (id) do nothing;
  insert into organizations (name, slug, settings, owner_id, status, plan) values (name, slug, settings, v_uid, 'trial', 'growth') returning id into v_id;
  -- bootstrap owner role + membership so subsequent RLS-checked inserts succeed
  insert into roles (org_id, key, name, permissions, is_system, color) values (v_id, 'owner', 'Owner', '{}', true, 'lime');
  insert into memberships (org_id, user_id, role_id, is_clinician, title)
    select v_id, v_uid, r.id, true, 'Owner' from roles r where r.org_id = v_id and r.key = 'owner';
  return jsonb_build_object('id', v_id);
end $$;

-- Public booking page: clinic info (no auth)
create or replace function public.public_clinic(slug text) returns jsonb language sql stable security definer set search_path = public as $$
  select case when o.id is null then null else jsonb_build_object(
    'org', jsonb_build_object('id', o.id, 'name', o.name, 'slug', o.slug, 'settings', jsonb_build_object('brand', o.settings -> 'brand')),
    'clinics', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'city', c.city, 'address', c.address, 'phone', c.phone, 'working_hours', c.working_hours)) from clinics c where c.org_id = o.id and c.is_active), '[]'),
    'types', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'duration', t.duration, 'color', t.color)) from appointment_types t where t.org_id = o.id and t.is_active and t.online_bookable), '[]'),
    'doctors', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'full_name', m.full_name, 'title', m.title, 'color', m.color, 'clinic_ids', m.clinic_ids)) from memberships m where m.org_id = o.id and m.is_active and m.is_clinician), '[]'),
    'feature', (select to_jsonb(f) from org_features f where f.org_id = o.id and f.feature_key = 'online_booking' and f.enabled)
  ) end
  from organizations o where o.slug = public_clinic.slug and o.status in ('trial','active')
$$;

-- Public booking page: free slots for a date
create or replace function public.public_slots(clinic_id uuid, date date, duration int default 20, doctor_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_wh jsonb; v_day text; v_from time; v_to time; v_tz text;
  t timestamptz; v_end timestamptz; v_cap int; v_busy int; result jsonb := '[]'::jsonb;
begin
  select c.working_hours, coalesce(o.settings ->> 'timezone', 'Asia/Kolkata') into v_wh, v_tz
    from clinics c join organizations o on o.id = c.org_id where c.id = public_slots.clinic_id;
  v_day := lower(to_char(public_slots.date, 'dy'));
  if v_wh is null or not coalesce((v_wh -> v_day ->> 'open')::boolean, false) then return result; end if;
  v_from := (v_wh -> v_day ->> 'from')::time;
  v_to := (v_wh -> v_day ->> 'to')::time;
  if public_slots.doctor_id is null then
    select greatest(1, count(*)) into v_cap from memberships m join clinics c on c.org_id = m.org_id
      where c.id = public_slots.clinic_id and m.is_clinician and m.is_active
        and (m.clinic_ids is null or public_slots.clinic_id = any (m.clinic_ids));
  else
    v_cap := 1;
  end if;
  t := (public_slots.date + v_from) at time zone v_tz;
  v_end := (public_slots.date + v_to) at time zone v_tz;
  while t + make_interval(mins => public_slots.duration) <= v_end loop
    if t > now() + interval '1 hour' then
      select count(*) into v_busy from appointments a
        where a.clinic_id = public_slots.clinic_id and a.status not in ('cancelled', 'no_show')
          and (public_slots.doctor_id is null or a.doctor_id = public_slots.doctor_id)
          and a.starts_at < t + make_interval(mins => public_slots.duration) and a.ends_at > t;
      if v_busy < v_cap then result := result || jsonb_build_array(t); end if;
    end if;
    t := t + interval '30 minutes';
  end loop;
  return result;
end $$;

-- Public booking: find-or-create patient by phone, create requested appointment
create or replace function public.public_book(org_id uuid, clinic_id uuid, type_id uuid, starts_at timestamptz, duration int, name text, phone text,
  email text default null, notes text default null, doctor_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare v_pat uuid; v_doc uuid := public_book.doctor_id; v_code text; v_appt uuid; v_digits text := right(regexp_replace(public_book.phone, '\D', '', 'g'), 10);
begin
  if length(v_digits) < 10 then raise exception 'invalid phone'; end if;
  if not exists (select 1 from clinics c where c.id = public_book.clinic_id and c.org_id = public_book.org_id) then raise exception 'invalid clinic'; end if;
  select p.id into v_pat from patients p where p.org_id = public_book.org_id and right(regexp_replace(p.phone, '\D', '', 'g'), 10) = v_digits limit 1;
  if v_pat is null then
    insert into org_counters as oc (org_id, kind, value) values (public_book.org_id, 'patient', 1001)
      on conflict (org_id, kind) do update set value = oc.value + 1 returning oc.value::text into v_code;
    v_code := (select coalesce(o.settings ->> 'patient_prefix', 'P-') from organizations o where o.id = public_book.org_id) || v_code;
    insert into patients (org_id, clinic_id, code, first_name, last_name, phone, email, source)
      values (public_book.org_id, public_book.clinic_id, v_code, split_part(trim(public_book.name), ' ', 1), nullif(substr(trim(public_book.name), length(split_part(trim(public_book.name), ' ', 1)) + 2), ''), public_book.phone, public_book.email, 'Website')
      returning id into v_pat;
  end if;
  if v_doc is null then select m.id into v_doc from memberships m where m.org_id = public_book.org_id and m.is_clinician and m.is_active order by random() limit 1; end if;
  insert into appointments (org_id, clinic_id, patient_id, doctor_id, type_id, starts_at, ends_at, status, source, notes)
    values (public_book.org_id, public_book.clinic_id, v_pat, v_doc, public_book.type_id, public_book.starts_at, public_book.starts_at + make_interval(mins => public_book.duration), 'requested', 'online', public_book.notes)
    returning id into v_appt;
  return jsonb_build_object('appointment', v_appt, 'patient', v_pat);
end $$;

-- Marketing site leads (anon)
create or replace function public.submit_lead(lead jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if coalesce(lead ->> 'name', '') = '' or length(regexp_replace(coalesce(lead ->> 'phone', ''), '\D', '', 'g')) < 10 then raise exception 'name and phone required'; end if;
  insert into leads (name, clinic_name, phone, email, city, plan, message, source, utm)
  values (left(lead ->> 'name', 120), left(lead ->> 'clinic_name', 160), left(lead ->> 'phone', 20), left(lead ->> 'email', 160), left(lead ->> 'city', 80),
          lead ->> 'plan', left(lead ->> 'message', 2000), coalesce(lead ->> 'source', 'website'), left(lead ->> 'utm', 300))
  returning id into v;
  return jsonb_build_object('id', v);
end $$;

grant execute on function public.public_clinic(text), public.public_slots(uuid, date, int, uuid), public.public_book(uuid, uuid, uuid, timestamptz, int, text, text, text, text, uuid), public.submit_lead(jsonb) to anon, authenticated;
grant execute on function public.next_number(text, text, uuid), public.create_organization(text, text, jsonb, uuid) to authenticated;
grant usage on schema app to anon, authenticated;
grant execute on all functions in schema app to anon, authenticated;

-- Super-admin "view as" (impersonation) audit entry. The view-as session itself is read-only in the app.
create or replace function public.log_impersonation(org_id uuid, target_user_id uuid, target_name text default null, actor_name text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not app.is_superadmin() then raise exception 'super admin only'; end if;
  insert into audit_logs (org_id, actor_id, actor_name, table_name, record_id, action, summary)
  values (log_impersonation.org_id, app.uid(), coalesce(log_impersonation.actor_name, 'Super admin') || ' (DentoSys HQ)', 'impersonation',
          log_impersonation.target_user_id::text, 'insert', 'started a read-only “view as ' || coalesce(log_impersonation.target_name, 'user') || '” session');
  return jsonb_build_object('ok', true);
end $$;
grant execute on function public.log_impersonation(uuid, uuid, text, text) to authenticated;

-- Platform super admin(s): auto-promoted by email (edit the list to add more).
create or replace function app.promote_superadmin() returns trigger language plpgsql as $$
begin
  if lower(coalesce(new.email, '')) in ('admin@dentosys.in') then new.is_superadmin := true; end if;
  return new;
end $$;
create trigger promote_superadmin before insert or update of email on public.profiles for each row execute function app.promote_superadmin();

-- ═══ 0003_supabase.sql ═══
-- ════════════════════════════════════════════════════════════════════════════
-- Supabase-specific glue. This is the ONLY migration tied to Supabase.
-- When moving to another Postgres host, replace this file with equivalents:
--   • profile-on-signup trigger  → call from your auth provider's webhook
--   • storage bucket             → S3 / R2 / GCS + signed URLs
--   • realtime publication       → logical replication / websockets of your choice
--   • pg_cron job                → any scheduler hitting the run-automations function
-- ════════════════════════════════════════════════════════════════════════════

-- 1. Create a profile row whenever someone signs up
create or replace function app.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, email, phone)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''), new.email, coalesce(new.phone, new.raw_user_meta_data ->> 'phone'))
  on conflict (id) do nothing;
  -- link pending staff invites (memberships created with this email/phone)
  update public.memberships set user_id = new.id
  where user_id is null and ((new.email is not null and lower(email) = lower(new.email))
     or (new.phone is not null and right(regexp_replace(phone, '\D', '', 'g'), 10) = right(regexp_replace(new.phone, '\D', '', 'g'), 10)));
  -- link a patient record to a portal login by phone (OTP sign-in)
  if new.phone is not null then
    update public.patients set user_id = new.id
    where user_id is null and right(regexp_replace(phone, '\D', '', 'g'), 10) = right(regexp_replace(new.phone, '\D', '', 'g'), 10);
  end if;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function app.handle_new_user();

-- profiles.id should follow auth.users
alter table public.profiles add constraint profiles_auth_fk foreign key (id) references auth.users(id) on delete cascade;

-- 2. Private storage bucket for X-rays, photos, consent PDFs, receipts
insert into storage.buckets (id, name, public) values ('patient-files', 'patient-files', false) on conflict (id) do nothing;
create policy "patient_files_rw" on storage.objects for all
  using (bucket_id = 'patient-files' and app.is_member((storage.foldername(name))[1]::uuid))
  with check (bucket_id = 'patient-files' and app.has_perm((storage.foldername(name))[1]::uuid, 'documents.manage'));

-- 3. Realtime for live calendar / queue / settings
alter publication supabase_realtime add table public.appointments, public.org_features, public.roles, public.memberships, public.message_logs, public.invoices, public.payments;

-- 4. Automations runner every 5 minutes (enable pg_cron + pg_net in the dashboard first)
-- select cron.schedule('run-automations', '*/5 * * * *', $$
--   select net.http_post(url := 'https://<project>.functions.supabase.co/run-automations',
--                        headers := jsonb_build_object('Authorization', 'Bearer <service-role-key>'));
-- $$);

-- ═══ 0004_prints_messaging.sql ═══
-- ════════════════════════════════════════════════════════════════════════════
-- DentoSys v2 — 0004: printing, sharing, one-click confirmations, notifications,
-- external messaging provider, scheduled automations, doctor day summaries, HQ leads.
-- Idempotent: safe to run more than once.
-- Uses plain Postgres. Two optional extensions make it fully hands-off:
--   pg_net  → sends messages to your provider's HTTP API
--   pg_cron → runs app.run_automations() every 5 minutes
-- Without them everything still works; messages are logged as "queued".
-- ════════════════════════════════════════════════════════════════════════════

create or replace function app.token() returns text language sql volatile as $$ select replace(gen_random_uuid()::text, '-', '') $$;

-- ── 1. Columns ─────────────────────────────────────────────────────────────
alter table public.memberships   add column if not exists qualifications text,
                                 add column if not exists signature_url text;
alter table public.prescriptions add column if not exists complaints text,
                                 add column if not exists clinic_id uuid references public.clinics(id) on delete set null,
                                 add column if not exists share_token text not null default app.token();
alter table public.invoices      add column if not exists share_token text not null default app.token();
alter table public.appointments  add column if not exists confirm_token text not null default app.token(),
                                 add column if not exists confirmed_at timestamptz,
                                 add column if not exists reminded_at timestamptz;
alter table public.message_logs  add column if not exists ref text,
                                 add column if not exists kind text;
alter table public.leads         add column if not exists notes text,
                                 add column if not exists follow_up_on date,
                                 add column if not exists org_id uuid references public.organizations(id) on delete set null;
alter table public.leads drop constraint if exists leads_status_check;
alter table public.leads add constraint leads_status_check check (status in ('new','contacted','demo','trial','won','lost'));

create unique index if not exists prescriptions_share_token_key on public.prescriptions (share_token);
create unique index if not exists invoices_share_token_key on public.invoices (share_token);
create unique index if not exists appointments_confirm_token_key on public.appointments (confirm_token);
create unique index if not exists message_logs_ref_key on public.message_logs (org_id, ref) where ref is not null;

-- ── 2. In-app notifications (bell + toast) ────────────────────────────────
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  clinic_id uuid references public.clinics(id) on delete cascade,
  member_id uuid references public.memberships(id) on delete cascade,   -- null = everyone in the org
  kind text not null default 'info', title text not null, body text, link text,
  read_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists notifications_org_created on public.notifications (org_id, created_at desc);
alter table public.notifications enable row level security;
drop policy if exists "notifications_read" on public.notifications;
drop policy if exists "notifications_write" on public.notifications;
drop policy if exists "notifications_update" on public.notifications;
create policy "notifications_read" on public.notifications for select using (app.is_member(org_id) and (member_id is null or member_id in (select id from memberships where user_id = app.uid())));
create policy "notifications_write" on public.notifications for insert with check (app.is_member(org_id));
create policy "notifications_update" on public.notifications for update using (app.is_member(org_id)) with check (app.is_member(org_id));

-- ── 3. Integrations (secrets: only settings.manage can read) ──────────────
create table if not exists public.integrations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  kind text not null,                -- 'messaging'
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (org_id, kind)
);
alter table public.integrations enable row level security;
drop policy if exists "integrations_admin" on public.integrations;
create policy "integrations_admin" on public.integrations for all using (app.has_perm(org_id, 'settings.manage')) with check (app.has_perm(org_id, 'settings.manage'));

do $$ declare t text; begin
  foreach t in array array['notifications','integrations'] loop
    if not exists (select 1 from pg_trigger where tgname = 'touch_' || t) then
      execute format('create trigger touch_%1$s before update on public.%1$I for each row execute function app.touch()', t);
    end if;
  end loop;
end $$;

-- ── 4. Doctor edits own print profile (signature, qualifications…) ────────
create or replace function public.update_my_membership(patch jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  update memberships m set
    title           = case when patch ? 'title' then patch ->> 'title' else m.title end,
    specialization  = case when patch ? 'specialization' then patch ->> 'specialization' else m.specialization end,
    registration_no = case when patch ? 'registration_no' then patch ->> 'registration_no' else m.registration_no end,
    qualifications  = case when patch ? 'qualifications' then patch ->> 'qualifications' else m.qualifications end,
    signature_url   = case when patch ? 'signature_url' then patch ->> 'signature_url' else m.signature_url end,
    phone           = case when patch ? 'phone' then patch ->> 'phone' else m.phone end
  where m.user_id = app.uid() and m.id = (patch ->> 'id')::uuid
  returning to_jsonb(m) into v;
  if v is null then raise exception 'membership not found'; end if;
  return v;
end $$;

-- ── 5. Helpers: templates, links, url-encoding ────────────────────────────
create or replace function app.urlencode(t text) returns text language sql immutable as $$
  select string_agg(case when c ~ '[A-Za-z0-9_.~-]' then c else
    (select string_agg('%' || upper(lpad(to_hex(b), 2, '0')), '') from (select get_byte(convert_to(c, 'UTF8'), i) b from generate_series(0, octet_length(convert_to(c, 'UTF8')) - 1) i) x) end, '' order by n)
  from regexp_split_to_table(coalesce(t, ''), '') with ordinality as s(c, n)
$$;

create or replace function app.json_inner(t text) returns text language sql immutable as $$
  select substr(to_json(coalesce(t, ''))::text, 2, length(to_json(coalesce(t, ''))::text) - 2)
$$;

-- {{key}} replacement from a jsonb object
create or replace function app.fill(tpl text, vars jsonb) returns text language plpgsql immutable as $$
declare k text; v text; out text := coalesce(tpl, '');
begin
  for k, v in select key, value from jsonb_each_text(coalesce(vars, '{}'::jsonb)) loop
    out := replace(out, '{{' || k || '}}', coalesce(v, ''));
  end loop;
  return out;
end $$;

create or replace function app.app_url(p_org uuid) returns text language sql stable security definer set search_path = public as $$
  select rtrim(coalesce(nullif((select config ->> 'app_url' from integrations where org_id = p_org and kind = 'messaging'), ''),
                        nullif(o.settings ->> 'app_url', ''), 'https://dentosys.in'), '/')
  from organizations o where o.id = p_org
$$;

create or replace function app.template(p_org uuid, p_key text, p_default text) returns text language sql stable security definer set search_path = public as $$
  select coalesce((select body from message_templates where org_id = p_org and key = p_key and is_active order by updated_at desc limit 1), p_default)
$$;

create or replace function app.feature_cfg(p_org uuid, p_key text) returns jsonb language sql stable security definer set search_path = public as $$
  select case when enabled then coalesce(config, '{}'::jsonb) else null end from org_features where org_id = p_org and feature_key = p_key
$$;

-- ── 6. Dispatch through the clinic's own provider (generic HTTP API) ──────
-- integrations.config (kind 'messaging'):
--   enabled, url, method (POST|GET), headers (json object), body (json template),
--   country_code ('91'), app_url. Placeholders: {{to}} {{to_local}} {{message}} {{link}} {{name}} {{clinic}}
create or replace function app.dispatch(p_org uuid, p_patient uuid, p_channel text, p_to text, p_body text,
                                        p_ref text default null, p_kind text default null, p_link text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  cfg jsonb; v_id uuid; v_req bigint; v_digits text; v_to text; v_url text; v_body text; v_headers jsonb; v_vars jsonb; v_status text := 'queued'; v_err text;
begin
  if p_ref is not null and exists (select 1 from message_logs where org_id = p_org and ref = p_ref) then return null; end if;
  insert into message_logs (org_id, patient_id, channel, "to", body, status, sent_at, ref, kind)
    values (p_org, p_patient, coalesce(p_channel, 'whatsapp'), coalesce(p_to, ''), p_body, 'queued', now(), p_ref, p_kind)
    returning id into v_id;
  select config into cfg from integrations where org_id = p_org and kind = 'messaging';
  if cfg is null or not coalesce((cfg ->> 'enabled')::boolean, false) or coalesce(cfg ->> 'url', '') = '' or coalesce(p_to, '') = ''
     or to_regnamespace('net') is null then return v_id; end if;   -- no provider / pg_net → stays queued

  v_digits := regexp_replace(p_to, '\D', '', 'g');
  v_to := case when length(v_digits) = 10 then coalesce(nullif(cfg ->> 'country_code', ''), '91') || v_digits else v_digits end;
  v_vars := jsonb_build_object('to', v_to, 'to_local', right(v_digits, 10), 'message', p_body, 'link', coalesce(p_link, ''),
                               'name', coalesce((select first_name from patients where id = p_patient), ''),
                               'clinic', coalesce((select name from organizations where id = p_org), ''), 'channel', coalesce(p_channel, 'whatsapp'));
  begin
    v_headers := coalesce(nullif(cfg ->> 'headers', '')::jsonb, '{}'::jsonb) || jsonb_build_object('Content-Type', 'application/json');
    if upper(coalesce(cfg ->> 'method', 'POST')) = 'GET' then
      v_url := app.fill(cfg ->> 'url', (select jsonb_object_agg(key, app.urlencode(value)) from jsonb_each_text(v_vars)));
      execute 'select net.http_get(url := $1, headers := $2)' into v_req using v_url, v_headers;
    else
      v_url := app.fill(cfg ->> 'url', (select jsonb_object_agg(key, app.urlencode(value)) from jsonb_each_text(v_vars)));
      v_body := app.fill(coalesce(nullif(cfg ->> 'body', ''), '{"to":"{{to}}","message":"{{message}}"}'),
                         (select jsonb_object_agg(key, app.json_inner(value)) from jsonb_each_text(v_vars)));
      execute 'select net.http_post(url := $1, body := $2, headers := $3)' into v_req using v_url, v_body::jsonb, v_headers;
    end if;
    v_status := 'sent';
  exception when others then
    v_status := 'failed'; v_err := sqlerrm;
  end;
  update message_logs set status = v_status, provider_id = v_req::text, error = v_err where id = v_id;
  return v_id;
end $$;

-- staff "Send on WhatsApp" (replaces the edge function; portable)
create or replace function public.send_message(patient_id uuid default null, channel text default 'whatsapp', "to" text default null, body text default '',
                                               org_id uuid default null, kind text default null, link text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
#variable_conflict use_variable
declare v_org uuid := send_message.org_id; v_to text := send_message."to"; v_id uuid;
begin
  if v_org is null then select p.org_id, coalesce(v_to, p.phone) into v_org, v_to from patients p where p.id = send_message.patient_id; end if;
  if v_org is null or not app.has_perm(v_org, 'comms.send') then raise exception 'not allowed'; end if;
  v_id := app.dispatch(v_org, send_message.patient_id, send_message.channel, v_to, send_message.body, null, coalesce(send_message.kind, 'manual'), send_message.link);
  return (select to_jsonb(m) from message_logs m where m.id = v_id);
end $$;

-- provider test + delivery check (reads pg_net's response table when present)
create or replace function public.message_delivery(id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare m message_logs; r record;
begin
  select * into m from message_logs where message_logs.id = message_delivery.id;
  if m.id is null or not app.is_member(m.org_id) then raise exception 'not found'; end if;
  if m.provider_id is not null and to_regclass('net._http_response') is not null then
    execute 'select status_code, left(content::text, 400) as content, error_msg from net._http_response where id = $1' into r using m.provider_id::bigint;
    if r is not null and r.status_code is not null then
      update message_logs set status = case when r.status_code between 200 and 299 then 'delivered' else 'failed' end,
        error = case when r.status_code between 200 and 299 then null else 'HTTP ' || r.status_code || ': ' || coalesce(r.content, r.error_msg, '') end
      where message_logs.id = m.id;
      return jsonb_build_object('status', case when r.status_code between 200 and 299 then 'delivered' else 'failed' end, 'http', r.status_code, 'response', r.content);
    end if;
  end if;
  return jsonb_build_object('status', m.status, 'error', m.error);
end $$;

-- ── 7. Public documents (WhatsApp links): invoice / prescription by token ─
create or replace function public.public_document(kind text, token text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_org uuid; v_patient uuid; v_doctor uuid; v_clinic uuid; doc jsonb; extra jsonb := '{}'::jsonb;
begin
  if public_document.kind = 'rx' then
    select to_jsonb(p), p.org_id, p.patient_id, p.doctor_id, p.clinic_id into doc, v_org, v_patient, v_doctor, v_clinic from prescriptions p where p.share_token = public_document.token;
  elsif public_document.kind = 'invoice' then
    select to_jsonb(i), i.org_id, i.patient_id, i.doctor_id, i.clinic_id into doc, v_org, v_patient, v_doctor, v_clinic from invoices i where i.share_token = public_document.token;
    extra := jsonb_build_object(
      'items', coalesce((select jsonb_agg(to_jsonb(it) order by it.created_at) from invoice_items it where it.invoice_id = (doc ->> 'id')::uuid), '[]'),
      'payments', coalesce((select jsonb_agg(to_jsonb(py) order by py.received_on) from payments py where py.invoice_id = (doc ->> 'id')::uuid), '[]'));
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

-- ── 8. One-click appointment confirm / cancel ─────────────────────────────
create or replace function public.public_appointment(token text) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', a.id, 'status', a.status, 'starts_at', a.starts_at, 'ends_at', a.ends_at, 'confirmed_at', a.confirmed_at,
    'patient', p.first_name, 'doctor', m.full_name, 'type', t.name,
    'clinic', jsonb_build_object('name', c.name, 'address', c.address, 'phone', c.phone, 'city', c.city),
    'org', jsonb_build_object('name', o.name, 'slug', o.slug, 'logo_url', o.logo_url, 'timezone', coalesce(o.settings ->> 'timezone', 'Asia/Kolkata'), 'brand', o.settings -> 'brand'))
  from appointments a join patients p on p.id = a.patient_id join clinics c on c.id = a.clinic_id join organizations o on o.id = a.org_id
  left join memberships m on m.id = a.doctor_id left join appointment_types t on t.id = a.type_id
  where a.confirm_token = public_appointment.token
$$;

create or replace function public.public_appointment_action(token text, action text, reason text default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare a appointments; v_name text; v_when text; v_tz text;
begin
  select * into a from appointments where confirm_token = public_appointment_action.token;
  if a.id is null then raise exception 'link expired'; end if;
  if a.status in ('completed', 'cancelled', 'no_show', 'checked_in', 'in_progress') then return public.public_appointment(token); end if;
  select p.first_name || coalesce(' ' || p.last_name, ''), coalesce(o.settings ->> 'timezone', 'Asia/Kolkata') into v_name, v_tz
    from patients p join organizations o on o.id = p.org_id where p.id = a.patient_id;
  v_when := to_char(a.starts_at at time zone v_tz, 'Dy DD Mon, HH12:MI AM');
  if public_appointment_action.action = 'confirm' then
    update appointments set status = case when status in ('requested', 'scheduled') then 'confirmed' else status end, confirmed_at = now() where id = a.id;
    insert into notifications (org_id, clinic_id, kind, title, body, link)
      values (a.org_id, a.clinic_id, 'confirmed', v_name || ' confirmed', v_when, '/app/calendar?date=' || to_char(a.starts_at at time zone v_tz, 'YYYY-MM-DD'));
    if a.doctor_id is not null then
      insert into notifications (org_id, clinic_id, member_id, kind, title, body, link)
        values (a.org_id, a.clinic_id, a.doctor_id, 'confirmed', v_name || ' confirmed', v_when, '/app/calendar');
    end if;
  elsif public_appointment_action.action = 'cancel' then
    update appointments set status = 'cancelled', cancel_reason = coalesce(reason, 'Cancelled by patient via link') where id = a.id;
    insert into notifications (org_id, clinic_id, kind, title, body, link)
      values (a.org_id, a.clinic_id, 'cancelled', v_name || ' cancelled', v_when, '/app/calendar');
  end if;
  return public.public_appointment(token);
end $$;

-- ── 9. Automations (run every 5 min by pg_cron, or "Run now" in Settings) ─
-- Rules live in org_features.config of 'automations' + 'reviews'; text in message_templates (keys below).
create or replace function app.run_automations(p_only_org uuid default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o record; a record; d record; cfg jsonb; rev jsonb; v_tz text; v_now_local timestamp; v_today date; v_url text; n int := 0;
  v_first timestamptz; v_last timestamptz; v_cnt int; v_pat int; v_amt numeric; v_owner boolean; v_msg text; v_hhmm text;
begin
  -- refresh delivery status for recent provider calls
  if to_regclass('net._http_response') is not null then
    execute $q$ update message_logs ml set status = case when r.status_code between 200 and 299 then 'delivered' else 'failed' end,
                 error = case when r.status_code between 200 and 299 then null else 'HTTP ' || r.status_code end
               from net._http_response r where ml.status = 'sent' and ml.provider_id ~ '^\d+$' and r.id = ml.provider_id::bigint and r.status_code is not null $q$;
  end if;

  for o in select * from organizations where status in ('trial', 'active') and (p_only_org is null or id = p_only_org) loop
    cfg := app.feature_cfg(o.id, 'automations');
    if cfg is null then continue; end if;
    v_tz := coalesce(o.settings ->> 'timezone', 'Asia/Kolkata');
    v_now_local := now() at time zone v_tz;
    v_today := v_now_local::date;
    v_url := app.app_url(o.id);

    -- a) appointment reminders with one-click confirm link
    if coalesce((cfg ->> 'reminders')::boolean, true) then
      for a in select ap.*, p.first_name, p.phone, c.name as clinic_name, m.full_name as doctor_name from appointments ap
                 join patients p on p.id = ap.patient_id join clinics c on c.id = ap.clinic_id left join memberships m on m.id = ap.doctor_id
               where ap.org_id = o.id and ap.status in ('scheduled', 'confirmed') and ap.reminded_at is null
                 and ap.starts_at > now() and ap.starts_at <= now() + make_interval(hours => coalesce((cfg ->> 'reminder_hours')::int, 24)) loop
        perform app.dispatch(o.id, a.patient_id, 'whatsapp', a.phone,
          app.fill(app.template(o.id, 'appointment_reminder', 'Hi {{name}}, a reminder of your appointment at {{clinic}} with {{doctor}} on {{when}}. Tap to confirm or reschedule: {{link}}'),
            jsonb_build_object('name', a.first_name, 'clinic', a.clinic_name, 'doctor', coalesce(a.doctor_name, 'your dentist'), 'when', to_char(a.starts_at at time zone v_tz, 'Dy DD Mon, HH12:MI AM'), 'link', v_url || '/c/' || a.confirm_token)),
          'reminder:' || a.id, 'appointment_reminder', v_url || '/c/' || a.confirm_token);
        update appointments set reminded_at = now() where id = a.id; n := n + 1;
      end loop;
    end if;

    -- b) follow-up reminders (prescription "next visit") with one-click booking link
    if coalesce((cfg ->> 'follow_ups')::boolean, true) then
      for a in select rx.id, rx.patient_id, rx.follow_up_on, p.first_name, p.phone from prescriptions rx join patients p on p.id = rx.patient_id
               where rx.org_id = o.id and rx.follow_up_on = v_today + coalesce((cfg ->> 'follow_up_days_before')::int, 1)
                 and not exists (select 1 from appointments x where x.patient_id = rx.patient_id and x.status not in ('cancelled', 'no_show') and (x.starts_at at time zone v_tz)::date between v_today and rx.follow_up_on + 3) loop
        perform app.dispatch(o.id, a.patient_id, 'whatsapp', a.phone,
          app.fill(app.template(o.id, 'follow_up', 'Hi {{name}}, your follow-up visit at {{clinic}} is due on {{date}}. Book your slot in one tap: {{link}}'),
            jsonb_build_object('name', a.first_name, 'clinic', o.name, 'date', to_char(a.follow_up_on, 'DD Mon'), 'link', v_url || '/book/' || o.slug || '?p=' || a.patient_id || '&d=' || a.follow_up_on)),
          'followup:' || a.id, 'follow_up', v_url || '/book/' || o.slug);
        n := n + 1;
      end loop;
    end if;

    -- c) Google review request after a completed visit
    rev := app.feature_cfg(o.id, 'reviews');
    if rev is not null and coalesce(rev ->> 'review_url', '') <> '' then
      for a in select ap.id, ap.patient_id, p.first_name, p.phone from appointments ap join patients p on p.id = ap.patient_id
               where ap.org_id = o.id and ap.status = 'completed'
                 and ap.updated_at <= now() - make_interval(mins => coalesce((rev ->> 'delay_minutes')::int, 120))
                 and ap.updated_at > now() - interval '3 days'
                 and not exists (select 1 from message_logs ml where ml.org_id = o.id and ml.patient_id = ap.patient_id and ml.kind = 'review_request' and ml.sent_at > now() - interval '60 days') loop
        perform app.dispatch(o.id, a.patient_id, 'whatsapp', a.phone,
          app.fill(app.template(o.id, 'review_request', 'Hi {{name}} 😊 Thank you for visiting {{clinic}} today! We hope you are smiling brighter. If you have a minute, a Google review would mean a lot to our team: {{link}}'),
            jsonb_build_object('name', a.first_name, 'clinic', o.name, 'link', rev ->> 'review_url')),
          'review:' || a.id, 'review_request', rev ->> 'review_url');
        n := n + 1;
      end loop;
    end if;

    -- d) doctor morning brief & night summary (to each active clinician's mobile + in-app)
    v_hhmm := to_char(v_now_local, 'HH24:MI');
    for d in select m.*, r.key as role_key from memberships m join roles r on r.id = m.role_id where m.org_id = o.id and m.is_active and m.is_clinician loop
      v_owner := d.role_key in ('owner', 'admin');
      if coalesce((cfg ->> 'doctor_morning')::boolean, true) and v_hhmm >= coalesce(cfg ->> 'morning_time', '08:00') and v_hhmm < '12:00' then
        select count(*), min(starts_at), max(starts_at) into v_cnt, v_first, v_last from appointments
          where doctor_id = d.id and status not in ('cancelled', 'no_show') and (starts_at at time zone v_tz)::date = v_today;
        v_msg := case when v_cnt = 0 then app.fill('Good morning {{doctor}} ☀️ No appointments booked for you today ({{date}}). Have a lovely day!',
                                                   jsonb_build_object('doctor', d.full_name, 'date', to_char(v_today, 'Dy DD Mon')))
          else app.fill(app.template(o.id, 'doctor_morning', 'Good morning {{doctor}} ☀️ Today ({{date}}) you have {{count}} appointment(s). First at {{first}}, last at {{last}}. Have a great day!'),
                 jsonb_build_object('doctor', d.full_name, 'date', to_char(v_today, 'Dy DD Mon'), 'count', v_cnt,
                   'first', to_char(v_first at time zone v_tz, 'HH12:MI AM'), 'last', to_char(v_last at time zone v_tz, 'HH12:MI AM'))) end;
        if app.dispatch(o.id, null, 'whatsapp', d.phone, v_msg, 'am:' || d.id || ':' || v_today, 'doctor_morning') is not null then
          insert into notifications (org_id, member_id, kind, title, body, link) values (o.id, d.id, 'summary', 'Today''s schedule', v_msg, '/app/calendar');
          n := n + 1;
        end if;
      end if;
      if coalesce((cfg ->> 'doctor_night')::boolean, true) and v_hhmm >= coalesce(cfg ->> 'night_time', '21:00') then
        select count(distinct patient_id) into v_pat from appointments
          where (v_owner or doctor_id = d.id) and org_id = o.id and status in ('completed', 'checked_in', 'in_progress') and (starts_at at time zone v_tz)::date = v_today;
        select coalesce(sum(case when py.kind = 'refund' then -py.amount else py.amount end), 0) into v_amt from payments py left join invoices i on i.id = py.invoice_id
          where py.org_id = o.id and py.received_on = v_today and (v_owner or i.doctor_id = d.id);
        v_msg := app.fill(app.template(o.id, 'doctor_night', 'Good night {{doctor}} 🌙 Today''s summary{{scope}}: {{patients}} patient(s) seen, ₹{{amount}} collected. Rest well!'),
                 jsonb_build_object('doctor', d.full_name, 'patients', v_pat, 'amount', to_char(v_amt, 'FM99,99,99,990'), 'scope', case when v_owner then ' (clinic)' else '' end));
        if app.dispatch(o.id, null, 'whatsapp', d.phone, v_msg, 'pm:' || d.id || ':' || v_today, 'doctor_night') is not null then
          insert into notifications (org_id, member_id, kind, title, body, link) values (o.id, d.id, 'summary', 'Day summary', v_msg, '/app/reports');
          n := n + 1;
        end if;
      end if;
    end loop;
  end loop;
  return jsonb_build_object('sent', n);
end $$;

create or replace function public.run_automations_now(org_id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not app.has_perm(run_automations_now.org_id, 'comms.manage') then raise exception 'not allowed'; end if;
  return app.run_automations(run_automations_now.org_id);
end $$;

-- ── 10. Grants ─────────────────────────────────────────────────────────────
grant execute on function public.public_document(text, text), public.public_appointment(text), public.public_appointment_action(text, text, text) to anon, authenticated;
grant execute on function public.update_my_membership(jsonb), public.send_message(uuid, text, text, text, uuid, text, text),
  public.message_delivery(uuid), public.run_automations_now(uuid) to authenticated;
grant execute on all functions in schema app to anon, authenticated;
grant select, insert, update, delete on public.notifications, public.integrations to authenticated;

-- ═══ 0005_supabase_realtime_cron.sql ═══
-- ════════════════════════════════════════════════════════════════════════════
-- Supabase glue for 0004 (idempotent). Other hosts: use any logical-replication
-- feed for realtime and any scheduler that runs `select app.run_automations()`.
-- ════════════════════════════════════════════════════════════════════════════

-- Realtime on every tenant table, so open screens update when another user changes data.
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
  foreach t in array array['clinics','memberships','roles','org_features','patients','patient_documents','chairs','appointment_types','appointments',
                           'chart_entries','treatments','treatment_plans','plan_items','clinical_notes','medicines','prescriptions','lab_orders',
                           'consent_templates','signed_consents','invoices','invoice_items','payments','expenses','suppliers','inventory_items',
                           'stock_movements','message_templates','automations','message_logs','notifications','leads','organizations','subscriptions'] loop
    if to_regclass('public.' || t) is not null and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- pg_net (outbound HTTP to your messaging provider) and pg_cron (scheduler).
do $$ begin create extension if not exists pg_net; exception when others then raise notice 'pg_net not available: %', sqlerrm; end $$;
do $$ begin create extension if not exists pg_cron; exception when others then raise notice 'pg_cron not available: %', sqlerrm; end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'dentosys-automations';
    perform cron.schedule('dentosys-automations', '*/5 * * * *', 'select app.run_automations()');
  end if;
end $$;

-- ═══ 0006_phone_plus91.sql ═══
-- ════════════════════════════════════════════════════════════════════════════
-- DentoSys v2 — 0006: every phone number is stored as +91XXXXXXXXXX (E.164).
-- A trigger normalises on insert/update (covers online booking, website leads,
-- sign-ups and the API), and existing rows are backfilled. Idempotent.
-- Mirrors src/lib/phone.ts → normPhone().
-- ════════════════════════════════════════════════════════════════════════════

create or replace function app.norm_phone(p text) returns text language plpgsql immutable as $$
declare raw text := btrim(coalesce(p, '')); d text;
begin
  if raw = '' then return p; end if;
  d := regexp_replace(raw, '\D', '', 'g');
  if d = '' then return p; end if;
  if left(raw, 1) = '+' and left(d, 2) <> '91' then return '+' || d; end if;   -- another country: keep
  if length(d) = 10 then return '+91' || d; end if;
  if length(d) = 11 and left(d, 1) = '0' then return '+91' || substr(d, 2); end if;
  if length(d) = 12 and left(d, 2) = '91' then return '+' || d; end if;
  if length(d) = 13 and left(d, 3) = '091' then return '+' || substr(d, 2); end if;
  if left(raw, 1) = '+' or length(d) > 10 then return '+' || d; end if;
  return '+91' || d;
end $$;

create or replace function app.norm_phone_trg() returns trigger language plpgsql as $$
begin
  new.phone := app.norm_phone(new.phone);
  return new;
end $$;

create or replace function app.norm_patient_phone_trg() returns trigger language plpgsql as $$
begin
  new.phone := app.norm_phone(new.phone);
  if new.emergency_contact ? 'phone' and coalesce(new.emergency_contact ->> 'phone', '') <> '' then
    new.emergency_contact := jsonb_set(new.emergency_contact, '{phone}', to_jsonb(app.norm_phone(new.emergency_contact ->> 'phone')));
  end if;
  return new;
end $$;

do $$ declare t text; begin
  foreach t in array array['patients','memberships','clinics','profiles','leads','suppliers'] loop
    execute format('drop trigger if exists norm_phone on public.%I', t);
    execute format('create trigger norm_phone before insert or update of phone%s on public.%I for each row execute function app.%s()',
                   case when t = 'patients' then ', emergency_contact' else '' end, t,
                   case when t = 'patients' then 'norm_patient_phone_trg' else 'norm_phone_trg' end);
  end loop;
end $$;

-- backfill (only rows that change)
update public.patients    set phone = app.norm_phone(phone) where phone is distinct from app.norm_phone(phone);
update public.patients    set emergency_contact = jsonb_set(emergency_contact, '{phone}', to_jsonb(app.norm_phone(emergency_contact ->> 'phone')))
  where emergency_contact ? 'phone' and coalesce(emergency_contact ->> 'phone', '') <> '' and emergency_contact ->> 'phone' is distinct from app.norm_phone(emergency_contact ->> 'phone');
update public.memberships set phone = app.norm_phone(phone) where phone is not null and phone is distinct from app.norm_phone(phone);
update public.clinics     set phone = app.norm_phone(phone) where phone is not null and phone is distinct from app.norm_phone(phone);
update public.profiles    set phone = app.norm_phone(phone) where phone is not null and phone is distinct from app.norm_phone(phone);
update public.leads       set phone = app.norm_phone(phone) where phone is distinct from app.norm_phone(phone);
update public.suppliers   set phone = app.norm_phone(phone) where phone is not null and phone is distinct from app.norm_phone(phone);
update public.message_logs set "to" = app.norm_phone("to") where "to" <> '' and "to" is distinct from app.norm_phone("to");

grant execute on function app.norm_phone(text) to anon, authenticated;

-- Super admin "view as" with editing enabled can update a doctor's print profile too.
create or replace function public.update_my_membership(patch jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  update memberships m set
    title           = case when patch ? 'title' then patch ->> 'title' else m.title end,
    specialization  = case when patch ? 'specialization' then patch ->> 'specialization' else m.specialization end,
    registration_no = case when patch ? 'registration_no' then patch ->> 'registration_no' else m.registration_no end,
    qualifications  = case when patch ? 'qualifications' then patch ->> 'qualifications' else m.qualifications end,
    signature_url   = case when patch ? 'signature_url' then patch ->> 'signature_url' else m.signature_url end,
    phone           = case when patch ? 'phone' then app.norm_phone(patch ->> 'phone') else m.phone end
  where (m.user_id = app.uid() or app.is_superadmin()) and m.id = (patch ->> 'id')::uuid
  returning to_jsonb(m) into v;
  if v is null then raise exception 'membership not found'; end if;
  return v;
end $$;

-- ═══ 0007_ai.sql ═══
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

-- ═══ 0008_ai_vault.sql ═══
-- ════════════════════════════════════════════════════════════════════════════
-- DentoSys v2 — 0008: AI provider settings from Supabase Vault (alternative to Edge Function secrets).
-- Store once in the SQL editor (your AI provider's key; never commit it):
--   select vault.create_secret('<key>', 'ai_api_key');  -- also ai_provider, ai_model, ai_base_url (optional)
-- Only the service role (the `ai` Edge Function) can read them. Idempotent; no-op where Vault is absent.
-- ════════════════════════════════════════════════════════════════════════════
do $outer$ begin
  if exists (select 1 from pg_extension where extname = 'supabase_vault') then
    execute $f$
      create or replace function public.ai_runtime_config() returns jsonb language sql stable security definer set search_path = '' as $$
        select coalesce(jsonb_object_agg(name, decrypted_secret), '{}'::jsonb)
        from vault.decrypted_secrets where name in ('ai_provider', 'ai_api_key', 'ai_model', 'ai_base_url')
      $$ $f$;
    -- safe check for admins: shows what is set, never the key itself
    execute $f$
      create or replace function public.ai_config_status() returns jsonb language sql stable security definer set search_path = '' as $$
        select jsonb_build_object(
          'provider', max(decrypted_secret) filter (where name = 'ai_provider'),
          'model', max(decrypted_secret) filter (where name = 'ai_model'),
          'base_url', max(decrypted_secret) filter (where name = 'ai_base_url'),
          'key_set', bool_or(name = 'ai_api_key' and length(decrypted_secret) > 10),
          'key_ends', right(max(decrypted_secret) filter (where name = 'ai_api_key'), 4))
        from vault.decrypted_secrets where name like 'ai\_%'
      $$ $f$;
    revoke all on function public.ai_runtime_config() from public, anon, authenticated;
    revoke all on function public.ai_config_status() from public, anon, authenticated;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      grant execute on function public.ai_runtime_config() to service_role;
    end if;
  end if;
end $outer$;

-- ═══ 0009_ai_chat_log.sql ═══
-- ════════════════════════════════════════════════════════════════════════════
-- DentoSys v2 — 0009: AI chat history for super admin review (30 days).
-- Every Ask AI question (answered, off-topic or failed) and every patient brief is logged by the `ai`
-- Edge Function (service role). Only super admins can read it (HQ → AI history). Rows older than
-- 30 days are deleted daily by pg_cron, and on every insert as a fallback. Idempotent.
-- ════════════════════════════════════════════════════════════════════════════
create table if not exists public.ai_chat_logs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  clinic_id uuid,
  user_id uuid,
  member_name text,
  kind text not null check (kind in ('chat', 'summary')),
  status text not null check (status in ('answered', 'off_topic', 'error', 'limit')),
  question text,
  answer text,
  patient_id uuid,
  patient_codes text[] not null default '{}',
  model text,
  ms int,
  created_at timestamptz not null default now()
);
create index if not exists ai_chat_logs_created on public.ai_chat_logs (created_at desc);
create index if not exists ai_chat_logs_org on public.ai_chat_logs (org_id, created_at desc);

alter table public.ai_chat_logs enable row level security;
drop policy if exists "ai_chat_logs_read" on public.ai_chat_logs;
create policy "ai_chat_logs_read" on public.ai_chat_logs for select using (app.is_superadmin());
-- no write policies: the Edge Function writes with the service role

create or replace function app.ai_chat_logs_trim() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if random() < 0.05 then delete from ai_chat_logs where created_at < now() - interval '30 days'; end if;
  return null;
end $$;
drop trigger if exists trim_ai_chat_logs on public.ai_chat_logs;
create trigger trim_ai_chat_logs after insert on public.ai_chat_logs for each statement execute function app.ai_chat_logs_trim();

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'dentosys-ai-log-retention';
    perform cron.schedule('dentosys-ai-log-retention', '15 3 * * *', $c$delete from public.ai_chat_logs where created_at < now() - interval '30 days'$c$);
  end if;
end $$;

-- ═══ 0010_hq_messaging.sql ═══
-- ════════════════════════════════════════════════════════════════════════════
-- DentoSys v2 — 0010: HQ messaging to leads (super admin only).
--   • platform_settings: DentoSys-wide settings; id 'messaging' holds the HQ sender
--     (same shape as a clinic's integrations.config: url, method, headers, body, …).
--   • lead_messages: every WhatsApp/SMS sent to a lead (or as a test), with delivery status.
--   • hq_send_lead_messages / hq_send_test / hq_message_delivery: super admin RPCs.
-- Leads with status 'new' move to 'contacted' when messaged. Idempotent.
-- ════════════════════════════════════════════════════════════════════════════
create table if not exists public.platform_settings (
  id text primary key,
  value jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.lead_messages (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid references public.leads(id) on delete cascade,
  "to" text not null default '',
  body text not null default '',
  status text not null default 'queued' check (status in ('queued', 'sent', 'delivered', 'failed')),
  provider_id text,
  error text,
  sent_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists lead_messages_lead on public.lead_messages (lead_id, created_at desc);

alter table public.platform_settings enable row level security;
alter table public.lead_messages enable row level security;
drop policy if exists "platform_settings_admin" on public.platform_settings;
create policy "platform_settings_admin" on public.platform_settings for all using (app.is_superadmin()) with check (app.is_superadmin());
drop policy if exists "lead_messages_read" on public.lead_messages;
create policy "lead_messages_read" on public.lead_messages for select using (app.is_superadmin());

drop trigger if exists touch_platform_settings on public.platform_settings;
create trigger touch_platform_settings before update on public.platform_settings for each row execute function app.touch();
drop trigger if exists touch_lead_messages on public.lead_messages;
create trigger touch_lead_messages before update on public.lead_messages for each row execute function app.touch();

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'lead_messages') then
    alter publication supabase_realtime add table public.lead_messages;
  end if;
end $$;

-- Send one message through the HQ sender. Same templating as app.dispatch (0004).
create or replace function app.hq_dispatch(p_lead uuid, p_to text, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare cfg jsonb; v_id uuid; v_req bigint; v_digits text; v_to text; v_url text; v_body text; v_headers jsonb; v_vars jsonb;
        v_status text := 'queued'; v_err text; l leads;
begin
  select * into l from leads where id = p_lead;
  insert into lead_messages (lead_id, "to", body, status, sent_by) values (p_lead, coalesce(p_to, ''), p_body, 'queued', app.uid()) returning id into v_id;
  select value into cfg from platform_settings where id = 'messaging';
  if cfg is null or not coalesce((cfg ->> 'enabled')::boolean, false) or coalesce(cfg ->> 'url', '') = '' or coalesce(p_to, '') = ''
     or to_regnamespace('net') is null then return v_id; end if;
  v_digits := regexp_replace(p_to, '\D', '', 'g');
  v_to := case when length(v_digits) = 10 then coalesce(nullif(cfg ->> 'country_code', ''), '91') || v_digits else v_digits end;
  v_vars := jsonb_build_object('to', v_to, 'to_local', right(v_digits, 10), 'message', p_body, 'link', '',
                               'name', coalesce(split_part(regexp_replace(coalesce(l.name, ''), '^\s*(dr|mr|mrs|ms|prof)\.?\s+', '', 'i'), ' ', 1), ''), 'clinic', coalesce(l.clinic_name, ''), 'channel', 'whatsapp');
  begin
    v_headers := coalesce(nullif(cfg ->> 'headers', '')::jsonb, '{}'::jsonb) || jsonb_build_object('Content-Type', 'application/json');
    v_url := app.fill(cfg ->> 'url', (select jsonb_object_agg(key, app.urlencode(value)) from jsonb_each_text(v_vars)));
    if upper(coalesce(cfg ->> 'method', 'POST')) = 'GET' then
      execute 'select net.http_get(url := $1, headers := $2)' into v_req using v_url, v_headers;
    else
      v_body := app.fill(coalesce(nullif(cfg ->> 'body', ''), '{"to":"{{to}}","message":"{{message}}"}'),
                         (select jsonb_object_agg(key, app.json_inner(value)) from jsonb_each_text(v_vars)));
      execute 'select net.http_post(url := $1, body := $2, headers := $3)' into v_req using v_url, v_body::jsonb, v_headers;
    end if;
    v_status := 'sent';
  exception when others then v_status := 'failed'; v_err := sqlerrm;
  end;
  update lead_messages set status = v_status, provider_id = v_req::text, error = v_err where id = v_id;
  return v_id;
end $$;

-- Super admin: message one or more leads. {{name}} {{clinic}} {{city}} are filled per lead.
create or replace function public.hq_send_lead_messages(p_lead_ids uuid[], p_body text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare l leads; v_id uuid; v_text text; n_sent int := 0; n_queued int := 0; n_failed int := 0; n_skipped int := 0; st text;
begin
  if not app.is_superadmin() then raise exception 'not allowed'; end if;
  if coalesce(trim(p_body), '') = '' then raise exception 'Write a message first'; end if;
  if coalesce(array_length(p_lead_ids, 1), 0) > 100 then raise exception 'Send to at most 100 leads at a time'; end if;
  for l in select * from leads where id = any (p_lead_ids) loop
    if coalesce(l.phone, '') = '' then n_skipped := n_skipped + 1; continue; end if;
    v_text := replace(replace(replace(p_body, '{{name}}', coalesce(nullif(split_part(regexp_replace(coalesce(l.name, ''), '^\s*(dr|mr|mrs|ms|prof)\.?\s+', '', 'i'), ' ', 1), ''), 'there')),
                      '{{clinic}}', coalesce(nullif(l.clinic_name, ''), 'your clinic')), '{{city}}', coalesce(l.city, ''));
    v_id := app.hq_dispatch(l.id, l.phone, v_text);
    select status into st from lead_messages where id = v_id;
    if st = 'sent' then n_sent := n_sent + 1; elsif st = 'queued' then n_queued := n_queued + 1; else n_failed := n_failed + 1; end if;
    if st <> 'failed' and l.status = 'new' then update leads set status = 'contacted' where id = l.id; end if;
  end loop;
  return jsonb_build_object('sent', n_sent, 'queued', n_queued, 'failed', n_failed, 'skipped', n_skipped);
end $$;

create or replace function public.hq_send_test(p_to text, p_body text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not app.is_superadmin() then raise exception 'not allowed'; end if;
  v_id := app.hq_dispatch(null, p_to, coalesce(nullif(p_body, ''), '✅ Test from DentoSys HQ: lead messaging is connected.'));
  return (select to_jsonb(m) from lead_messages m where m.id = v_id);
end $$;

create or replace function public.hq_message_delivery(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m lead_messages; r record;
begin
  if not app.is_superadmin() then raise exception 'not allowed'; end if;
  select * into m from lead_messages where id = p_id;
  if m.id is null then raise exception 'not found'; end if;
  if m.provider_id is not null and to_regclass('net._http_response') is not null then
    execute 'select status_code, left(content::text, 400) as content, error_msg from net._http_response where id = $1' into r using m.provider_id::bigint;
    if r is not null and r.status_code is not null then
      update lead_messages set status = case when r.status_code between 200 and 299 then 'delivered' else 'failed' end,
        error = case when r.status_code between 200 and 299 then null else 'HTTP ' || r.status_code || ': ' || coalesce(r.content, r.error_msg, '') end
      where id = m.id;
      return jsonb_build_object('status', case when r.status_code between 200 and 299 then 'delivered' else 'failed' end, 'http', r.status_code, 'response', r.content);
    elsif r is not null and r.error_msg is not null then
      update lead_messages set status = 'failed', error = r.error_msg where id = m.id;
      return jsonb_build_object('status', 'failed', 'error', r.error_msg);
    end if;
  end if;
  return jsonb_build_object('status', m.status, 'error', m.error);
end $$;

revoke all on function app.hq_dispatch(uuid, text, text) from public, anon, authenticated;
grant execute on function public.hq_send_lead_messages(uuid[], text) to authenticated;
grant execute on function public.hq_send_test(text, text) to authenticated;
grant execute on function public.hq_message_delivery(uuid) to authenticated;

-- ═══ 0011_clinic_ops.sql ═══
-- ════════════════════════════════════════════════════════════════════════════
-- DentoSys v2 — 0011: clinic operations batch.
--   1. Fixes: message_delivery for super admin (View & edit); patients.balance kept in sync with invoices
--   2. Invoices: percent discount + coupon reference
--   3. Self-declaration: medical questions + consent (default bilingual form in every clinic, at least one kept),
--      answers saved with timestamp at check-in / after online booking (public link by confirm token)
--   4. Follow-ups: scheduled WhatsApp follow-ups per patient, sent by pg_cron (app.run_follow_ups)
--   5. Coupons: codes (% / ₹ / free service), excluded services, patient targeting, booking + invoice redemption
--   6. Vendors: expenses linked to suppliers, vendor payments covering several bills
--   7. Staff: monthly salary (paid as an expense) and daily attendance
-- Idempotent.
-- ════════════════════════════════════════════════════════════════════════════

-- ── 1. Fixes ────────────────────────────────────────────────────────────────
create or replace function public.message_delivery(id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare m message_logs; r record;
begin
  select * into m from message_logs where message_logs.id = message_delivery.id;
  if m.id is null or not (app.is_member(m.org_id) or app.is_superadmin()) then raise exception 'not found'; end if;
  if m.provider_id is not null and to_regclass('net._http_response') is not null then
    execute 'select status_code, left(content::text, 400) as content, error_msg from net._http_response where id = $1' into r using m.provider_id::bigint;
    if r is not null and r.status_code is not null then
      update message_logs set status = case when r.status_code between 200 and 299 then 'delivered' else 'failed' end,
        error = case when r.status_code between 200 and 299 then null else 'HTTP ' || r.status_code || ': ' || coalesce(r.content, r.error_msg, '') end
      where message_logs.id = m.id;
      return jsonb_build_object('status', case when r.status_code between 200 and 299 then 'delivered' else 'failed' end, 'http', r.status_code, 'response', r.content);
    elsif r is not null and r.error_msg is not null then
      update message_logs set status = 'failed', error = r.error_msg where message_logs.id = m.id;
      return jsonb_build_object('status', 'failed', 'error', r.error_msg);
    end if;
  end if;
  return jsonb_build_object('status', m.status, 'error', m.error);
end $$;

-- patients.balance = what the patient owes on issued / part-paid invoices
create or replace function app.sync_patient_balance() returns trigger language plpgsql security definer set search_path = public as $$
declare v_ids uuid[];
begin
  v_ids := array_remove(array[case when tg_op <> 'INSERT' then old.patient_id end, case when tg_op <> 'DELETE' then new.patient_id end], null);
  update patients p set balance = coalesce((select sum(i.balance) from invoices i where i.patient_id = p.id and i.status in ('issued', 'partial')), 0)
    where p.id = any (v_ids);
  return null;
end $$;
drop trigger if exists sync_patient_balance on public.invoices;
create trigger sync_patient_balance after insert or update of balance, status, patient_id or delete on public.invoices
  for each row execute function app.sync_patient_balance();
update patients p set balance = coalesce((select sum(i.balance) from invoices i where i.patient_id = p.id and i.status in ('issued', 'partial')), 0)
  where p.balance is distinct from coalesce((select sum(i.balance) from invoices i where i.patient_id = p.id and i.status in ('issued', 'partial')), 0);

-- ── 2. Invoices ─────────────────────────────────────────────────────────────
alter table public.invoices add column if not exists discount_pct numeric(5,2);
alter table public.invoices add column if not exists coupon_code text;

-- ── 3. Self-declaration (medical questions + consent) ───────────────────────
alter table public.consent_templates add column if not exists kind text not null default 'consent';
alter table public.consent_templates add column if not exists questions jsonb not null default '[]'::jsonb;
alter table public.consent_templates add column if not exists is_default boolean not null default false;
alter table public.signed_consents add column if not exists answers jsonb not null default '{}'::jsonb;
alter table public.signed_consents add column if not exists source text not null default 'manual';
alter table public.signed_consents add column if not exists appointment_id uuid references public.appointments(id) on delete set null;
alter table public.signed_consents add column if not exists agreed boolean not null default true;
alter table public.signed_consents add column if not exists filled_by text;
alter table public.signed_consents alter column signature drop not null;
create index if not exists signed_consents_patient on public.signed_consents (patient_id, signed_at desc);

create or replace function app.default_declaration() returns jsonb language sql immutable as $$
  select jsonb_build_object(
    'name', 'Self declaration / स्व-घोषणा',
    'body', 'I, the undersigned, hereby give consent to undergo any type of operation, procedure, treatment or investigation, under any kind of anaesthesia or medication, for myself / my ward at my own risk and responsibility. The prognosis, risks involved and possible complications have been explained to me in my mother tongue and I have understood everything completely.' || chr(10) || chr(10) ||
            'मैं, अधोहस्ताक्षरी, अपने / अपने आश्रित के लिए किसी भी प्रकार के ऑपरेशन, प्रक्रिया, उपचार या जाँच, किसी भी प्रकार के एनेस्थीसिया या दवा के साथ, अपने जोखिम और ज़िम्मेदारी पर करवाने की सहमति देता / देती हूँ। उपचार के परिणाम, जोखिम और संभावित जटिलताएँ मुझे मेरी मातृभाषा में समझा दी गई हैं और मैंने सब कुछ पूरी तरह समझ लिया है।',
    'questions', '[
      {"id":"medication","en":"Are you taking any medication?","hi":"क्या आपकी कोई दवा चल रही है?","type":"yesno_detail"},
      {"id":"long_illness","en":"Have you had any long-term illness?","hi":"क्या आपको लम्बे समय तक कोई बीमारी रही है?","type":"yesno_detail"},
      {"id":"allergy","en":"Are you allergic to any medicine?","hi":"क्या आपको किसी दवा से एलर्जी है?","type":"yesno_detail"},
      {"id":"dental_problem","en":"Have you ever had any problems with dental treatment in the past?","hi":"पहले कभी दाँत का इलाज करवाते समय कोई परेशानी हुई?","type":"yesno_detail"},
      {"id":"bp_heart","en":"Have you ever had high blood pressure or any heart problem?","hi":"कभी हाई ब्लड प्रेशर या कोई दिल की परेशानी हुई?","type":"yesno_detail"},
      {"id":"diabetes","en":"Have you ever had any sugar / diabetes issues?","hi":"कभी शुगर / डायबिटीज़ की कोई समस्या रही है?","type":"yesno_detail"},
      {"id":"last_check","en":"How long ago did you get your blood pressure and sugar checked?","hi":"कितना वक़्त पहले ख़ून, बीपी व ब्लड शुगर की जाँच करवाई है?","type":"text"},
      {"id":"notes","en":"Any notes to keep in mind during your treatment","hi":"आपका इलाज करते समय कोई ध्यान रखने योग्य टिप्पणी","type":"text"}
    ]'::jsonb)
$$;

create or replace function app.seed_default_declaration(p_org uuid) returns void language plpgsql security definer set search_path = public as $$
declare d jsonb := app.default_declaration();
begin
  if not exists (select 1 from consent_templates where org_id = p_org and kind = 'declaration') then
    insert into consent_templates (org_id, name, body, is_active, kind, questions, is_default)
      values (p_org, d ->> 'name', d ->> 'body', true, 'declaration', d -> 'questions', true);
  end if;
end $$;
create or replace function app.seed_default_declaration_trg() returns trigger language plpgsql security definer set search_path = public as $$
begin perform app.seed_default_declaration(new.id); return null; end $$;
drop trigger if exists seed_default_declaration on public.organizations;
create trigger seed_default_declaration after insert on public.organizations for each row execute function app.seed_default_declaration_trg();
do $$ declare o record; begin for o in select id from organizations loop perform app.seed_default_declaration(o.id); end loop; end $$;

-- a clinic can edit its declaration but must always keep one active
create or replace function app.keep_one_declaration() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (tg_op = 'DELETE' and old.kind = 'declaration' and old.is_active)
     or (tg_op = 'UPDATE' and old.kind = 'declaration' and old.is_active and (not new.is_active or new.kind <> 'declaration')) then
    if not exists (select 1 from consent_templates c where c.org_id = old.org_id and c.kind = 'declaration' and c.is_active and c.id <> old.id) then
      raise exception 'Keep at least one active self-declaration form. Edit this one instead of removing it.';
    end if;
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists keep_one_declaration on public.consent_templates;
create trigger keep_one_declaration before update or delete on public.consent_templates for each row execute function app.keep_one_declaration();

create or replace function app.latest_declaration(p_patient uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('form', s.name, 'filled_at', s.signed_at, 'source', s.source, 'agreed', s.agreed,
           'answers', (select jsonb_agg(jsonb_build_object('question', q ->> 'en', 'answer', s.answers ->> (q ->> 'id')))
                       from consent_templates t, jsonb_array_elements(t.questions) q
                       where t.id = s.template_id and coalesce(s.answers ->> (q ->> 'id'), '') <> ''))
  from signed_consents s where s.patient_id = p_patient and s.answers <> '{}'::jsonb order by s.signed_at desc limit 1
$$;

-- public (online booking): fill the declaration with the appointment's confirm link token
create or replace function public.public_declaration(token text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare a appointments; t consent_templates; last jsonb;
begin
  select * into a from appointments where confirm_token = public_declaration.token;
  if a.id is null then return null; end if;
  select * into t from consent_templates where org_id = a.org_id and kind = 'declaration' and is_active order by is_default desc, created_at limit 1;
  if t.id is null then return null; end if;
  select s.answers into last from signed_consents s where s.patient_id = a.patient_id and s.answers <> '{}'::jsonb order by s.signed_at desc limit 1;
  return jsonb_build_object('clinic', (select name from organizations where id = a.org_id),
    'patient', (select first_name from patients where id = a.patient_id),
    'template', jsonb_build_object('id', t.id, 'name', t.name, 'body', t.body, 'questions', t.questions),
    'answers', coalesce(last, '{}'::jsonb),
    'filled', exists (select 1 from signed_consents s where s.appointment_id = a.id));
end $$;

create or replace function public.public_submit_declaration(token text, answers jsonb, agreed boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a appointments; t consent_templates; v uuid;
begin
  select * into a from appointments where confirm_token = public_submit_declaration.token;
  if a.id is null then raise exception 'This link is not valid'; end if;
  if not agreed then raise exception 'Please tick the consent box'; end if;
  select * into t from consent_templates where org_id = a.org_id and kind = 'declaration' and is_active order by is_default desc, created_at limit 1;
  insert into signed_consents (org_id, patient_id, template_id, name, body, answers, source, appointment_id, agreed, filled_by)
    values (a.org_id, a.patient_id, t.id, t.name, t.body, coalesce(answers, '{}'::jsonb), 'booking', a.id, true, 'Patient (online)')
    returning id into v;
  return jsonb_build_object('id', v);
end $$;
grant execute on function public.public_declaration(text) to anon, authenticated;
grant execute on function public.public_submit_declaration(text, jsonb, boolean) to anon, authenticated;

-- ── 4. Follow-ups ───────────────────────────────────────────────────────────
create table if not exists public.follow_ups (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  clinic_id uuid references public.clinics(id),
  patient_id uuid not null references public.patients(id) on delete cascade,
  prescription_id uuid references public.prescriptions(id) on delete set null,
  due_on date not null,
  send_at timestamptz not null,
  message text not null,
  include_dues boolean not null default true,
  status text not null default 'scheduled' check (status in ('scheduled', 'sent', 'failed', 'cancelled')),
  sent_at timestamptz, message_log_id uuid, error text,
  created_by uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists follow_ups_due on public.follow_ups (status, send_at);
create index if not exists follow_ups_patient on public.follow_ups (patient_id, due_on desc);

create or replace function app.send_follow_up(p_id uuid) returns text language plpgsql security definer set search_path = public as $$
declare f follow_ups; p patients; o organizations; v_url text; v_body text; v_log uuid; v_status text;
begin
  select * into f from follow_ups where id = p_id for update;
  if f.id is null or f.status <> 'scheduled' then return f.status; end if;
  select * into p from patients where id = f.patient_id;
  select * into o from organizations where id = f.org_id;
  v_url := coalesce(nullif(o.settings ->> 'app_url', ''), 'https://dentosys.in');
  v_body := app.fill(f.message, jsonb_build_object('name', coalesce(p.first_name, ''), 'clinic', o.name, 'date', to_char(f.due_on, 'DD Mon'),
                     'link', v_url || '/book/' || o.slug || '?p=' || p.id || '&d=' || f.due_on));
  if f.include_dues and coalesce(p.balance, 0) > 0 then
    v_body := v_body || chr(10) || chr(10) || 'Pending amount: ₹' || to_char(p.balance, 'FM99,99,99,990') || '. You can pay at the clinic or by UPI.';
  end if;
  v_log := app.dispatch(f.org_id, f.patient_id, 'whatsapp', p.phone, v_body,
           case when f.prescription_id is not null then 'followup:' || f.prescription_id else 'fu:' || f.id end, 'follow_up', '');  -- same ref as the Rx automation, so a patient never gets both
  if v_log is null then update follow_ups set status = 'sent', sent_at = coalesce(sent_at, now()) where id = f.id; return 'sent'; end if;  -- already sent once
  select status into v_status from message_logs where id = v_log;
  update follow_ups set status = case when v_status in ('sent', 'delivered') then 'sent' else 'failed' end, sent_at = now(), message_log_id = v_log,
                        error = case when v_status = 'queued' then 'WhatsApp sending is not set up (Settings → Messaging API)' else (select error from message_logs where id = v_log) end
    where id = f.id;
  return case when v_status in ('sent', 'delivered') then 'sent' else 'failed' end;
end $$;

create or replace function app.run_follow_ups() returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select id from follow_ups where status = 'scheduled' and send_at <= now() order by send_at limit 200 loop
    perform app.send_follow_up(r.id); n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.send_follow_up_now(follow_up_id uuid) returns text language plpgsql security definer set search_path = public as $$
declare f follow_ups;
begin
  select * into f from follow_ups where id = follow_up_id;
  if f.id is null or not app.has_perm(f.org_id, 'comms.send') then raise exception 'not allowed'; end if;
  return app.send_follow_up(f.id);
end $$;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'dentosys-follow-ups';
    perform cron.schedule('dentosys-follow-ups', '*/5 * * * *', 'select app.run_follow_ups()');
  end if;
end $$;

-- ── 5. Coupons ──────────────────────────────────────────────────────────────
create table if not exists public.coupons (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  code text not null,
  title text not null,
  description text,
  kind text not null default 'percent' check (kind in ('percent', 'amount', 'free_service')),
  value numeric(12,2) not null default 0,
  treatment_id uuid references public.treatments(id) on delete set null,      -- free_service: which service is free
  excluded_treatment_ids uuid[] not null default '{}',
  min_bill numeric(12,2) not null default 0,
  valid_from date, valid_to date,
  max_uses int, uses int not null default 0, per_patient int not null default 1,
  patient_ids uuid[],                     -- null = anyone; else only these patients
  allow_booking boolean not null default true,   -- patients can enter it while booking online
  attach_to_messages boolean not null default false, -- add to invoice / prescription WhatsApp for eligible patients
  is_active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (org_id, code)
);
create table if not exists public.coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  coupon_id uuid not null references public.coupons(id) on delete cascade,
  patient_id uuid references public.patients(id) on delete set null,
  invoice_id uuid references public.invoices(id) on delete set null,
  amount numeric(12,2) not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.appointments add column if not exists coupon_code text;
alter table public.invoices add column if not exists coupon_id uuid references public.coupons(id) on delete set null;

create or replace function app.coupon_used() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update coupons set uses = (select count(*) from coupon_redemptions r where r.coupon_id = coalesce(new.coupon_id, old.coupon_id))
    where id = coalesce(new.coupon_id, old.coupon_id);
  return null;
end $$;
drop trigger if exists coupon_used on public.coupon_redemptions;
create trigger coupon_used after insert or delete on public.coupon_redemptions for each row execute function app.coupon_used();

-- is this coupon usable by this patient today? returns the coupon or an error reason
create or replace function app.check_coupon(p_org uuid, p_code text, p_patient uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c coupons; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select * into c from coupons where org_id = p_org and upper(code) = upper(trim(p_code));
  if c.id is null or not c.is_active then return jsonb_build_object('ok', false, 'reason', 'This coupon code is not valid'); end if;
  if c.valid_from is not null and v_today < c.valid_from then return jsonb_build_object('ok', false, 'reason', 'This coupon starts on ' || to_char(c.valid_from, 'DD Mon')); end if;
  if c.valid_to is not null and v_today > c.valid_to then return jsonb_build_object('ok', false, 'reason', 'This coupon expired on ' || to_char(c.valid_to, 'DD Mon')); end if;
  if c.max_uses is not null and c.uses >= c.max_uses then return jsonb_build_object('ok', false, 'reason', 'This coupon has been fully used'); end if;
  if c.patient_ids is not null and (p_patient is null or not (p_patient = any (c.patient_ids))) then return jsonb_build_object('ok', false, 'reason', 'This coupon is not for this patient'); end if;
  if p_patient is not null and c.per_patient > 0 and (select count(*) from coupon_redemptions r where r.coupon_id = c.id and r.patient_id = p_patient) >= c.per_patient then
    return jsonb_build_object('ok', false, 'reason', 'Already used by this patient'); end if;
  return jsonb_build_object('ok', true, 'coupon', to_jsonb(c) - 'patient_ids');
end $$;

create or replace function public.check_coupon(org_id uuid, code text, patient_id uuid default null) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not app.is_member(check_coupon.org_id) and not app.is_superadmin() then raise exception 'not allowed'; end if;
  return app.check_coupon(check_coupon.org_id, check_coupon.code, check_coupon.patient_id);
end $$;

create or replace function public.public_check_coupon(org_id uuid, code text, phone text default null) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_pat uuid; r jsonb; v_digits text := right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 10);
begin
  if length(v_digits) = 10 then select p.id into v_pat from patients p where p.org_id = public_check_coupon.org_id and right(regexp_replace(p.phone, '\D', '', 'g'), 10) = v_digits limit 1; end if;
  r := app.check_coupon(public_check_coupon.org_id, public_check_coupon.code, v_pat);
  if not (r ->> 'ok')::boolean then return r; end if;
  if not ((r -> 'coupon' ->> 'allow_booking')::boolean) then return jsonb_build_object('ok', false, 'reason', 'Show this code at the clinic'); end if;
  return jsonb_build_object('ok', true, 'title', r -> 'coupon' ->> 'title', 'description', r -> 'coupon' ->> 'description');
end $$;
grant execute on function public.public_check_coupon(uuid, text, text) to anon, authenticated;

-- send a coupon to patients on WhatsApp
create or replace function public.send_coupon(coupon_id uuid, patient_ids uuid[], message text) returns jsonb language plpgsql security definer set search_path = public as $$
declare c coupons; p patients; o organizations; n int := 0; v_url text;
begin
  select * into c from coupons where id = send_coupon.coupon_id;
  if c.id is null or not app.has_perm(c.org_id, 'comms.send') then raise exception 'not allowed'; end if;
  if coalesce(array_length(patient_ids, 1), 0) > 500 then raise exception 'Send to at most 500 patients at a time'; end if;
  select * into o from organizations where id = c.org_id;
  v_url := coalesce(nullif(o.settings ->> 'app_url', ''), 'https://dentosys.in');
  for p in select * from patients where org_id = c.org_id and id = any (patient_ids) and coalesce(phone, '') <> '' loop
    perform app.dispatch(c.org_id, p.id, 'whatsapp', p.phone,
      app.fill(message, jsonb_build_object('name', coalesce(p.first_name, ''), 'clinic', o.name, 'code', c.code, 'offer', c.title,
               'valid', coalesce(to_char(c.valid_to, 'DD Mon'), ''), 'link', v_url || '/book/' || o.slug || '?coupon=' || c.code)),
      'coupon:' || c.id || ':' || p.id, 'coupon', v_url || '/book/' || o.slug);
    n := n + 1;
  end loop;
  return jsonb_build_object('sent', n);
end $$;

-- online booking: also accepts a coupon code (kept on the appointment, applied when the bill is made) and returns the confirm token
drop function if exists public.public_book(uuid, uuid, uuid, timestamptz, int, text, text, text, text, uuid);
create or replace function public.public_book(org_id uuid, clinic_id uuid, type_id uuid, starts_at timestamptz, duration int, name text, phone text,
  email text default null, notes text default null, doctor_id uuid default null, coupon_code text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare v_pat uuid; v_doc uuid := public_book.doctor_id; v_code text; v_appt uuid; v_token text; v_coupon text; r jsonb;
        v_digits text := right(regexp_replace(public_book.phone, '\D', '', 'g'), 10);
begin
  if length(v_digits) < 10 then raise exception 'invalid phone'; end if;
  if not exists (select 1 from clinics c where c.id = public_book.clinic_id and c.org_id = public_book.org_id) then raise exception 'invalid clinic'; end if;
  select p.id into v_pat from patients p where p.org_id = public_book.org_id and right(regexp_replace(p.phone, '\D', '', 'g'), 10) = v_digits limit 1;
  if v_pat is null then
    insert into org_counters as oc (org_id, kind, value) values (public_book.org_id, 'patient', 1001)
      on conflict (org_id, kind) do update set value = oc.value + 1 returning oc.value::text into v_code;
    v_code := (select coalesce(o.settings ->> 'patient_prefix', 'P-') from organizations o where o.id = public_book.org_id) || v_code;
    insert into patients (org_id, clinic_id, code, first_name, last_name, phone, email, source)
      values (public_book.org_id, public_book.clinic_id, v_code, split_part(trim(public_book.name), ' ', 1), nullif(substr(trim(public_book.name), length(split_part(trim(public_book.name), ' ', 1)) + 2), ''), public_book.phone, public_book.email, 'Website')
      returning id into v_pat;
  end if;
  if coalesce(trim(public_book.coupon_code), '') <> '' then
    r := app.check_coupon(public_book.org_id, public_book.coupon_code, v_pat);
    if (r ->> 'ok')::boolean and (r -> 'coupon' ->> 'allow_booking')::boolean then v_coupon := r -> 'coupon' ->> 'code'; end if;
  end if;
  if v_doc is null then select m.id into v_doc from memberships m where m.org_id = public_book.org_id and m.is_clinician and m.is_active order by random() limit 1; end if;
  insert into appointments (org_id, clinic_id, patient_id, doctor_id, type_id, starts_at, ends_at, status, source, notes, coupon_code)
    values (public_book.org_id, public_book.clinic_id, v_pat, v_doc, public_book.type_id, public_book.starts_at, public_book.starts_at + make_interval(mins => public_book.duration), 'requested', 'online', public_book.notes, v_coupon)
    returning id, confirm_token into v_appt, v_token;
  return jsonb_build_object('appointment', v_appt, 'patient', v_pat, 'token', v_token, 'coupon', v_coupon);
end $$;
grant execute on function public.public_book(uuid, uuid, uuid, timestamptz, int, text, text, text, text, uuid, text) to anon, authenticated;

-- ── 6. Vendors ──────────────────────────────────────────────────────────────
alter table public.expenses add column if not exists supplier_id uuid references public.suppliers(id) on delete set null;
alter table public.expenses add column if not exists bill_no text;
alter table public.expenses add column if not exists due_on date;
alter table public.expenses add column if not exists member_id uuid references public.memberships(id) on delete set null;
alter table public.expenses add column if not exists period text;      -- salary month, e.g. 2026-11
alter table public.suppliers add column if not exists category text;
create table if not exists public.vendor_payments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  clinic_id uuid references public.clinics(id),
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  paid_on date not null default current_date,
  method text not null default 'upi', reference text, note text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.expenses add column if not exists vendor_payment_id uuid references public.vendor_payments(id) on delete set null;

-- ── 7. Staff: salary and attendance ─────────────────────────────────────────
alter table public.memberships add column if not exists salary numeric(12,2);
create table if not exists public.attendance (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  member_id uuid not null references public.memberships(id) on delete cascade,
  day date not null,
  status text not null default 'present' check (status in ('present', 'absent', 'half_day', 'leave', 'holiday')),
  in_time time, out_time time, note text,
  marked_by uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (member_id, day)
);
create index if not exists attendance_org_day on public.attendance (org_id, day);

-- ── Security for the new tables ─────────────────────────────────────────────
do $$
declare r record;
  map jsonb := '{"follow_ups":"comms.send","coupons":"billing.manage","coupon_redemptions":"billing.manage","vendor_payments":"expenses.manage","attendance":"attendance.manage"}';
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
-- staff with "Staff & roles" can also mark attendance; a member may record a redemption while billing
drop policy if exists "attendance_staff_write" on public.attendance;
create policy "attendance_staff_write" on public.attendance for all using (app.has_perm(org_id, 'staff.manage')) with check (app.has_perm(org_id, 'staff.manage'));
-- whoever records expenses can add a vendor from the expense form
drop policy if exists "suppliers_expense_insert" on public.suppliers;
create policy "suppliers_expense_insert" on public.suppliers for insert with check (app.has_perm(org_id, 'expenses.manage'));
drop policy if exists "suppliers_expense_update" on public.suppliers;
create policy "suppliers_expense_update" on public.suppliers for update using (app.has_perm(org_id, 'expenses.manage')) with check (app.has_perm(org_id, 'expenses.manage'));

grant execute on function public.send_follow_up_now(uuid) to authenticated;
grant execute on function public.check_coupon(uuid, text, uuid) to authenticated;
grant execute on function public.send_coupon(uuid, uuid[], text) to authenticated;

-- AI brief also sees the latest self-declaration answers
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
        'total_billed', (select coalesce(sum(total), 0) from invoices where patient_id = p.id and status <> 'void'),
        'outstanding', (select coalesce(sum(balance), 0) from invoices where patient_id = p.id and status <> 'void'),
        'paid', (select coalesce(sum(case when kind = 'refund' then -amount else amount end), 0) from payments where patient_id = p.id),
        'recent_invoices', (select jsonb_agg(x) from (
            select i.number, i.issued_on, i.status, i.total, i.balance,
              (select string_agg(ii.description, ', ') from invoice_items ii where ii.invoice_id = i.id) as items
            from invoices i where i.patient_id = p.id and i.status <> 'void' order by i.issued_on desc limit n) x)) end
  ));
end $$;

-- ── Fix: saving your own profile failed with "infinite recursion detected in policy for relation profiles".
-- The update check read profiles inside a profiles policy; app.is_superadmin() reads it without RLS.
drop policy if exists "profile_self_update" on public.profiles;
create policy "profile_self_update" on public.profiles for update using (id = app.uid())
  with check (id = app.uid() and is_superadmin = app.is_superadmin());

-- ═══ 0012_health.sql ═══
-- ════════════════════════════════════════════════════════════════════════════
-- 0012 · Health check + system status
--   • public.health(): for uptime monitors (UptimeRobot, Better Stack…). Anyone may call it; it reveals no data.
--     Returns {"status":"ok",…} with HTTP 200, or raises → HTTP 4xx/5xx so the monitor alerts you.
--     URL: https://dentosys.in/api/health  (Netlify proxies it to /rest/v1/rpc/health)
--   • public.hq_system_status(): super admin only, the detail behind HQ → System status.
-- Re-runnable.
-- ════════════════════════════════════════════════════════════════════════════

create or replace function app.health_problems() returns text[] language plpgsql stable security definer set search_path = public as $$
declare probs text[] := '{}'; j record; last record;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_net') then probs := array_append(probs, 'pg_net extension missing (messages cannot be sent)'); end if;
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    probs := array_append(probs, 'pg_cron extension missing (reminders and follow-ups will not run)');
  else
    for j in execute $q$select jobid, jobname, active from cron.job where jobname in ('dentosys-automations', 'dentosys-follow-ups')$q$ loop
      if not j.active then probs := array_append(probs, (j.jobname || ' is paused')); continue; end if;
      execute 'select status, start_time from cron.job_run_details where jobid = $1 order by start_time desc limit 1' into last using j.jobid;
      if last.start_time is null then continue; end if;  -- never ran yet (just scheduled)
      if last.start_time < now() - interval '20 minutes' then probs := array_append(probs, (j.jobname || ' has not run for ' || date_trunc('minute', now() - last.start_time)::text)); end if;
      if last.status = 'failed' then probs := array_append(probs, (j.jobname || ' failed on its last run')); end if;
    end loop;
    if (select count(*) from cron.job where jobname in ('dentosys-automations', 'dentosys-follow-ups')) < 2 then probs := array_append(probs, 'a scheduled job is missing (automations / follow-ups)'); end if;
  end if;
  return probs;
end $$;

create or replace function public.health() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare probs text[] := app.health_problems();
begin
  if cardinality(probs) > 0 then
    raise exception 'DentoSys unhealthy: %', array_to_string(probs, '; ') using errcode = 'P0001';
  end if;
  return jsonb_build_object('status', 'ok', 'service', 'dentosys', 'database', 'up', 'jobs', 'running', 'time', now());
end $$;
grant execute on function public.health() to anon, authenticated;

-- Public status page (dentosys.in/status, no login): one up/down line per component. No names, counts or data.
create or replace function public.public_status() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare probs text[] := app.health_problems(); jobs_ok boolean; net_ok boolean;
begin
  net_ok := not exists (select 1 from unnest(probs) x where x like 'pg_net%');
  jobs_ok := not exists (select 1 from unnest(probs) x where x not like 'pg_net%');
  return jsonb_build_object('status', case when cardinality(probs) = 0 then 'ok' else 'degraded' end, 'time', now(),
    'components', jsonb_build_array(
      jsonb_build_object('key', 'database', 'name', 'Database & sign-in', 'ok', true),
      jsonb_build_object('key', 'jobs', 'name', 'Reminders & follow-ups', 'ok', jobs_ok),
      jsonb_build_object('key', 'messaging', 'name', 'WhatsApp sending engine', 'ok', net_ok)));
end $$;
grant execute on function public.public_status() to anon, authenticated;

create or replace function public.hq_system_status() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb := '{}'; jobs jsonb := '[]'; net jsonb := null; ai_key boolean := false; r record;
begin
  if not app.is_superadmin() then raise exception 'not allowed'; end if;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    for r in execute $q$
      select j.jobname, j.schedule, j.active,
             (select d.start_time from cron.job_run_details d where d.jobid = j.jobid order by d.start_time desc limit 1) as last_run,
             (select d.status from cron.job_run_details d where d.jobid = j.jobid order by d.start_time desc limit 1) as last_status,
             (select left(d.return_message, 300) from cron.job_run_details d where d.jobid = j.jobid order by d.start_time desc limit 1) as last_message,
             (select count(*) from cron.job_run_details d where d.jobid = j.jobid and d.status = 'failed' and d.start_time > now() - interval '24 hours') as failed_24h,
             (select count(*) from cron.job_run_details d where d.jobid = j.jobid and d.start_time > now() - interval '24 hours') as runs_24h
      from cron.job j where j.jobname like 'dentosys-%' order by j.jobname$q$ loop
      jobs := jobs || jsonb_build_object('name', r.jobname, 'schedule', r.schedule, 'active', r.active, 'last_run', r.last_run, 'last_status', r.last_status,
                                         'last_message', r.last_message, 'failed_24h', r.failed_24h, 'runs_24h', r.runs_24h);
    end loop;
  end if;
  if to_regclass('net._http_response') is not null then
    execute $q$select jsonb_build_object('total', count(*), 'ok', count(*) filter (where status_code between 200 and 299),
                 'failed', count(*) filter (where error_msg is not null or status_code >= 400)) from net._http_response$q$ into net;
  end if;
  if to_regclass('vault.secrets') is not null then
    execute $q$select exists (select 1 from vault.secrets where name = 'ai_api_key')$q$ into ai_key;
  end if;
  return jsonb_build_object(
    'time', now(),
    'problems', to_jsonb(app.health_problems()),
    'database', jsonb_build_object('version', split_part(version(), ' ', 2), 'size', pg_size_pretty(pg_database_size(current_database())),
                                   'connections', (select count(*) from pg_stat_activity where datname = current_database())),
    'extensions', (select jsonb_object_agg(e, exists (select 1 from pg_extension where extname = e)) from unnest(array['pg_cron', 'pg_net', 'supabase_vault', 'pgcrypto']) e),
    'jobs', jobs,
    'http_recent', net,
    'messages_24h', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from message_logs where created_at > now() - interval '24 hours' group by status) x),
    'messaging_enabled_clinics', (select count(*) from integrations where kind = 'messaging' and coalesce((config ->> 'enabled')::boolean, false)),
    'follow_ups', jsonb_build_object('overdue', (select count(*) from follow_ups where status = 'scheduled' and send_at < now() - interval '15 minutes'),
                                     'failed_24h', (select count(*) from follow_ups where status = 'failed' and updated_at > now() - interval '24 hours'),
                                     'queued', (select count(*) from follow_ups where status = 'scheduled')),
    'ai', jsonb_build_object('key_in_vault', ai_key,
                             'last_24h', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from ai_chat_logs where created_at > now() - interval '24 hours' group by status) x),
                             'last_answer', (select max(created_at) from ai_chat_logs where status = 'answered')),
    'tenants', jsonb_build_object('clinics', (select count(*) from organizations), 'active', (select count(*) from organizations where status = 'active'),
                                  'trial', (select count(*) from organizations where status = 'trial'),
                                  'appointments_today', (select count(*) from appointments where starts_at::date = current_date),
                                  'signups_7d', (select count(*) from organizations where created_at > now() - interval '7 days'),
                                  'leads_new', (select count(*) from leads where status = 'new'))
  );
end $$;
grant execute on function public.hq_system_status() to authenticated;

-- ═══ 0013_superadmin_numbers.sql ═══
-- ════════════════════════════════════════════════════════════════════════════
-- 0013 · Numbering for the right clinic
--   next_number() found the clinic from the caller's membership, so:
--     • a super admin in "View & edit" got "not a member" when issuing an invoice, adding a patient or checking in;
--     • someone in two clinics could get a number from the wrong clinic.
--   It now takes org_id (the app always sends it) and checks the caller may write there.
--   Also lets the super admin open patient files while viewing a clinic.
-- Re-runnable.
-- ════════════════════════════════════════════════════════════════════════════

drop function if exists public.next_number(text, text, uuid);
create or replace function public.next_number(kind text, prefix text default null, clinic_id uuid default null, org_id uuid default null)
returns text language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare v_org uuid := next_number.org_id; v bigint; v_key text := next_number.kind; v_kind text := next_number.kind; v_clinic uuid := next_number.clinic_id;
begin
  if v_org is null and v_clinic is not null then select c.org_id into v_org from clinics c where c.id = v_clinic; end if;
  if v_org is null then  -- older app versions: fall back to the caller's own clinic
    select m.org_id into v_org from memberships m where m.user_id = app.uid() and m.is_active order by m.created_at limit 1;
  end if;
  if v_org is null or not (app.is_member(v_org) or app.is_superadmin()) then raise exception 'You are not part of this clinic'; end if;
  if v_clinic is not null and not exists (select 1 from clinics c where c.id = v_clinic and c.org_id = v_org) then raise exception 'That branch belongs to another clinic'; end if;
  if v_kind = 'token' then
    v_key := 'token:' || v_clinic::text || ':' || to_char(now() at time zone 'Asia/Kolkata', 'YYYYMMDD');
  end if;
  insert into org_counters as oc (org_id, kind, value)
    values (v_org, v_key, case when v_kind in ('invoice', 'patient') then 1001 else 1 end)
    on conflict (org_id, kind) do update set value = oc.value + 1
    returning oc.value into v;
  return case when v_kind = 'token' then v::text else coalesce(next_number.prefix, '') || v::text end;
end $$;
grant execute on function public.next_number(text, text, uuid, uuid) to authenticated;

do $$ begin
  if to_regclass('storage.objects') is not null then
    drop policy if exists "patient_files_rw" on storage.objects;
    create policy "patient_files_rw" on storage.objects for all
      using (bucket_id = 'patient-files' and (app.is_member((storage.foldername(name))[1]::uuid) or app.is_superadmin()))
      with check (bucket_id = 'patient-files' and app.has_perm((storage.foldername(name))[1]::uuid, 'documents.manage'));
  end if;
end $$;

-- Bills saved with the old "Save draft" button were pay-later bills. That button became "Issue + pay later"
-- on 2026-11-23, so drafts from before then are issued now and count as dues (patients.balance follows via trigger).
update public.invoices set status = case when coalesce(paid, 0) > 0 then 'partial' else 'issued' end, issued_on = coalesce(issued_on, created_at::date)
  where status = 'draft' and coalesce(total, 0) > 0 and created_at < timestamptz '2026-11-23 15:30:00+05:30';

-- ═══ 0014_patient_visits.sql ═══
-- ════════════════════════════════════════════════════════════════════════════
-- DentoSys v2 — 0014: patient visit dates for sorting the patient list.
--   1. patients.last_visit_at = latest completed appointment (was never written by the app)
--   2. patients.next_visit_at = soonest upcoming appointment (requested / scheduled / confirmed / checked-in / in progress)
--   3. Kept current by a trigger on appointments and an hourly job that rolls past values forward.
-- Idempotent.
-- ════════════════════════════════════════════════════════════════════════════

alter table public.patients add column if not exists next_visit_at timestamptz;
create index if not exists patients_next_visit on public.patients (org_id, next_visit_at);

-- Recompute both dates for the given patients (all patients when p_ids is null).
-- last_visit_at keeps any value already on the row when there is no completed appointment (e.g. imported history).
create or replace function app.refresh_patient_visits(p_ids uuid[] default null) returns void language sql security definer set search_path = public as $$
  update patients p set
    last_visit_at = coalesce(
      (select max(a.starts_at) from appointments a where a.patient_id = p.id and a.status = 'completed'),
      p.last_visit_at),
    next_visit_at = (select min(a.starts_at) from appointments a
      where a.patient_id = p.id and a.starts_at >= now()
        and a.status in ('requested', 'scheduled', 'confirmed', 'checked_in', 'in_progress'))
  where p_ids is null or p.id = any (p_ids)
$$;

create or replace function app.appointments_visits_trg() returns trigger language plpgsql security definer set search_path = public as $$
declare v_ids uuid[];
begin
  v_ids := array_remove(array[case when tg_op <> 'INSERT' then old.patient_id end, case when tg_op <> 'DELETE' then new.patient_id end], null);
  perform app.refresh_patient_visits(v_ids);
  return null;
end $$;
drop trigger if exists appointments_visits on public.appointments;
create trigger appointments_visits after insert or update of starts_at, status, patient_id or delete on public.appointments
  for each row execute function app.appointments_visits_trg();

-- Backfill once for every existing patient.
select app.refresh_patient_visits(null);

-- Upcoming dates pass by themselves, so roll them forward hourly.
create or replace function app.roll_patient_visits() returns void language sql security definer set search_path = public as $$
  select app.refresh_patient_visits(array(select id from patients where next_visit_at < now()))
$$;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'dentosys-roll-visits';
    perform cron.schedule('dentosys-roll-visits', '7 * * * *', 'select app.roll_patient_visits()');
  end if;
end $$;

-- ═══ 0015_patient_dnd.sql ═══
-- ════════════════════════════════════════════════════════════════════════════
-- DentoSys v2 — 0015: patient "do not disturb" (message opt-outs).
--   1. patients.dnd_all   — no messages of any kind (reminders, follow-ups, Rx, bills, campaigns)
--   2. patients.dnd_promo — no promotional messages only (campaigns, coupons, review requests)
--   Both are off by default. app.dispatch (every patient message: automations, follow-ups, manual and
--   campaign sends) checks them before anything is queued, and logs the message as 'opted_out'.
-- Idempotent.
-- ════════════════════════════════════════════════════════════════════════════

alter table public.patients add column if not exists dnd_all boolean not null default false;
alter table public.patients add column if not exists dnd_promo boolean not null default false;

-- message_logs gets a status for messages that were not sent because of an opt-out
alter table public.message_logs drop constraint if exists message_logs_status_check;
alter table public.message_logs add constraint message_logs_status_check
  check (status in ('queued', 'sent', 'delivered', 'read', 'failed', 'opted_out'));

-- Which message kinds count as promotional. Add new marketing kinds here.
create or replace function app.is_promotional(p_kind text) returns boolean language sql immutable as $$
  select coalesce(p_kind, '') in ('campaign', 'coupon', 'review_request')
$$;

create or replace function app.dispatch(p_org uuid, p_patient uuid, p_channel text, p_to text, p_body text,
                                        p_ref text default null, p_kind text default null, p_link text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  cfg jsonb; v_id uuid; v_req bigint; v_digits text; v_to text; v_url text; v_body text; v_headers jsonb; v_vars jsonb; v_status text := 'queued'; v_err text;
  v_dnd_all boolean; v_dnd_promo boolean;
begin
  if p_ref is not null and exists (select 1 from message_logs where org_id = p_org and ref = p_ref) then return null; end if;

  -- patient opt-outs: log the message as opted out and send nothing
  if p_patient is not null then
    select p.dnd_all, p.dnd_promo into v_dnd_all, v_dnd_promo from patients p where p.id = p_patient;
    if coalesce(v_dnd_all, false) or (coalesce(v_dnd_promo, false) and app.is_promotional(p_kind)) then
      insert into message_logs (org_id, patient_id, channel, "to", body, status, sent_at, ref, kind, error)
        values (p_org, p_patient, coalesce(p_channel, 'whatsapp'), coalesce(p_to, ''), p_body, 'opted_out', now(), p_ref, p_kind,
                'Patient has opted out of ' || case when coalesce(v_dnd_all, false) then 'all messages' else 'promotional messages' end)
        returning id into v_id;
      return v_id;
    end if;
  end if;

  insert into message_logs (org_id, patient_id, channel, "to", body, status, sent_at, ref, kind)
    values (p_org, p_patient, coalesce(p_channel, 'whatsapp'), coalesce(p_to, ''), p_body, 'queued', now(), p_ref, p_kind)
    returning id into v_id;
  select config into cfg from integrations where org_id = p_org and kind = 'messaging';
  if cfg is null or not coalesce((cfg ->> 'enabled')::boolean, false) or coalesce(cfg ->> 'url', '') = '' or coalesce(p_to, '') = ''
     or to_regnamespace('net') is null then return v_id; end if;   -- no provider / pg_net → stays queued

  v_digits := regexp_replace(p_to, '\D', '', 'g');
  v_to := case when length(v_digits) = 10 then coalesce(nullif(cfg ->> 'country_code', ''), '91') || v_digits else v_digits end;
  v_vars := jsonb_build_object('to', v_to, 'to_local', right(v_digits, 10), 'message', p_body, 'link', coalesce(p_link, ''),
                               'name', coalesce((select first_name from patients where id = p_patient), ''),
                               'clinic', coalesce((select name from organizations where id = p_org), ''), 'channel', coalesce(p_channel, 'whatsapp'));
  begin
    v_headers := coalesce(nullif(cfg ->> 'headers', '')::jsonb, '{}'::jsonb) || jsonb_build_object('Content-Type', 'application/json');
    if upper(coalesce(cfg ->> 'method', 'POST')) = 'GET' then
      v_url := app.fill(cfg ->> 'url', (select jsonb_object_agg(key, app.urlencode(value)) from jsonb_each_text(v_vars)));
      execute 'select net.http_get(url := $1, headers := $2)' into v_req using v_url, v_headers;
    else
      v_url := app.fill(cfg ->> 'url', (select jsonb_object_agg(key, app.urlencode(value)) from jsonb_each_text(v_vars)));
      v_body := app.fill(coalesce(nullif(cfg ->> 'body', ''), '{"to":"{{to}}","message":"{{message}}"}'),
                         (select jsonb_object_agg(key, app.json_inner(value)) from jsonb_each_text(v_vars)));
      execute 'select net.http_post(url := $1, body := $2, headers := $3)' into v_req using v_url, v_body::jsonb, v_headers;
    end if;
    v_status := 'sent';
  exception when others then
    v_status := 'failed'; v_err := sqlerrm;
  end;
  update message_logs set status = v_status, provider_id = v_req::text, error = v_err where id = v_id;
  return v_id;
end $$;

-- ═══ 0016_automated_message_notice.sql ═══
-- ════════════════════════════════════════════════════════════════════════════
-- DentoSys v2 — 0016: automated-message notice on every patient message.
--   app.dispatch appends a footer to each message sent to a patient: it is automated, do not reply
--   or call this number, and for appointments call the clinic on its own phone number (clinics.phone).
--   Doctor notifications (no patient) are unchanged. Redefines app.dispatch from 0015. Idempotent.
-- ════════════════════════════════════════════════════════════════════════════

create or replace function app.dispatch(p_org uuid, p_patient uuid, p_channel text, p_to text, p_body text,
                                        p_ref text default null, p_kind text default null, p_link text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  cfg jsonb; v_id uuid; v_req bigint; v_digits text; v_to text; v_url text; v_body text; v_headers jsonb; v_vars jsonb; v_status text := 'queued'; v_err text;
  v_dnd_all boolean; v_dnd_promo boolean; v_clinic_name text; v_clinic_phone text;
begin
  if p_ref is not null and exists (select 1 from message_logs where org_id = p_org and ref = p_ref) then return null; end if;

  -- every message to a patient says it is automated and where to call (the clinic's own number)
  if p_patient is not null then
    select c.name, c.phone into v_clinic_name, v_clinic_phone from patients p join clinics c on c.id = p.clinic_id where p.id = p_patient;
    p_body := coalesce(p_body, '') || E'\n\n— This is an automated message from ' || coalesce(v_clinic_name, 'your clinic') || '. Please do not reply to or call this number.'
      || case when coalesce(v_clinic_phone, '') <> '' then ' For appointments, call the clinic on ' || v_clinic_phone || ' only.' else ' For appointments, contact the clinic directly.' end;
  end if;

  -- patient opt-outs: log the message as opted out and send nothing
  if p_patient is not null then
    select p.dnd_all, p.dnd_promo into v_dnd_all, v_dnd_promo from patients p where p.id = p_patient;
    if coalesce(v_dnd_all, false) or (coalesce(v_dnd_promo, false) and app.is_promotional(p_kind)) then
      insert into message_logs (org_id, patient_id, channel, "to", body, status, sent_at, ref, kind, error)
        values (p_org, p_patient, coalesce(p_channel, 'whatsapp'), coalesce(p_to, ''), p_body, 'opted_out', now(), p_ref, p_kind,
                'Patient has opted out of ' || case when coalesce(v_dnd_all, false) then 'all messages' else 'promotional messages' end)
        returning id into v_id;
      return v_id;
    end if;
  end if;

  insert into message_logs (org_id, patient_id, channel, "to", body, status, sent_at, ref, kind)
    values (p_org, p_patient, coalesce(p_channel, 'whatsapp'), coalesce(p_to, ''), p_body, 'queued', now(), p_ref, p_kind)
    returning id into v_id;
  select config into cfg from integrations where org_id = p_org and kind = 'messaging';
  if cfg is null or not coalesce((cfg ->> 'enabled')::boolean, false) or coalesce(cfg ->> 'url', '') = '' or coalesce(p_to, '') = ''
     or to_regnamespace('net') is null then return v_id; end if;   -- no provider / pg_net → stays queued

  v_digits := regexp_replace(p_to, '\D', '', 'g');
  v_to := case when length(v_digits) = 10 then coalesce(nullif(cfg ->> 'country_code', ''), '91') || v_digits else v_digits end;
  v_vars := jsonb_build_object('to', v_to, 'to_local', right(v_digits, 10), 'message', p_body, 'link', coalesce(p_link, ''),
                               'name', coalesce((select first_name from patients where id = p_patient), ''),
                               'clinic', coalesce((select name from organizations where id = p_org), ''), 'channel', coalesce(p_channel, 'whatsapp'));
  begin
    v_headers := coalesce(nullif(cfg ->> 'headers', '')::jsonb, '{}'::jsonb) || jsonb_build_object('Content-Type', 'application/json');
    if upper(coalesce(cfg ->> 'method', 'POST')) = 'GET' then
      v_url := app.fill(cfg ->> 'url', (select jsonb_object_agg(key, app.urlencode(value)) from jsonb_each_text(v_vars)));
      execute 'select net.http_get(url := $1, headers := $2)' into v_req using v_url, v_headers;
    else
      v_url := app.fill(cfg ->> 'url', (select jsonb_object_agg(key, app.urlencode(value)) from jsonb_each_text(v_vars)));
      v_body := app.fill(coalesce(nullif(cfg ->> 'body', ''), '{"to":"{{to}}","message":"{{message}}"}'),
                         (select jsonb_object_agg(key, app.json_inner(value)) from jsonb_each_text(v_vars)));
      execute 'select net.http_post(url := $1, body := $2, headers := $3)' into v_req using v_url, v_body::jsonb, v_headers;
    end if;
    v_status := 'sent';
  exception when others then
    v_status := 'failed'; v_err := sqlerrm;
  end;
  update message_logs set status = v_status, provider_id = v_req::text, error = v_err where id = v_id;
  return v_id;
end $$;

-- ═══ 0017_portal_profiles.sql ═══
-- ════════════════════════════════════════════════════════════════════════════
-- 0017 · Portal: one login can own several patient records
--   • a family usually shares one phone number → every member is one login's profile
--   • the same person may sign in by phone (OTP) AND by email → both logins see the same records
-- Before: patients.user_id held a single login, so the portal only ever showed one record.
-- Now: app.my_patient_ids() resolves all records a login owns at read time
--   (linked user_id, same phone = last 10 digits, or same email). RLS uses it everywhere.
-- ════════════════════════════════════════════════════════════════════════════

create or replace function app.my_patient_ids() returns setof uuid language sql stable security definer set search_path = public, auth as $$
  with me as (
    select right(regexp_replace(coalesce(u.phone, ''), '\D', '', 'g'), 10) as phone, lower(u.email) as email
    from auth.users u where u.id = app.uid()
  )
  select p.id from patients p cross join me
  where p.user_id = app.uid()
     or (length(me.phone) = 10 and right(regexp_replace(p.phone, '\D', '', 'g'), 10) = me.phone)
     or (me.email is not null and me.email <> '' and lower(p.email) = me.email)
$$;

-- patient rows: every record the login owns (was: user_id = uid only)
drop policy if exists "portal_patient_self" on public.patients;
create policy "portal_patient_self" on public.patients for select using (id in (select app.my_patient_ids()));

-- clinic-level reads for the portal: the orgs/clinics/features of any record the login owns
drop policy if exists "portal_types" on public.appointment_types;
create policy "portal_types" on public.appointment_types for select using (org_id in (select org_id from patients where id in (select app.my_patient_ids())));
drop policy if exists "portal_clinics" on public.clinics;
create policy "portal_clinics" on public.clinics for select using (org_id in (select org_id from patients where id in (select app.my_patient_ids())));
drop policy if exists "portal_features" on public.org_features;
create policy "portal_features" on public.org_features for select using (org_id in (select org_id from patients where id in (select app.my_patient_ids())));
drop policy if exists "portal_members" on public.memberships;
create policy "portal_members" on public.memberships for select using (org_id in (select org_id from patients where id in (select app.my_patient_ids())));
drop policy if exists "org_read" on public.organizations;
create policy "org_read" on public.organizations for select using (app.is_member(id) or app.is_superadmin() or id in (select org_id from patients where id in (select app.my_patient_ids())));

-- ═══ 0018_portal_login_link.sql ═══
-- ════════════════════════════════════════════════════════════════════════════
-- 0018 · Clinic-specific patient login link  (dentosys.in/p/<portal_key>)
--   • each clinic gets an opaque random key (not the slug or id) → it can be printed as a QR and revoked by generating a new one
--   • public.public_portal(key) returns only what a login page needs to look like the clinic: name, logo, theme, branches
--   • the public booking page (public_clinic / public_slots / public_book) is NOT touched
-- ════════════════════════════════════════════════════════════════════════════

alter table public.organizations add column if not exists portal_key text not null default app.token();
create unique index if not exists organizations_portal_key_key on public.organizations (portal_key);

create or replace function public.public_portal(key text) returns jsonb language sql stable security definer set search_path = public as $$
  select case when o.id is null then null else jsonb_build_object(
    'org', jsonb_build_object('id', o.id, 'name', o.name, 'slug', o.slug, 'logo_url', o.logo_url,
                              'settings', jsonb_build_object('brand', o.settings -> 'brand')),
    'clinics', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'city', c.city, 'address', c.address, 'phone', c.phone) order by c.name)
                         from clinics c where c.org_id = o.id and c.is_active), '[]'),
    'portal_enabled', coalesce((select f.enabled from org_features f where f.org_id = o.id and f.feature_key = 'patient_portal'), true)
  ) end
  from organizations o where o.portal_key = public_portal.key and o.status in ('trial','active')
$$;
grant execute on function public.public_portal(text) to anon, authenticated;

-- ═══ 0019_title_case_names.sql ═══
-- ════════════════════════════════════════════════════════════════════════════
-- 0019 · Tidy person names: "himanshu ahuja" / "HIMANSHU AHUJA" → "Himanshu Ahuja"
-- Only names typed entirely in lower or upper case are changed; mixed case ("McDonald", "de Souza") is kept.
-- Mirrors titleCaseName() in src/lib/utils.ts. Applied by trigger on insert/update, then backfilled once.
-- ════════════════════════════════════════════════════════════════════════════

create or replace function app.title_name(p text) returns text language sql immutable as $$
  select case
    when p is null then null
    when btrim(regexp_replace(p, '\s+', ' ', 'g')) = '' then btrim(p)
    when btrim(regexp_replace(p, '\s+', ' ', 'g')) = lower(btrim(regexp_replace(p, '\s+', ' ', 'g')))
      or btrim(regexp_replace(p, '\s+', ' ', 'g')) = upper(btrim(regexp_replace(p, '\s+', ' ', 'g')))
      then initcap(lower(btrim(regexp_replace(p, '\s+', ' ', 'g'))))
    else btrim(regexp_replace(p, '\s+', ' ', 'g'))
  end
$$;

create or replace function app.title_patient_name_trg() returns trigger language plpgsql as $$
begin
  new.first_name := app.title_name(new.first_name);
  new.last_name  := app.title_name(new.last_name);
  return new;
end $$;

create or replace function app.title_full_name_trg() returns trigger language plpgsql as $$
begin
  new.full_name := app.title_name(new.full_name);
  return new;
end $$;

drop trigger if exists title_name on public.patients;
create trigger title_name before insert or update of first_name, last_name on public.patients for each row execute function app.title_patient_name_trg();
drop trigger if exists title_name on public.memberships;
create trigger title_name before insert or update of full_name on public.memberships for each row execute function app.title_full_name_trg();
drop trigger if exists title_name on public.profiles;
create trigger title_name before insert or update of full_name on public.profiles for each row execute function app.title_full_name_trg();

-- backfill (only rows that change)
update public.patients    set first_name = app.title_name(first_name), last_name = app.title_name(last_name)
  where first_name is distinct from app.title_name(first_name) or last_name is distinct from app.title_name(last_name);
update public.memberships set full_name = app.title_name(full_name) where full_name is distinct from app.title_name(full_name);
update public.profiles    set full_name = app.title_name(full_name) where full_name is distinct from app.title_name(full_name);

-- ═══ 0020_inventory_title_case.sql ═══
-- ════════════════════════════════════════════════════════════════════════════
-- 0020 · Title-case inventory item names: "hand file 10 length 21" → "Hand File 10 Length 21"
-- Same rule as 0019 (only all-lower or all-upper names change; mixed case is kept).
-- Mirrors NAME_COLS in src/data/index.ts and titleCaseName() in src/lib/utils.ts.
-- ════════════════════════════════════════════════════════════════════════════

create or replace function app.title_item_name_trg() returns trigger language plpgsql as $$
begin
  new.name := app.title_name(new.name);
  return new;
end $$;

drop trigger if exists title_name on public.inventory_items;
create trigger title_name before insert or update of name on public.inventory_items for each row execute function app.title_item_name_trg();

-- backfill (only rows that change)
update public.inventory_items set name = app.title_name(name) where name is distinct from app.title_name(name);

-- ═══ 0021_billing_soft_delete.sql ═══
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

-- ═══ 0022_night_summary_ignores_deleted.sql ═══
-- ════════════════════════════════════════════════════════════════════════
-- 0022 · Doctor night summary ignores soft-deleted payments.
-- Re-creates app.run_automations exactly as in 0004, changing only the payments sum
-- (added: py.deleted_at is null). 0004 is already applied, so the function is replaced here.
-- ════════════════════════════════════════════════════════════════════════

create or replace function app.run_automations(p_only_org uuid default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o record; a record; d record; cfg jsonb; rev jsonb; v_tz text; v_now_local timestamp; v_today date; v_url text; n int := 0;
  v_first timestamptz; v_last timestamptz; v_cnt int; v_pat int; v_amt numeric; v_owner boolean; v_msg text; v_hhmm text;
begin
  -- refresh delivery status for recent provider calls
  if to_regclass('net._http_response') is not null then
    execute $q$ update message_logs ml set status = case when r.status_code between 200 and 299 then 'delivered' else 'failed' end,
                 error = case when r.status_code between 200 and 299 then null else 'HTTP ' || r.status_code end
               from net._http_response r where ml.status = 'sent' and ml.provider_id ~ '^\d+$' and r.id = ml.provider_id::bigint and r.status_code is not null $q$;
  end if;

  for o in select * from organizations where status in ('trial', 'active') and (p_only_org is null or id = p_only_org) loop
    cfg := app.feature_cfg(o.id, 'automations');
    if cfg is null then continue; end if;
    v_tz := coalesce(o.settings ->> 'timezone', 'Asia/Kolkata');
    v_now_local := now() at time zone v_tz;
    v_today := v_now_local::date;
    v_url := app.app_url(o.id);

    -- a) appointment reminders with one-click confirm link
    if coalesce((cfg ->> 'reminders')::boolean, true) then
      for a in select ap.*, p.first_name, p.phone, c.name as clinic_name, m.full_name as doctor_name from appointments ap
                 join patients p on p.id = ap.patient_id join clinics c on c.id = ap.clinic_id left join memberships m on m.id = ap.doctor_id
               where ap.org_id = o.id and ap.status in ('scheduled', 'confirmed') and ap.reminded_at is null
                 and ap.starts_at > now() and ap.starts_at <= now() + make_interval(hours => coalesce((cfg ->> 'reminder_hours')::int, 24)) loop
        perform app.dispatch(o.id, a.patient_id, 'whatsapp', a.phone,
          app.fill(app.template(o.id, 'appointment_reminder', 'Hi {{name}}, a reminder of your appointment at {{clinic}} with {{doctor}} on {{when}}. Tap to confirm or reschedule: {{link}}'),
            jsonb_build_object('name', a.first_name, 'clinic', a.clinic_name, 'doctor', coalesce(a.doctor_name, 'your dentist'), 'when', to_char(a.starts_at at time zone v_tz, 'Dy DD Mon, HH12:MI AM'), 'link', v_url || '/c/' || a.confirm_token)),
          'reminder:' || a.id, 'appointment_reminder', v_url || '/c/' || a.confirm_token);
        update appointments set reminded_at = now() where id = a.id; n := n + 1;
      end loop;
    end if;

    -- b) follow-up reminders (prescription "next visit") with one-click booking link
    if coalesce((cfg ->> 'follow_ups')::boolean, true) then
      for a in select rx.id, rx.patient_id, rx.follow_up_on, p.first_name, p.phone from prescriptions rx join patients p on p.id = rx.patient_id
               where rx.org_id = o.id and rx.follow_up_on = v_today + coalesce((cfg ->> 'follow_up_days_before')::int, 1)
                 and not exists (select 1 from appointments x where x.patient_id = rx.patient_id and x.status not in ('cancelled', 'no_show') and (x.starts_at at time zone v_tz)::date between v_today and rx.follow_up_on + 3) loop
        perform app.dispatch(o.id, a.patient_id, 'whatsapp', a.phone,
          app.fill(app.template(o.id, 'follow_up', 'Hi {{name}}, your follow-up visit at {{clinic}} is due on {{date}}. Book your slot in one tap: {{link}}'),
            jsonb_build_object('name', a.first_name, 'clinic', o.name, 'date', to_char(a.follow_up_on, 'DD Mon'), 'link', v_url || '/book/' || o.slug || '?p=' || a.patient_id || '&d=' || a.follow_up_on)),
          'followup:' || a.id, 'follow_up', v_url || '/book/' || o.slug);
        n := n + 1;
      end loop;
    end if;

    -- c) Google review request after a completed visit
    rev := app.feature_cfg(o.id, 'reviews');
    if rev is not null and coalesce(rev ->> 'review_url', '') <> '' then
      for a in select ap.id, ap.patient_id, p.first_name, p.phone from appointments ap join patients p on p.id = ap.patient_id
               where ap.org_id = o.id and ap.status = 'completed'
                 and ap.updated_at <= now() - make_interval(mins => coalesce((rev ->> 'delay_minutes')::int, 120))
                 and ap.updated_at > now() - interval '3 days'
                 and not exists (select 1 from message_logs ml where ml.org_id = o.id and ml.patient_id = ap.patient_id and ml.kind = 'review_request' and ml.sent_at > now() - interval '60 days') loop
        perform app.dispatch(o.id, a.patient_id, 'whatsapp', a.phone,
          app.fill(app.template(o.id, 'review_request', 'Hi {{name}} 😊 Thank you for visiting {{clinic}} today! We hope you are smiling brighter. If you have a minute, a Google review would mean a lot to our team: {{link}}'),
            jsonb_build_object('name', a.first_name, 'clinic', o.name, 'link', rev ->> 'review_url')),
          'review:' || a.id, 'review_request', rev ->> 'review_url');
        n := n + 1;
      end loop;
    end if;

    -- d) doctor morning brief & night summary (to each active clinician's mobile + in-app)
    v_hhmm := to_char(v_now_local, 'HH24:MI');
    for d in select m.*, r.key as role_key from memberships m join roles r on r.id = m.role_id where m.org_id = o.id and m.is_active and m.is_clinician loop
      v_owner := d.role_key in ('owner', 'admin');
      if coalesce((cfg ->> 'doctor_morning')::boolean, true) and v_hhmm >= coalesce(cfg ->> 'morning_time', '08:00') and v_hhmm < '12:00' then
        select count(*), min(starts_at), max(starts_at) into v_cnt, v_first, v_last from appointments
          where doctor_id = d.id and status not in ('cancelled', 'no_show') and (starts_at at time zone v_tz)::date = v_today;
        v_msg := case when v_cnt = 0 then app.fill('Good morning {{doctor}} ☀️ No appointments booked for you today ({{date}}). Have a lovely day!',
                                                   jsonb_build_object('doctor', d.full_name, 'date', to_char(v_today, 'Dy DD Mon')))
          else app.fill(app.template(o.id, 'doctor_morning', 'Good morning {{doctor}} ☀️ Today ({{date}}) you have {{count}} appointment(s). First at {{first}}, last at {{last}}. Have a great day!'),
                 jsonb_build_object('doctor', d.full_name, 'date', to_char(v_today, 'Dy DD Mon'), 'count', v_cnt,
                   'first', to_char(v_first at time zone v_tz, 'HH12:MI AM'), 'last', to_char(v_last at time zone v_tz, 'HH12:MI AM'))) end;
        if app.dispatch(o.id, null, 'whatsapp', d.phone, v_msg, 'am:' || d.id || ':' || v_today, 'doctor_morning') is not null then
          insert into notifications (org_id, member_id, kind, title, body, link) values (o.id, d.id, 'summary', 'Today''s schedule', v_msg, '/app/calendar');
          n := n + 1;
        end if;
      end if;
      if coalesce((cfg ->> 'doctor_night')::boolean, true) and v_hhmm >= coalesce(cfg ->> 'night_time', '21:00') then
        select count(distinct patient_id) into v_pat from appointments
          where (v_owner or doctor_id = d.id) and org_id = o.id and status in ('completed', 'checked_in', 'in_progress') and (starts_at at time zone v_tz)::date = v_today;
        select coalesce(sum(case when py.kind = 'refund' then -py.amount else py.amount end), 0) into v_amt from payments py left join invoices i on i.id = py.invoice_id
          where py.org_id = o.id and py.received_on = v_today and py.deleted_at is null and (v_owner or i.doctor_id = d.id);
        v_msg := app.fill(app.template(o.id, 'doctor_night', 'Good night {{doctor}} 🌙 Today''s summary{{scope}}: {{patients}} patient(s) seen, ₹{{amount}} collected. Rest well!'),
                 jsonb_build_object('doctor', d.full_name, 'patients', v_pat, 'amount', to_char(v_amt, 'FM99,99,99,990'), 'scope', case when v_owner then ' (clinic)' else '' end));
        if app.dispatch(o.id, null, 'whatsapp', d.phone, v_msg, 'pm:' || d.id || ':' || v_today, 'doctor_night') is not null then
          insert into notifications (org_id, member_id, kind, title, body, link) values (o.id, d.id, 'summary', 'Day summary', v_msg, '/app/reports');
          n := n + 1;
        end if;
      end if;
    end loop;
  end loop;
  return jsonb_build_object('sent', n);
end $$;

-- ═══ 0023_whatsapp_attachments.sql ═══
-- ════════════════════════════════════════════════════════════════════════════
-- 0023 · WhatsApp attachments (prescription PDFs, images) sent as files, not links.
--   The file itself is never stored: the browser sends it to the Edge Function `send-attachment`, which forwards it to the
--   clinic's WhatsApp provider from memory and discards it. The database keeps only the log line and the file NAME.
--   This function runs first: it checks the sender's permission, honours patient opt-outs, adds the automated-message
--   notice (same text as app.dispatch, 0016), writes the log row and returns the number to send to.
--   Provider keys stay server-side: the Edge Function reads them with the service role, never this function's caller.
-- ════════════════════════════════════════════════════════════════════════════

alter table public.message_logs add column if not exists attachment_name text;

create or replace function public.attachment_prepare(
  p_patient uuid default null, p_org uuid default null, p_to text default null,
  p_caption text default '', p_kind text default 'attachment', p_file_name text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := p_org; v_to text := p_to; v_body text := coalesce(p_caption, ''); v_cc text; v_digits text;
  v_dnd_all boolean; v_dnd_promo boolean; v_clinic_name text; v_clinic_phone text; v_id uuid; v_cfg jsonb;
begin
  if p_patient is not null then
    select pt.org_id, coalesce(v_to, pt.phone) into v_org, v_to from patients pt where pt.id = p_patient;
  end if;
  if v_org is null or not app.has_perm(v_org, 'comms.send') then raise exception 'not allowed'; end if;
  if coalesce(v_to, '') = '' then raise exception 'This patient has no phone number'; end if;
  if coalesce(btrim(p_file_name), '') = '' then raise exception 'No file to send'; end if;

  -- same footer app.dispatch adds to every patient message (0016)
  if p_patient is not null then
    select c.name, c.phone into v_clinic_name, v_clinic_phone from patients pt join clinics c on c.id = pt.clinic_id where pt.id = p_patient;
    v_body := v_body || E'\n\n— This is an automated message from ' || coalesce(v_clinic_name, 'your clinic') || '. Please do not reply to or call this number.'
      || case when coalesce(v_clinic_phone, '') <> '' then ' For appointments, call the clinic on ' || v_clinic_phone || ' only.' else ' For appointments, contact the clinic directly.' end;

    select pt.dnd_all, pt.dnd_promo into v_dnd_all, v_dnd_promo from patients pt where pt.id = p_patient;
    if coalesce(v_dnd_all, false) or (coalesce(v_dnd_promo, false) and app.is_promotional(p_kind)) then
      insert into message_logs (org_id, patient_id, channel, "to", body, status, sent_at, kind, attachment_name, error)
        values (v_org, p_patient, 'whatsapp', v_to, v_body, 'opted_out', now(), p_kind, p_file_name,
                'Patient has opted out of ' || case when coalesce(v_dnd_all, false) then 'all messages' else 'promotional messages' end)
        returning id into v_id;
      return jsonb_build_object('log_id', v_id, 'opted_out', true);
    end if;
  end if;

  select config into v_cfg from integrations where org_id = v_org and kind = 'messaging';
  v_cc := coalesce(nullif(v_cfg ->> 'country_code', ''), '91');
  v_digits := regexp_replace(v_to, '\D', '', 'g');
  insert into message_logs (org_id, patient_id, channel, "to", body, status, sent_at, kind, attachment_name)
    values (v_org, p_patient, 'whatsapp', v_to, v_body, 'queued', now(), coalesce(p_kind, 'attachment'), p_file_name)
    returning id into v_id;
  return jsonb_build_object('log_id', v_id, 'org_id', v_org, 'caption', v_body,
                            'to', case when length(v_digits) = 10 then v_cc || v_digits else v_digits end);
end $$;

revoke execute on function public.attachment_prepare(uuid, uuid, text, text, text, text) from public, anon;
grant execute on function public.attachment_prepare(uuid, uuid, text, text, text, text) to authenticated;

-- ═══ 0024_revenue_access.sql ═══
-- ════════════════════════════════════════════════════════════════════════════
-- 0024 · Revenue and outstanding dues are for owners (permission revenue.view).
--   • Owners get revenue.view (not admin). Doctors see their own collections; front desk sees no revenue or outstanding totals.
--   • Daily messages carry no money: evening = today's total visits; morning plan goes to clinicians and owners.
--   • Ask AI: clinic-wide money answers only when the user has revenue.view.
-- Redefines app.run_automations (from 0022) and public.ai_clinic_context (from 0021). Idempotent.
-- ════════════════════════════════════════════════════════════════════════════

update public.roles set permissions = array_append(permissions, 'revenue.view')
  where key = 'owner' and not ('revenue.view' = any (permissions));

create or replace function app.run_automations(p_only_org uuid default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o record; a record; d record; cfg jsonb; rev jsonb; v_tz text; v_now_local timestamp; v_today date; v_url text; n int := 0;
  v_first timestamptz; v_last timestamptz; v_cnt int; v_pat int; v_amt numeric; v_owner boolean; v_msg text; v_hhmm text;
begin
  -- refresh delivery status for recent provider calls
  if to_regclass('net._http_response') is not null then
    execute $q$ update message_logs ml set status = case when r.status_code between 200 and 299 then 'delivered' else 'failed' end,
                 error = case when r.status_code between 200 and 299 then null else 'HTTP ' || r.status_code end
               from net._http_response r where ml.status = 'sent' and ml.provider_id ~ '^\d+$' and r.id = ml.provider_id::bigint and r.status_code is not null $q$;
  end if;

  for o in select * from organizations where status in ('trial', 'active') and (p_only_org is null or id = p_only_org) loop
    cfg := app.feature_cfg(o.id, 'automations');
    if cfg is null then continue; end if;
    v_tz := coalesce(o.settings ->> 'timezone', 'Asia/Kolkata');
    v_now_local := now() at time zone v_tz;
    v_today := v_now_local::date;
    v_url := app.app_url(o.id);

    -- a) appointment reminders with one-click confirm link
    if coalesce((cfg ->> 'reminders')::boolean, true) then
      for a in select ap.*, p.first_name, p.phone, c.name as clinic_name, m.full_name as doctor_name from appointments ap
                 join patients p on p.id = ap.patient_id join clinics c on c.id = ap.clinic_id left join memberships m on m.id = ap.doctor_id
               where ap.org_id = o.id and ap.status in ('scheduled', 'confirmed') and ap.reminded_at is null
                 and ap.starts_at > now() and ap.starts_at <= now() + make_interval(hours => coalesce((cfg ->> 'reminder_hours')::int, 24)) loop
        perform app.dispatch(o.id, a.patient_id, 'whatsapp', a.phone,
          app.fill(app.template(o.id, 'appointment_reminder', 'Hi {{name}}, a reminder of your appointment at {{clinic}} with {{doctor}} on {{when}}. Tap to confirm or reschedule: {{link}}'),
            jsonb_build_object('name', a.first_name, 'clinic', a.clinic_name, 'doctor', coalesce(a.doctor_name, 'your dentist'), 'when', to_char(a.starts_at at time zone v_tz, 'Dy DD Mon, HH12:MI AM'), 'link', v_url || '/c/' || a.confirm_token)),
          'reminder:' || a.id, 'appointment_reminder', v_url || '/c/' || a.confirm_token);
        update appointments set reminded_at = now() where id = a.id; n := n + 1;
      end loop;
    end if;

    -- b) follow-up reminders (prescription "next visit") with one-click booking link
    if coalesce((cfg ->> 'follow_ups')::boolean, true) then
      for a in select rx.id, rx.patient_id, rx.follow_up_on, p.first_name, p.phone from prescriptions rx join patients p on p.id = rx.patient_id
               where rx.org_id = o.id and rx.follow_up_on = v_today + coalesce((cfg ->> 'follow_up_days_before')::int, 1)
                 and not exists (select 1 from appointments x where x.patient_id = rx.patient_id and x.status not in ('cancelled', 'no_show') and (x.starts_at at time zone v_tz)::date between v_today and rx.follow_up_on + 3) loop
        perform app.dispatch(o.id, a.patient_id, 'whatsapp', a.phone,
          app.fill(app.template(o.id, 'follow_up', 'Hi {{name}}, your follow-up visit at {{clinic}} is due on {{date}}. Book your slot in one tap: {{link}}'),
            jsonb_build_object('name', a.first_name, 'clinic', o.name, 'date', to_char(a.follow_up_on, 'DD Mon'), 'link', v_url || '/book/' || o.slug || '?p=' || a.patient_id || '&d=' || a.follow_up_on)),
          'followup:' || a.id, 'follow_up', v_url || '/book/' || o.slug);
        n := n + 1;
      end loop;
    end if;

    -- c) Google review request after a completed visit
    rev := app.feature_cfg(o.id, 'reviews');
    if rev is not null and coalesce(rev ->> 'review_url', '') <> '' then
      for a in select ap.id, ap.patient_id, p.first_name, p.phone from appointments ap join patients p on p.id = ap.patient_id
               where ap.org_id = o.id and ap.status = 'completed'
                 and ap.updated_at <= now() - make_interval(mins => coalesce((rev ->> 'delay_minutes')::int, 120))
                 and ap.updated_at > now() - interval '3 days'
                 and not exists (select 1 from message_logs ml where ml.org_id = o.id and ml.patient_id = ap.patient_id and ml.kind = 'review_request' and ml.sent_at > now() - interval '60 days') loop
        perform app.dispatch(o.id, a.patient_id, 'whatsapp', a.phone,
          app.fill(app.template(o.id, 'review_request', 'Hi {{name}} 😊 Thank you for visiting {{clinic}} today! We hope you are smiling brighter. If you have a minute, a Google review would mean a lot to our team: {{link}}'),
            jsonb_build_object('name', a.first_name, 'clinic', o.name, 'link', rev ->> 'review_url')),
          'review:' || a.id, 'review_request', rev ->> 'review_url');
        n := n + 1;
      end loop;
    end if;

    -- d) doctor morning brief & night summary (to each active clinician's mobile + in-app)
    v_hhmm := to_char(v_now_local, 'HH24:MI');
    for d in select m.*, r.key as role_key, (r.key = 'owner' or 'revenue.view' = any (r.permissions)) as sees_revenue from memberships m join roles r on r.id = m.role_id where m.org_id = o.id and m.is_active and m.is_clinician loop
      v_owner := d.sees_revenue;
      if coalesce((cfg ->> 'doctor_morning')::boolean, true) and v_hhmm >= coalesce(cfg ->> 'morning_time', '08:00') and v_hhmm < '12:00' then
        select count(*), min(starts_at), max(starts_at) into v_cnt, v_first, v_last from appointments
          where doctor_id = d.id and status not in ('cancelled', 'no_show') and (starts_at at time zone v_tz)::date = v_today;
        v_msg := case when v_cnt = 0 then app.fill('Good morning {{doctor}} ☀️ No appointments booked for you today ({{date}}). Have a lovely day!',
                                                   jsonb_build_object('doctor', d.full_name, 'date', to_char(v_today, 'Dy DD Mon')))
          else app.fill(app.template(o.id, 'doctor_morning', 'Good morning {{doctor}} ☀️ Today ({{date}}) you have {{count}} appointment(s). First at {{first}}, last at {{last}}. Have a great day!'),
                 jsonb_build_object('doctor', d.full_name, 'date', to_char(v_today, 'Dy DD Mon'), 'count', v_cnt,
                   'first', to_char(v_first at time zone v_tz, 'HH12:MI AM'), 'last', to_char(v_last at time zone v_tz, 'HH12:MI AM'))) end;
        if app.dispatch(o.id, null, 'whatsapp', d.phone, v_msg, 'am:' || d.id || ':' || v_today, 'doctor_morning') is not null then
          insert into notifications (org_id, member_id, kind, title, body, link) values (o.id, d.id, 'summary', 'Today''s schedule', v_msg, '/app/calendar');
          n := n + 1;
        end if;
      end if;
      -- evening: today's total visits only (no money in daily messages)
      if coalesce((cfg ->> 'doctor_night')::boolean, true) and v_hhmm >= coalesce(cfg ->> 'night_time', '21:00') then
        select count(*) into v_pat from appointments
          where (v_owner or doctor_id = d.id) and org_id = o.id and status in ('completed', 'checked_in', 'in_progress') and (starts_at at time zone v_tz)::date = v_today;
        v_msg := app.fill(app.template(o.id, 'doctor_night', 'Good night {{doctor}} 🌙 Today''s total visits{{scope}}: {{visits}}. Rest well!'),
                 jsonb_build_object('doctor', d.full_name, 'visits', v_pat, 'scope', case when v_owner then ' (clinic)' else '' end));
        if app.dispatch(o.id, null, 'whatsapp', d.phone, v_msg, 'vn:' || d.id || ':' || v_today, 'doctor_night') is not null then
          insert into notifications (org_id, member_id, kind, title, body, link) values (o.id, d.id, 'summary', 'Day summary', v_msg, '/app/reports');
          n := n + 1;
        end if;
      end if;
    end loop;

    -- e) other staff (not clinicians). Owners also get the morning plan; everyone non-clinical gets the clinic's visit total, no money.
    for d in select m.*, r.key as role_key, (r.key = 'owner' or 'revenue.view' = any (r.permissions)) as sees_revenue from memberships m join roles r on r.id = m.role_id
        where m.org_id = o.id and m.is_active and not m.is_clinician and coalesce(m.phone, '') <> '' loop
      if d.sees_revenue and coalesce((cfg ->> 'doctor_morning')::boolean, true) and v_hhmm >= coalesce(cfg ->> 'morning_time', '08:00') and v_hhmm < '12:00' then
        select count(*), min(starts_at), max(starts_at) into v_cnt, v_first, v_last from appointments
          where org_id = o.id and status not in ('cancelled', 'no_show') and (starts_at at time zone v_tz)::date = v_today;
        v_msg := case when v_cnt = 0 then app.fill('Good morning {{doctor}} ☀️ No appointments are booked at the clinic today ({{date}}). Have a lovely day!',
                                                   jsonb_build_object('doctor', d.full_name, 'date', to_char(v_today, 'Dy DD Mon')))
          else app.fill(app.template(o.id, 'doctor_morning', 'Good morning {{doctor}} ☀️ Today ({{date}}) you have {{count}} appointment(s). First at {{first}}, last at {{last}}. Have a great day!'),
                 jsonb_build_object('doctor', d.full_name, 'date', to_char(v_today, 'Dy DD Mon'), 'count', v_cnt,
                   'first', to_char(v_first at time zone v_tz, 'HH12:MI AM'), 'last', to_char(v_last at time zone v_tz, 'HH12:MI AM'))) end;
        if app.dispatch(o.id, null, 'whatsapp', d.phone, v_msg, 'pam:' || d.id || ':' || v_today, 'doctor_morning') is not null then
          insert into notifications (org_id, member_id, kind, title, body, link) values (o.id, d.id, 'summary', 'Today''s schedule', v_msg, '/app/calendar');
          n := n + 1;
        end if;
      end if;
      if coalesce((cfg ->> 'doctor_night')::boolean, true) and v_hhmm >= coalesce(cfg ->> 'night_time', '21:00') then
        select count(*) into v_pat from appointments
          where org_id = o.id and status in ('completed', 'checked_in', 'in_progress') and (starts_at at time zone v_tz)::date = v_today;
        v_msg := app.fill(app.template(o.id, 'doctor_night', 'Good night {{doctor}} 🌙 Today''s total visits{{scope}}: {{visits}}. Rest well!'),
                 jsonb_build_object('doctor', d.full_name, 'visits', v_pat, 'scope', ''));
        if app.dispatch(o.id, null, 'whatsapp', d.phone, v_msg, 'vs:' || d.id || ':' || v_today, 'doctor_night') is not null then
          insert into notifications (org_id, member_id, kind, title, body, link) values (o.id, d.id, 'summary', 'Day summary', v_msg, '/app/reports');
          n := n + 1;
        end if;
      end if;
    end loop;
  end loop;
  return jsonb_build_object('sent', n);
end $$;

create or replace function public.ai_clinic_context(p_org uuid, p_clinic uuid default null, p_question text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare tz text; today date; money_ok boolean; clin_ok boolean; words text[]; digits text; o organizations;
begin
  if not (app.is_member(p_org) or app.is_superadmin()) then raise exception 'not a member of this clinic'; end if;
  select * into o from organizations where id = p_org;
  tz := coalesce(nullif(o.settings ->> 'timezone', ''), 'Asia/Kolkata');
  today := (now() at time zone tz)::date;
  money_ok := app.has_perm(p_org, 'revenue.view');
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

-- ═══ 0025_access_and_billing_safety.sql ═══
-- ════════════════════════════════════════════════════════════════════════════
-- 0025 · Data access and billing safety (follows 0024 revenue access).
--   1. Salary and commission move off memberships into member_pay (staff.manage, expenses.manage,
--      revenue.view or reports.financial to read; each member reads their own row).
--   2. Patients no longer read memberships rows: the portal gets doctor names from public.portal_members().
--   3. Money tables are read by permission, not by membership:
--        invoices / invoice_items / payments: billing.manage, revenue.view or reports.financial;
--        billing.view alone (doctors) = only their own bills and the payments on them.
--        expenses / vendor_payments: expenses.manage, expenses.approve, revenue.view or reports.financial.
--      Patients never see draft invoices.
--   4. A treatment-plan item can be on only one live invoice (invoice_items.plan_item_id + guard).
--   5. public_book validates type, duration, time, working hours, doctor and clash, and is rate limited.
-- Idempotent. Deploy the app from the same commit: the app reads salary/commission from member_pay.
-- ════════════════════════════════════════════════════════════════════════════

-- ── helpers ──────────────────────────────────────────────────────────────────
create or replace function app.my_member_ids() returns setof uuid language sql stable security definer set search_path = public as $$
  select id from memberships where user_id = app.uid() and is_active
$$;

create or replace function app.can_see_money(p_org uuid) returns boolean language sql stable security definer set search_path = public as $$
  select app.has_perm(p_org, 'billing.manage') or app.has_perm(p_org, 'revenue.view') or app.has_perm(p_org, 'reports.financial')
$$;

-- ── 1. member_pay ────────────────────────────────────────────────────────────
create table if not exists public.member_pay (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  member_id uuid not null unique references public.memberships(id) on delete cascade,
  salary numeric(12,2),
  commission_pct numeric(5,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists member_pay_org on public.member_pay (org_id);

do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'memberships' and column_name = 'salary') then
    execute $q$ insert into public.member_pay (org_id, member_id, salary, commission_pct)
              select org_id, id, salary, coalesce(commission_pct, 0) from public.memberships
              where salary is not null or coalesce(commission_pct, 0) <> 0
              on conflict (member_id) do update set salary = excluded.salary, commission_pct = excluded.commission_pct $q$;
  elsif exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'memberships' and column_name = 'commission_pct') then
    execute $q$ insert into public.member_pay (org_id, member_id, commission_pct)
              select org_id, id, commission_pct from public.memberships where coalesce(commission_pct, 0) <> 0
              on conflict (member_id) do update set commission_pct = excluded.commission_pct $q$;
  end if;
end $$;
alter table public.memberships drop column if exists salary;
alter table public.memberships drop column if exists commission_pct;

alter table public.member_pay enable row level security;
drop policy if exists "member_pay_read" on public.member_pay;
drop policy if exists "member_pay_insert" on public.member_pay;
drop policy if exists "member_pay_update" on public.member_pay;
drop policy if exists "member_pay_delete" on public.member_pay;
create policy "member_pay_read" on public.member_pay for select using (
  app.has_perm(org_id, 'staff.manage') or app.has_perm(org_id, 'expenses.manage') or app.has_perm(org_id, 'revenue.view')
  or app.has_perm(org_id, 'reports.financial') or member_id in (select app.my_member_ids()));
create policy "member_pay_insert" on public.member_pay for insert with check (app.has_perm(org_id, 'staff.manage'));
create policy "member_pay_update" on public.member_pay for update using (app.has_perm(org_id, 'staff.manage')) with check (app.has_perm(org_id, 'staff.manage'));
create policy "member_pay_delete" on public.member_pay for delete using (app.has_perm(org_id, 'staff.manage'));
drop trigger if exists touch_member_pay on public.member_pay;
create trigger touch_member_pay before update on public.member_pay for each row execute function app.touch();
drop trigger if exists audit_member_pay on public.member_pay;
create trigger audit_member_pay after insert or update or delete on public.member_pay for each row execute function app.audit();
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'member_pay') then
    alter publication supabase_realtime add table public.member_pay;
  end if;
end $$;

-- ── 2. Patients: doctor names through a function, not the memberships table ─
drop policy if exists "portal_members" on public.memberships;
create or replace function public.portal_members(org_id uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'org_id', m.org_id, 'full_name', m.full_name, 'title', m.title,
           'specialization', m.specialization, 'color', m.color, 'is_clinician', m.is_clinician, 'is_active', m.is_active,
           'clinic_ids', m.clinic_ids) order by m.full_name), '[]'::jsonb)
  from memberships m
  where m.org_id = portal_members.org_id
    and (app.is_superadmin() or app.is_member(portal_members.org_id)
         or portal_members.org_id in (select p.org_id from patients p where p.id in (select app.my_patient_ids())))
$$;
revoke execute on function public.portal_members(uuid) from public, anon;
grant execute on function public.portal_members(uuid) to authenticated;

-- ── 3. Money tables: read by permission ──────────────────────────────────────
drop policy if exists "invoices_read" on public.invoices;
create policy "invoices_read" on public.invoices for select using (
  deleted_at is null and (app.can_see_money(org_id)
    or (app.has_perm(org_id, 'billing.view') and doctor_id in (select app.my_member_ids()))));

drop policy if exists "invoice_items_read" on public.invoice_items;
create policy "invoice_items_read" on public.invoice_items for select using (
  app.can_see_money(org_id) or exists (select 1 from invoices i where i.id = invoice_items.invoice_id));

drop policy if exists "payments_read" on public.payments;
create policy "payments_read" on public.payments for select using (
  deleted_at is null and (app.can_see_money(org_id)
    or (app.has_perm(org_id, 'billing.view') and invoice_id in (
          select i.id from invoices i where i.doctor_id in (select app.my_member_ids())))));

drop policy if exists "expenses_read" on public.expenses;
create policy "expenses_read" on public.expenses for select using (
  app.has_perm(org_id, 'expenses.manage') or app.has_perm(org_id, 'expenses.approve')
  or app.has_perm(org_id, 'revenue.view') or app.has_perm(org_id, 'reports.financial'));

drop policy if exists "vendor_payments_read" on public.vendor_payments;
create policy "vendor_payments_read" on public.vendor_payments for select using (
  app.has_perm(org_id, 'expenses.manage') or app.has_perm(org_id, 'expenses.approve')
  or app.has_perm(org_id, 'revenue.view') or app.has_perm(org_id, 'reports.financial'));

-- patients never see drafts
drop policy if exists "portal_invoices" on public.invoices;
create policy "portal_invoices" on public.invoices for select using (
  patient_id in (select app.my_patient_ids()) and deleted_at is null and status <> 'draft');

-- ── 4. A plan item is billed once ────────────────────────────────────────────
alter table public.invoice_items add column if not exists plan_item_id uuid references public.plan_items(id) on delete set null;
create index if not exists invoice_items_plan_item on public.invoice_items (plan_item_id) where plan_item_id is not null;

-- best effort for invoices made from a plan before this migration: match by plan, name and tooth
do $$
declare r record;
begin
  for r in
    select distinct on (pi.id) ii.id as item_id, pi.id as plan_item_id
    from invoices i join invoice_items ii on ii.invoice_id = i.id
    join plan_items pi on pi.plan_id = i.plan_id and pi.name = ii.description and coalesce(pi.tooth, 0) = coalesce(ii.tooth, 0)
    where i.plan_id is not null and i.deleted_at is null and i.status <> 'void' and ii.plan_item_id is null
      and not exists (select 1 from invoice_items x where x.plan_item_id = pi.id)
    order by pi.id, i.issued_on, ii.created_at
  loop
    update invoice_items set plan_item_id = r.plan_item_id where id = r.item_id and plan_item_id is null;
  end loop;
end $$;

create or replace function app.guard_plan_item_billing() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.plan_item_id is null then return new; end if;
  if exists (select 1 from invoice_items ii join invoices i on i.id = ii.invoice_id
             where ii.plan_item_id = new.plan_item_id and ii.id <> new.id and ii.invoice_id <> new.invoice_id
               and i.deleted_at is null and i.status <> 'void') then
    raise exception 'This treatment-plan item is already on another invoice.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists guard_plan_item_billing on public.invoice_items;
create trigger guard_plan_item_billing before insert or update of plan_item_id on public.invoice_items
  for each row execute function app.guard_plan_item_billing();

-- ── 5. Online booking: validation and rate limits ────────────────────────────
create table if not exists public.public_booking_attempts (
  id bigserial primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  phone_digits text not null,
  ip text,
  created_at timestamptz not null default now()
);
create index if not exists public_booking_attempts_phone on public.public_booking_attempts (phone_digits, created_at);
create index if not exists public_booking_attempts_ip on public.public_booking_attempts (ip, created_at);
create index if not exists public_booking_attempts_org on public.public_booking_attempts (org_id, created_at);
alter table public.public_booking_attempts enable row level security;   -- written only by public_book (security definer)

create or replace function public.public_book(org_id uuid, clinic_id uuid, type_id uuid, starts_at timestamptz, duration int, name text, phone text,
  email text default null, notes text default null, doctor_id uuid default null, coupon_code text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare v_pat uuid; v_doc uuid := public_book.doctor_id; v_code text; v_appt uuid; v_token text; v_coupon text; r jsonb;
        v_digits text := right(regexp_replace(coalesce(public_book.phone, ''), '\D', '', 'g'), 10);
        v_name text := btrim(coalesce(public_book.name, ''));
        v_tz text; v_wh jsonb; v_day text; v_local timestamp; v_dur int; v_end timestamptz; v_cfg jsonb; v_days int; v_ip text; v_existing uuid;
begin
  -- who and where
  if length(v_digits) < 10 then raise exception 'Please enter a valid 10-digit mobile number.'; end if;
  if length(v_name) < 1 or length(v_name) > 80 then raise exception 'Please enter your name.'; end if;
  if not exists (select 1 from clinics c where c.id = public_book.clinic_id and c.org_id = public_book.org_id and c.is_active) then raise exception 'invalid clinic'; end if;
  v_cfg := app.feature_cfg(public_book.org_id, 'online_booking');
  if v_cfg is null then raise exception 'Online booking is switched off for this clinic.'; end if;

  -- rate limits (successful bookings are logged below; a failed call rolls back and is not counted)
  v_ip := nullif(btrim(split_part(coalesce(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ''), ',', 1)), '');
  if (select count(*) from public_booking_attempts a where a.phone_digits = v_digits and a.created_at > now() - interval '1 day') >= 5 then
    raise exception 'Too many booking requests from this number today. Please call the clinic.';
  end if;
  if v_ip is not null and (select count(*) from public_booking_attempts a where a.ip = v_ip and a.created_at > now() - interval '1 hour') >= 15 then
    raise exception 'Too many booking requests. Please try again in a while.';
  end if;
  if (select count(*) from public_booking_attempts a where a.org_id = public_book.org_id and a.created_at > now() - interval '1 hour') >= 60 then
    raise exception 'The clinic is receiving many requests right now. Please try again shortly.';
  end if;

  -- what and how long
  if public_book.type_id is not null then
    select t.duration into v_dur from appointment_types t where t.id = public_book.type_id and t.org_id = public_book.org_id and t.is_active;
    if not found then raise exception 'invalid appointment type'; end if;
  end if;
  v_dur := coalesce(v_dur, public_book.duration, 30);
  if v_dur < 5 or v_dur > 240 then raise exception 'invalid duration'; end if;
  v_end := public_book.starts_at + make_interval(mins => v_dur);

  -- when: in the future, within the booking window, inside working hours
  if public_book.starts_at < now() + interval '30 minutes' then raise exception 'That time has passed. Please pick another slot.'; end if;
  v_days := least(greatest(coalesce((v_cfg ->> 'days_ahead')::int, 30), 1), 90);
  if public_book.starts_at > now() + make_interval(days => v_days + 1) then raise exception 'Please pick a date within the next % days.', v_days; end if;
  select c.working_hours, coalesce(o.settings ->> 'timezone', 'Asia/Kolkata') into v_wh, v_tz
    from clinics c join organizations o on o.id = c.org_id where c.id = public_book.clinic_id;
  v_local := public_book.starts_at at time zone v_tz;
  v_day := lower(to_char(v_local, 'dy'));
  if v_wh is null or not coalesce((v_wh -> v_day ->> 'open')::boolean, false)
     or v_local::time < (v_wh -> v_day ->> 'from')::time
     or (v_end at time zone v_tz)::time > (v_wh -> v_day ->> 'to')::time
     or (v_end at time zone v_tz)::date <> v_local::date then
    raise exception 'The clinic is closed at that time. Please pick another slot.';
  end if;

  -- with whom: a named doctor must work at this branch and be free; otherwise pick a free one
  if v_doc is not null then
    if not exists (select 1 from memberships m where m.id = v_doc and m.org_id = public_book.org_id and m.is_clinician and m.is_active
                   and (m.clinic_ids is null or public_book.clinic_id = any (m.clinic_ids))) then
      raise exception 'invalid doctor';
    end if;
    if exists (select 1 from appointments a where a.doctor_id = v_doc and a.status not in ('cancelled', 'no_show')
               and a.starts_at < v_end and a.ends_at > public_book.starts_at) then
      raise exception 'That slot was just taken. Please pick another time.';
    end if;
  else
    select m.id into v_doc from memberships m
      where m.org_id = public_book.org_id and m.is_clinician and m.is_active
        and (m.clinic_ids is null or public_book.clinic_id = any (m.clinic_ids))
        and not exists (select 1 from appointments a where a.doctor_id = m.id and a.status not in ('cancelled', 'no_show')
                        and a.starts_at < v_end and a.ends_at > public_book.starts_at)
      order by (select count(*) from appointments a where a.doctor_id = m.id and a.status not in ('cancelled', 'no_show')
                and (a.starts_at at time zone v_tz)::date = v_local::date), random()
      limit 1;
    if v_doc is null then raise exception 'That slot was just taken. Please pick another time.'; end if;
  end if;

  -- the patient: existing by phone, else a new record
  select p.id into v_pat from patients p where p.org_id = public_book.org_id and right(regexp_replace(p.phone, '\D', '', 'g'), 10) = v_digits
    order by (lower(p.first_name) = lower(split_part(v_name, ' ', 1)))::int desc, p.created_at limit 1;
  if v_pat is not null then
    select a.id, a.confirm_token into v_existing, v_token from appointments a
      where a.patient_id = v_pat and a.starts_at = public_book.starts_at and a.status not in ('cancelled', 'no_show') limit 1;
    if v_existing is not null then
      return jsonb_build_object('appointment', v_existing, 'patient', v_pat, 'token', v_token, 'coupon', null);
    end if;
    if (select count(*) from appointments a where a.patient_id = v_pat and a.status = 'requested' and a.starts_at > now()) >= 3 then
      raise exception 'You already have requests waiting for the clinic to confirm. Please call the clinic.';
    end if;
  else
    insert into org_counters as oc (org_id, kind, value) values (public_book.org_id, 'patient', 1001)
      on conflict (org_id, kind) do update set value = oc.value + 1 returning oc.value::text into v_code;
    v_code := (select coalesce(o.settings ->> 'patient_prefix', 'P-') from organizations o where o.id = public_book.org_id) || v_code;
    insert into patients (org_id, clinic_id, code, first_name, last_name, phone, email, source)
      values (public_book.org_id, public_book.clinic_id, v_code, split_part(v_name, ' ', 1), nullif(substr(v_name, length(split_part(v_name, ' ', 1)) + 2), ''),
              public_book.phone, nullif(left(btrim(coalesce(public_book.email, '')), 120), ''), 'Website')
      returning id into v_pat;
  end if;

  if coalesce(trim(public_book.coupon_code), '') <> '' then
    r := app.check_coupon(public_book.org_id, public_book.coupon_code, v_pat);
    if (r ->> 'ok')::boolean and (r -> 'coupon' ->> 'allow_booking')::boolean then v_coupon := r -> 'coupon' ->> 'code'; end if;
  end if;
  insert into appointments (org_id, clinic_id, patient_id, doctor_id, type_id, starts_at, ends_at, status, source, notes, coupon_code)
    values (public_book.org_id, public_book.clinic_id, v_pat, v_doc, public_book.type_id, public_book.starts_at, v_end, 'requested', 'online',
            left(public_book.notes, 500), v_coupon)
    returning id, confirm_token into v_appt, v_token;
  insert into public_booking_attempts (org_id, phone_digits, ip) values (public_book.org_id, v_digits, v_ip);
  delete from public_booking_attempts a where a.created_at < now() - interval '2 days';
  return jsonb_build_object('appointment', v_appt, 'patient', v_pat, 'token', v_token, 'coupon', v_coupon);
end $$;
grant execute on function public.public_book(uuid, uuid, uuid, timestamptz, int, text, text, text, text, uuid, text) to anon, authenticated;

-- ═══ 0026_ui_fixes.sql ═══
-- 0026 UI fixes (on top of 0025)
--   U4  time_blocks: lunch, leave or a surgery block on the calendar. Online booking skips blocked time.
--   U8  save_diagnoses: the Diagnoses list follows masters.manage, like Medicines (it lives in org_features, which needs settings.manage).
--   U12 patients can read their own treatment plans (not drafts) in the portal.

-- ── U4. Blocked time ─────────────────────────────────────────────────────────
create table if not exists public.time_blocks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  clinic_id uuid references public.clinics(id) on delete cascade,      -- null = every branch
  doctor_id uuid references public.memberships(id) on delete cascade,  -- null = the whole clinic (every doctor)
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text not null default 'Blocked',
  created_by uuid default app.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint time_blocks_range check (ends_at > starts_at)
);
create index if not exists time_blocks_org_time on public.time_blocks (org_id, starts_at);

alter table public.time_blocks enable row level security;
drop policy if exists "time_blocks_read" on public.time_blocks;
drop policy if exists "time_blocks_insert" on public.time_blocks;
drop policy if exists "time_blocks_update" on public.time_blocks;
drop policy if exists "time_blocks_delete" on public.time_blocks;
create policy "time_blocks_read" on public.time_blocks for select using (app.is_member(org_id));
create policy "time_blocks_insert" on public.time_blocks for insert with check (app.has_perm(org_id, 'appointments.manage'));
create policy "time_blocks_update" on public.time_blocks for update using (app.has_perm(org_id, 'appointments.manage')) with check (app.has_perm(org_id, 'appointments.manage'));
create policy "time_blocks_delete" on public.time_blocks for delete using (app.has_perm(org_id, 'appointments.manage'));
drop trigger if exists touch_time_blocks on public.time_blocks;
create trigger touch_time_blocks before update on public.time_blocks for each row execute function app.touch();
drop trigger if exists audit_time_blocks on public.time_blocks;
create trigger audit_time_blocks after insert or update or delete on public.time_blocks for each row execute function app.audit();
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'time_blocks') then
    alter publication supabase_realtime add table public.time_blocks;
  end if;
end $$;

-- true when [p_start, p_end) overlaps a block for this branch: a clinic-wide block, or (with p_doctor) that doctor's block
create or replace function app.time_blocked(p_clinic uuid, p_doctor uuid, p_start timestamptz, p_end timestamptz)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from time_blocks b join clinics c on c.id = p_clinic and c.org_id = b.org_id
    where (b.clinic_id is null or b.clinic_id = p_clinic)
      and (b.doctor_id is null or b.doctor_id = p_doctor)
      and b.starts_at < p_end and b.ends_at > p_start)
$$;

-- minimum notice for online booking: Settings → Online booking → Minimum notice (hours); at least 15 minutes
create or replace function app.booking_notice(p_cfg jsonb) returns interval language sql immutable as $$
  select make_interval(mins => greatest(round(coalesce(nullif(p_cfg ->> 'lead_hours', '')::numeric, 2) * 60)::int, 15))
$$;

-- free online slots: a slot shows when at least one doctor (or the chosen one) is free and not blocked
create or replace function public.public_slots(clinic_id uuid, date date, duration int default 20, doctor_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_wh jsonb; v_day text; v_from time; v_to time; v_tz text;
  t timestamptz; v_end timestamptz; v_slot_end timestamptz; result jsonb := '[]'::jsonb; v_org uuid; v_notice interval; v_days int; v_cfg jsonb;
begin
  select c.working_hours, coalesce(o.settings ->> 'timezone', 'Asia/Kolkata'), c.org_id into v_wh, v_tz, v_org
    from clinics c join organizations o on o.id = c.org_id where c.id = public_slots.clinic_id and c.is_active;
  -- Settings → Online booking: minimum notice (hours) and bookable days ahead
  v_cfg := coalesce(app.feature_cfg(v_org, 'online_booking'), '{}'::jsonb);
  v_notice := app.booking_notice(v_cfg);
  v_days := least(greatest(coalesce((v_cfg ->> 'days_ahead')::int, 30), 1), 90);
  if public_slots.date > (now() at time zone v_tz)::date + v_days then return result; end if;
  v_day := lower(to_char(public_slots.date, 'dy'));
  if v_wh is null or not coalesce((v_wh -> v_day ->> 'open')::boolean, false) then return result; end if;
  v_from := (v_wh -> v_day ->> 'from')::time;
  v_to := (v_wh -> v_day ->> 'to')::time;
  t := (public_slots.date + v_from) at time zone v_tz;
  v_end := (public_slots.date + v_to) at time zone v_tz;
  while t + make_interval(mins => public_slots.duration) <= v_end loop
    v_slot_end := t + make_interval(mins => public_slots.duration);
    if t >= now() + v_notice and exists (
      select 1 from memberships m join clinics c on c.id = public_slots.clinic_id and c.org_id = m.org_id
      where m.is_clinician and m.is_active
        and (m.clinic_ids is null or public_slots.clinic_id = any (m.clinic_ids))
        and (public_slots.doctor_id is null or m.id = public_slots.doctor_id)
        and not exists (select 1 from appointments a where a.doctor_id = m.id and a.status not in ('cancelled', 'no_show')
                        and a.starts_at < v_slot_end and a.ends_at > t)
        and not app.time_blocked(public_slots.clinic_id, m.id, t, v_slot_end)) then
      result := result || jsonb_build_array(t);
    end if;
    t := t + interval '30 minutes';
  end loop;
  return result;
end $$;
grant execute on function public.public_slots(uuid, date, int, uuid) to anon, authenticated;

-- public_book as in 0025, plus: blocked time is refused and never picked
create or replace function public.public_book(org_id uuid, clinic_id uuid, type_id uuid, starts_at timestamptz, duration int, name text, phone text,
  email text default null, notes text default null, doctor_id uuid default null, coupon_code text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare v_pat uuid; v_doc uuid := public_book.doctor_id; v_code text; v_appt uuid; v_token text; v_coupon text; r jsonb;
        v_digits text := right(regexp_replace(coalesce(public_book.phone, ''), '\D', '', 'g'), 10);
        v_name text := btrim(coalesce(public_book.name, ''));
        v_tz text; v_wh jsonb; v_day text; v_local timestamp; v_dur int; v_end timestamptz; v_cfg jsonb; v_days int; v_ip text; v_existing uuid;
begin
  -- who and where
  if length(v_digits) < 10 then raise exception 'Please enter a valid 10-digit mobile number.'; end if;
  if length(v_name) < 1 or length(v_name) > 80 then raise exception 'Please enter your name.'; end if;
  if not exists (select 1 from clinics c where c.id = public_book.clinic_id and c.org_id = public_book.org_id and c.is_active) then raise exception 'invalid clinic'; end if;
  v_cfg := app.feature_cfg(public_book.org_id, 'online_booking');
  if v_cfg is null then raise exception 'Online booking is switched off for this clinic.'; end if;

  -- rate limits (successful bookings are logged below; a failed call rolls back and is not counted)
  v_ip := nullif(btrim(split_part(coalesce(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ''), ',', 1)), '');
  if (select count(*) from public_booking_attempts a where a.phone_digits = v_digits and a.created_at > now() - interval '1 day') >= 5 then
    raise exception 'Too many booking requests from this number today. Please call the clinic.';
  end if;
  if v_ip is not null and (select count(*) from public_booking_attempts a where a.ip = v_ip and a.created_at > now() - interval '1 hour') >= 15 then
    raise exception 'Too many booking requests. Please try again in a while.';
  end if;
  if (select count(*) from public_booking_attempts a where a.org_id = public_book.org_id and a.created_at > now() - interval '1 hour') >= 60 then
    raise exception 'The clinic is receiving many requests right now. Please try again shortly.';
  end if;

  -- what and how long
  if public_book.type_id is not null then
    select t.duration into v_dur from appointment_types t where t.id = public_book.type_id and t.org_id = public_book.org_id and t.is_active;
    if not found then raise exception 'invalid appointment type'; end if;
  end if;
  v_dur := coalesce(v_dur, public_book.duration, 30);
  if v_dur < 5 or v_dur > 240 then raise exception 'invalid duration'; end if;
  v_end := public_book.starts_at + make_interval(mins => v_dur);

  -- when: in the future, within the booking window, inside working hours
  if public_book.starts_at < now() + app.booking_notice(v_cfg) then raise exception 'That time is too soon to book online. Please pick a later slot or call the clinic.'; end if;
  v_days := least(greatest(coalesce((v_cfg ->> 'days_ahead')::int, 30), 1), 90);
  if public_book.starts_at > now() + make_interval(days => v_days + 1) then raise exception 'Please pick a date within the next % days.', v_days; end if;
  select c.working_hours, coalesce(o.settings ->> 'timezone', 'Asia/Kolkata') into v_wh, v_tz
    from clinics c join organizations o on o.id = c.org_id where c.id = public_book.clinic_id;
  v_local := public_book.starts_at at time zone v_tz;
  v_day := lower(to_char(v_local, 'dy'));
  if v_wh is null or not coalesce((v_wh -> v_day ->> 'open')::boolean, false)
     or v_local::time < (v_wh -> v_day ->> 'from')::time
     or (v_end at time zone v_tz)::time > (v_wh -> v_day ->> 'to')::time
     or (v_end at time zone v_tz)::date <> v_local::date then
    raise exception 'The clinic is closed at that time. Please pick another slot.';
  end if;
  if app.time_blocked(public_book.clinic_id, null, public_book.starts_at, v_end) then
    raise exception 'The clinic is closed at that time. Please pick another slot.';
  end if;

  -- with whom: a named doctor must work at this branch and be free; otherwise pick a free one
  if v_doc is not null then
    if not exists (select 1 from memberships m where m.id = v_doc and m.org_id = public_book.org_id and m.is_clinician and m.is_active
                   and (m.clinic_ids is null or public_book.clinic_id = any (m.clinic_ids))) then
      raise exception 'invalid doctor';
    end if;
    if exists (select 1 from appointments a where a.doctor_id = v_doc and a.status not in ('cancelled', 'no_show')
               and a.starts_at < v_end and a.ends_at > public_book.starts_at)
       or app.time_blocked(public_book.clinic_id, v_doc, public_book.starts_at, v_end) then
      raise exception 'That slot was just taken. Please pick another time.';
    end if;
  else
    select m.id into v_doc from memberships m
      where m.org_id = public_book.org_id and m.is_clinician and m.is_active
        and (m.clinic_ids is null or public_book.clinic_id = any (m.clinic_ids))
        and not exists (select 1 from appointments a where a.doctor_id = m.id and a.status not in ('cancelled', 'no_show')
                        and a.starts_at < v_end and a.ends_at > public_book.starts_at)
        and not app.time_blocked(public_book.clinic_id, m.id, public_book.starts_at, v_end)
      order by (select count(*) from appointments a where a.doctor_id = m.id and a.status not in ('cancelled', 'no_show')
                and (a.starts_at at time zone v_tz)::date = v_local::date), random()
      limit 1;
    if v_doc is null then raise exception 'That slot was just taken. Please pick another time.'; end if;
  end if;

  -- the patient: existing by phone, else a new record
  select p.id into v_pat from patients p where p.org_id = public_book.org_id and right(regexp_replace(p.phone, '\D', '', 'g'), 10) = v_digits
    order by (lower(p.first_name) = lower(split_part(v_name, ' ', 1)))::int desc, p.created_at limit 1;
  if v_pat is not null then
    select a.id, a.confirm_token into v_existing, v_token from appointments a
      where a.patient_id = v_pat and a.starts_at = public_book.starts_at and a.status not in ('cancelled', 'no_show') limit 1;
    if v_existing is not null then
      return jsonb_build_object('appointment', v_existing, 'patient', v_pat, 'token', v_token, 'coupon', null);
    end if;
    if (select count(*) from appointments a where a.patient_id = v_pat and a.status = 'requested' and a.starts_at > now()) >= 3 then
      raise exception 'You already have requests waiting for the clinic to confirm. Please call the clinic.';
    end if;
  else
    insert into org_counters as oc (org_id, kind, value) values (public_book.org_id, 'patient', 1001)
      on conflict (org_id, kind) do update set value = oc.value + 1 returning oc.value::text into v_code;
    v_code := (select coalesce(o.settings ->> 'patient_prefix', 'P-') from organizations o where o.id = public_book.org_id) || v_code;
    insert into patients (org_id, clinic_id, code, first_name, last_name, phone, email, source)
      values (public_book.org_id, public_book.clinic_id, v_code, split_part(v_name, ' ', 1), nullif(substr(v_name, length(split_part(v_name, ' ', 1)) + 2), ''),
              public_book.phone, nullif(left(btrim(coalesce(public_book.email, '')), 120), ''), 'Website')
      returning id into v_pat;
  end if;

  if coalesce(trim(public_book.coupon_code), '') <> '' then
    r := app.check_coupon(public_book.org_id, public_book.coupon_code, v_pat);
    if (r ->> 'ok')::boolean and (r -> 'coupon' ->> 'allow_booking')::boolean then v_coupon := r -> 'coupon' ->> 'code'; end if;
  end if;
  insert into appointments (org_id, clinic_id, patient_id, doctor_id, type_id, starts_at, ends_at, status, source, notes, coupon_code)
    values (public_book.org_id, public_book.clinic_id, v_pat, v_doc, public_book.type_id, public_book.starts_at, v_end, 'requested', 'online',
            left(public_book.notes, 500), v_coupon)
    returning id, confirm_token into v_appt, v_token;
  insert into public_booking_attempts (org_id, phone_digits, ip) values (public_book.org_id, v_digits, v_ip);
  delete from public_booking_attempts a where a.created_at < now() - interval '2 days';
  return jsonb_build_object('appointment', v_appt, 'patient', v_pat, 'token', v_token, 'coupon', v_coupon);
end $$;
grant execute on function public.public_book(uuid, uuid, uuid, timestamptz, int, text, text, text, text, uuid, text) to anon, authenticated;

-- ── U8. Diagnoses list: masters.manage, like Medicines ───────────────────────
create or replace function public.save_diagnoses(org_id uuid, diagnoses jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare v_list jsonb;
begin
  if not (app.has_perm(save_diagnoses.org_id, 'masters.manage') or app.is_superadmin()) then raise exception 'not allowed'; end if;
  if jsonb_typeof(save_diagnoses.diagnoses) <> 'array' then raise exception 'diagnoses must be a list'; end if;
  select coalesce(jsonb_agg(left(btrim(x), 120)), '[]'::jsonb) into v_list
    from jsonb_array_elements_text(save_diagnoses.diagnoses) x where btrim(x) <> '';
  if jsonb_array_length(v_list) > 300 then raise exception 'too many diagnoses'; end if;
  insert into org_features as f (org_id, feature_key, enabled, config)
    values (save_diagnoses.org_id, 'prescriptions', true, jsonb_build_object('diagnoses', v_list))
    on conflict (org_id, feature_key) do update set config = coalesce(f.config, '{}'::jsonb) || jsonb_build_object('diagnoses', v_list);
  return v_list;
end $$;
revoke all on function public.save_diagnoses(uuid, jsonb) from public, anon;
grant execute on function public.save_diagnoses(uuid, jsonb) to authenticated;

-- ── U12. Patients see their own treatment plans (not drafts) ─────────────────
drop policy if exists "portal_plans" on public.treatment_plans;
create policy "portal_plans" on public.treatment_plans for select using (patient_id in (select app.my_patient_ids()) and status <> 'draft');
drop policy if exists "portal_plan_items" on public.plan_items;
create policy "portal_plan_items" on public.plan_items for select using (
  plan_id in (select p.id from treatment_plans p where p.patient_id in (select app.my_patient_ids()) and p.status <> 'draft'));

-- ── R2. Attendance (absences feed salary cuts): managers, or a member's own days ──
drop policy if exists "attendance_read" on public.attendance;
create policy "attendance_read" on public.attendance for select using (
  app.has_perm(org_id, 'attendance.manage') or app.has_perm(org_id, 'staff.manage') or app.has_perm(org_id, 'expenses.manage')
  or member_id in (select app.my_member_ids()) or app.is_superadmin());

-- ── Queue: "Reset tokens every day" off = one running token number per branch ──
create or replace function public.next_number(kind text, prefix text default null, clinic_id uuid default null, org_id uuid default null)
returns text language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare v_org uuid := next_number.org_id; v bigint; v_key text := next_number.kind; v_kind text := next_number.kind; v_clinic uuid := next_number.clinic_id;
begin
  if v_org is null and v_clinic is not null then select c.org_id into v_org from clinics c where c.id = v_clinic; end if;
  if v_org is null then  -- older app versions: fall back to the caller's own clinic
    select m.org_id into v_org from memberships m where m.user_id = app.uid() and m.is_active order by m.created_at limit 1;
  end if;
  if v_org is null or not (app.is_member(v_org) or app.is_superadmin()) then raise exception 'You are not part of this clinic'; end if;
  if v_clinic is not null and not exists (select 1 from clinics c where c.id = v_clinic and c.org_id = v_org) then raise exception 'That branch belongs to another clinic'; end if;
  if v_kind = 'token' then
    v_key := 'token:' || v_clinic::text ||
      case when coalesce((app.feature_cfg(v_org, 'queue') ->> 'reset_daily')::boolean, true)
           then ':' || to_char(now() at time zone 'Asia/Kolkata', 'YYYYMMDD') else '' end;
  end if;
  insert into org_counters as oc (org_id, kind, value)
    values (v_org, v_key, case when v_kind in ('invoice', 'patient') then 1001 else 1 end)
    on conflict (org_id, kind) do update set value = oc.value + 1
    returning oc.value into v;
  return case when v_kind = 'token' then v::text else coalesce(next_number.prefix, '') || v::text end;
end $$;
grant execute on function public.next_number(text, text, uuid, uuid) to authenticated;

-- ── Expenses: "Needs approval above (₹)". Larger spends stay Pending until someone with expenses.approve
--    approves them. Salary payouts (member_id set) are pre-agreed and skip this. ──
create or replace function app.guard_expense_approval() returns trigger language plpgsql security definer set search_path = public as $$
declare v_limit numeric;
begin
  if new.member_id is not null or new.status not in ('approved', 'paid') then return new; end if;
  if tg_op = 'UPDATE' and old.status = new.status and old.amount >= new.amount then return new; end if;
  v_limit := nullif(app.feature_cfg(new.org_id, 'expenses') ->> 'approval_above', '')::numeric;
  if v_limit is null then v_limit := 5000; end if;
  if new.amount > v_limit and not (app.has_perm(new.org_id, 'expenses.approve') or app.is_superadmin()) then
    raise exception 'Expenses above ₹% need approval. Save it as Pending and the owner can approve it.', to_char(v_limit, 'FM99,99,99,990');
  end if;
  return new;
end $$;
drop trigger if exists guard_expense_approval on public.expenses;
create trigger guard_expense_approval before insert or update on public.expenses for each row execute function app.guard_expense_approval();

-- ── Patient portal: "Show X-rays & documents". Patients see their own files only when the clinic turns it on ──
drop policy if exists "portal_documents" on public.patient_documents;
create policy "portal_documents" on public.patient_documents for select using (
  patient_id in (select app.my_patient_ids())
  and coalesce((app.feature_cfg(org_id, 'patient_portal') ->> 'show_documents')::boolean, false));
do $$ begin
  if to_regclass('storage.objects') is not null then
    drop policy if exists "patient_files_portal_read" on storage.objects;
    -- files live at <org>/<patient>/<file>
    create policy "patient_files_portal_read" on storage.objects for select using (
      bucket_id = 'patient-files'
      and (storage.foldername(name))[2] in (select id::text from app.my_patient_ids() id)
      and coalesce((app.feature_cfg((storage.foldername(name))[1]::uuid, 'patient_portal') ->> 'show_documents')::boolean, false));
  end if;
end $$;

-- ── P1. Self check-in by QR at reception (/checkin/<clinic id>) ───────────────
-- The patient types their mobile (and name if new). Today's booking at this branch is checked in, or a walk-in is
-- created with the least busy doctor. Returns the token and a link token for the health declaration.
-- Nothing about the stored record (name, history) is echoed back. Rate limited like public_book.
create or replace function public.public_checkin_info(clinic_id uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('clinic', c.name, 'org', o.name, 'logo_url', o.logo_url, 'phone', c.phone,
    'enabled', coalesce((app.feature_cfg(o.id, 'queue') ->> 'self_checkin')::boolean, true) and app.feature_cfg(o.id, 'queue') is not null)
  from clinics c join organizations o on o.id = c.org_id where c.id = public_checkin_info.clinic_id and c.is_active
$$;
grant execute on function public.public_checkin_info(uuid) to anon, authenticated;

create or replace function public.public_self_checkin(clinic_id uuid, phone text, name text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare v_org uuid; v_tz text; v_cfg jsonb; v_pat uuid; v_appt appointments; v_doc uuid; v_code text; v_token bigint; v_key text; v_ip text;
        v_digits text := right(regexp_replace(coalesce(public_self_checkin.phone, ''), '\D', '', 'g'), 10);
        v_name text := btrim(coalesce(public_self_checkin.name, '')); v_today date; v_decl boolean;
begin
  select c.org_id, coalesce(o.settings ->> 'timezone', 'Asia/Kolkata') into v_org, v_tz
    from clinics c join organizations o on o.id = c.org_id where c.id = public_self_checkin.clinic_id and c.is_active;
  if v_org is null then raise exception 'This check-in code is not valid.'; end if;
  v_cfg := app.feature_cfg(v_org, 'queue');
  if v_cfg is null or not coalesce((v_cfg ->> 'self_checkin')::boolean, true) then raise exception 'Self check-in is switched off. Please check in at the desk.'; end if;
  if length(v_digits) < 10 then raise exception 'Please enter a valid 10-digit mobile number.'; end if;
  if length(v_name) > 80 then raise exception 'Please enter a shorter name.'; end if;

  v_ip := nullif(btrim(split_part(coalesce(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ''), ',', 1)), '');
  if (select count(*) from public_booking_attempts a where a.phone_digits = v_digits and a.created_at > now() - interval '1 day') >= 5
     or (v_ip is not null and (select count(*) from public_booking_attempts a where a.ip = v_ip and a.created_at > now() - interval '1 hour') >= 15) then
    raise exception 'Too many tries. Please check in at the desk.';
  end if;

  v_today := (now() at time zone v_tz)::date;
  select p.id into v_pat from patients p where p.org_id = v_org and right(regexp_replace(p.phone, '\D', '', 'g'), 10) = v_digits
    order by (v_name <> '' and lower(p.first_name) = lower(split_part(v_name, ' ', 1)))::int desc, p.created_at limit 1;
  if v_pat is not null then
    select * into v_appt from appointments a where a.patient_id = v_pat and a.clinic_id = public_self_checkin.clinic_id
      and (a.starts_at at time zone v_tz)::date = v_today and a.status in ('requested', 'scheduled', 'confirmed', 'checked_in', 'in_progress')
      order by (a.status in ('checked_in', 'in_progress'))::int desc, a.starts_at limit 1;
  end if;

  if v_appt.id is not null and v_appt.status in ('checked_in', 'in_progress') then
    return jsonb_build_object('token', v_appt.token_no, 'link', v_appt.confirm_token, 'already', true,
      'declaration', false);
  end if;

  if v_appt.id is null then
    if v_pat is null then
      if length(v_name) < 2 then return jsonb_build_object('need_name', true); end if;
      insert into org_counters as oc (org_id, kind, value) values (v_org, 'patient', 1001)
        on conflict (org_id, kind) do update set value = oc.value + 1 returning oc.value::text into v_code;
      v_code := (select coalesce(o.settings ->> 'patient_prefix', 'P-') from organizations o where o.id = v_org) || v_code;
      insert into patients (org_id, clinic_id, code, first_name, last_name, phone, source)
        values (v_org, public_self_checkin.clinic_id, v_code, split_part(v_name, ' ', 1), nullif(substr(v_name, length(split_part(v_name, ' ', 1)) + 2), ''),
                public_self_checkin.phone, 'Self check-in')
        returning id into v_pat;
    end if;
    select m.id into v_doc from memberships m
      where m.org_id = v_org and m.is_clinician and m.is_active and (m.clinic_ids is null or public_self_checkin.clinic_id = any (m.clinic_ids))
        and not app.time_blocked(public_self_checkin.clinic_id, m.id, now(), now() + interval '15 minutes')
      order by (select count(*) from appointments a where a.doctor_id = m.id and a.status in ('checked_in', 'in_progress')), random()
      limit 1;
    if v_doc is null then raise exception 'No doctor is available right now. Please check in at the desk.'; end if;
    insert into appointments (org_id, clinic_id, patient_id, doctor_id, starts_at, ends_at, status, source, notes)
      values (v_org, public_self_checkin.clinic_id, v_pat, v_doc, date_trunc('minute', now()), date_trunc('minute', now()) + interval '15 minutes', 'scheduled', 'walk_in', 'Self check-in')
      returning * into v_appt;
  end if;

  -- token: same counter as the desk (next_number), honouring "Reset tokens every day"
  v_key := 'token:' || public_self_checkin.clinic_id::text ||
    case when coalesce((v_cfg ->> 'reset_daily')::boolean, true) then ':' || to_char(now() at time zone 'Asia/Kolkata', 'YYYYMMDD') else '' end;
  insert into org_counters as oc (org_id, kind, value) values (v_org, v_key, 1)
    on conflict (org_id, kind) do update set value = oc.value + 1 returning oc.value into v_token;
  update appointments set status = 'checked_in', token_no = v_token where id = v_appt.id;
  insert into public_booking_attempts (org_id, phone_digits, ip) values (v_org, v_digits, v_ip);

  v_decl := coalesce((app.feature_cfg(v_org, 'consents') ->> 'declaration_at_checkin')::boolean, true) and app.feature_cfg(v_org, 'consents') is not null
    and exists (select 1 from consent_templates t where t.org_id = v_org and t.kind = 'declaration' and t.is_active)
    and not exists (select 1 from signed_consents s where s.patient_id = v_appt.patient_id and s.signed_at > now() - interval '12 hours');
  return jsonb_build_object('token', v_token, 'link', v_appt.confirm_token, 'already', false, 'declaration', v_decl);
end $$;
grant execute on function public.public_self_checkin(uuid, text, text) to anon, authenticated;

-- ═══ 0027_online_payments.sql ═══
-- ════════════════════════════════════════════════════════════════════════════
-- 0027 · Online payment links (Razorpay, Cashfree, Stripe)
--   Keys live in integrations (kind 'payments': provider, key_id, key_secret, webhook_secret). That table is readable
--   only by settings.manage; the Edge Functions read it with the service role, so secrets never reach other staff or patients.
--   Flow: staff (invoice menu, dues reminder) or the patient (Pay online on the public invoice page) →
--         Edge Function payment-link → payment_link_prepare (who may ask, how much) → provider → link kept on the invoice.
--         Provider → Edge Function payment-webhook (signature checked) → payment_online_received → payment row + recalc.
-- ════════════════════════════════════════════════════════════════════════════

alter table public.invoices add column if not exists pay_link text;
alter table public.invoices add column if not exists pay_link_id text;
alter table public.invoices add column if not exists pay_link_amount numeric(12,2);
alter table public.invoices add column if not exists pay_link_at timestamptz;

-- Who may ask for a link and for how much. By invoice id: staff who bill or message patients. By share token: anyone holding
-- the invoice link (the patient). Returns what the Edge Function needs; never the keys.
create or replace function public.payment_link_prepare(p_invoice uuid default null, p_token text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare inv invoices%rowtype; v_cfg jsonb; v_name text; v_phone text; v_clinic text;
begin
  if p_invoice is not null then
    select * into inv from invoices where id = p_invoice and deleted_at is null;
    if inv.id is null or not (app.has_perm(inv.org_id, 'billing.manage') or app.has_perm(inv.org_id, 'comms.send')) then raise exception 'not allowed'; end if;
  elsif coalesce(p_token, '') <> '' then
    select * into inv from invoices where share_token = p_token and deleted_at is null;
    if inv.id is null then raise exception 'Invoice not found'; end if;
  else raise exception 'Invoice not found';
  end if;
  v_cfg := app.feature_cfg(inv.org_id, 'online_payments');
  if v_cfg is null then raise exception 'Online payments are switched off for this clinic'; end if;
  if inv.status not in ('issued', 'partial') or inv.balance <= 0 then raise exception 'Nothing is due on this invoice'; end if;
  select trim(p.first_name || ' ' || coalesce(p.last_name, '')), p.phone into v_name, v_phone from patients p where p.id = inv.patient_id;
  select o.name into v_clinic from organizations o where o.id = inv.org_id;
  return jsonb_build_object('org_id', inv.org_id, 'invoice_id', inv.id, 'number', inv.number, 'amount', inv.balance,
    'patient_name', v_name, 'phone', v_phone, 'clinic', v_clinic, 'return_url', app.app_url(inv.org_id) || '/d/invoice/' || inv.share_token,
    'existing', case when inv.pay_link is not null and inv.pay_link_amount = inv.balance then
      jsonb_build_object('url', inv.pay_link, 'at', inv.pay_link_at) end);
end $$;
grant execute on function public.payment_link_prepare(uuid, text) to anon, authenticated;

-- Called only by the webhook (service role) after the provider's signature is checked. Safe to repeat: one row per reference.
create or replace function public.payment_online_received(p_org uuid, p_invoice uuid, p_amount numeric, p_reference text, p_provider text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare inv invoices%rowtype; v_id uuid; v_tz text;
begin
  select * into inv from invoices where id = p_invoice and org_id = p_org;
  if inv.id is null then raise exception 'invoice not found'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'bad amount'; end if;
  select id into v_id from payments where invoice_id = inv.id and reference = p_reference and deleted_at is null;
  if v_id is not null then return jsonb_build_object('id', v_id, 'duplicate', true); end if;
  select coalesce(nullif(settings ->> 'timezone', ''), 'Asia/Kolkata') into v_tz from organizations where id = p_org;
  insert into payments (org_id, clinic_id, patient_id, invoice_id, amount, method, kind, reference, received_on, notes)
  values (inv.org_id, inv.clinic_id, inv.patient_id, inv.id, p_amount, 'online', 'payment', p_reference, (now() at time zone v_tz)::date, 'Paid online via ' || p_provider)
  returning id into v_id;
  perform app.recalc_invoice(inv.id);
  update invoices set pay_link = null, pay_link_id = null, pay_link_amount = null, pay_link_at = null where id = inv.id;
  insert into notifications (org_id, clinic_id, kind, title, body, link)
  values (inv.org_id, inv.clinic_id, 'payment', 'Paid online · ' || inv.number, '₹' || to_char(p_amount, 'FM99,99,99,990.00') || ' received via ' || p_provider, '/app/billing/' || inv.id);
  return jsonb_build_object('id', v_id, 'duplicate', false);
end $$;
revoke all on function public.payment_online_received(uuid, uuid, numeric, text, text) from public, anon, authenticated;

-- Settings → Online payments: save keys without sending the secrets back. Blank secret = keep the saved one.
create or replace function public.save_payment_keys(p_org uuid, p_provider text, p_key_id text, p_key_secret text default null, p_webhook_secret text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_old jsonb; v_new jsonb;
begin
  if not (app.has_perm(p_org, 'settings.manage') or app.is_superadmin()) then raise exception 'not allowed'; end if;
  if p_provider not in ('razorpay', 'cashfree', 'stripe') then raise exception 'Choose Razorpay, Cashfree or Stripe'; end if;
  select config into v_old from integrations where org_id = p_org and kind = 'payments';
  v_new := jsonb_build_object('provider', p_provider, 'key_id', btrim(coalesce(p_key_id, '')),
    'key_secret', coalesce(nullif(btrim(p_key_secret), ''), v_old ->> 'key_secret', ''),
    'webhook_secret', coalesce(nullif(btrim(p_webhook_secret), ''), v_old ->> 'webhook_secret', ''));
  insert into integrations (org_id, kind, config) values (p_org, 'payments', v_new)
  on conflict (org_id, kind) do update set config = excluded.config, updated_at = now();
  return payment_keys_status(p_org);
end $$;

-- What the settings screen may show: which keys are set, never the secrets themselves.
create or replace function public.payment_keys_status(p_org uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c jsonb;
begin
  if not (app.has_perm(p_org, 'settings.manage') or app.is_superadmin()) then raise exception 'not allowed'; end if;
  select config into c from integrations where org_id = p_org and kind = 'payments';
  return jsonb_build_object('provider', coalesce(c ->> 'provider', 'razorpay'), 'key_id', coalesce(c ->> 'key_id', ''),
    'has_secret', coalesce(c ->> 'key_secret', '') <> '', 'has_webhook_secret', coalesce(c ->> 'webhook_secret', '') <> '');
end $$;
grant execute on function public.save_payment_keys(uuid, text, text, text, text), public.payment_keys_status(uuid) to authenticated;

-- The shared invoice page shows "Pay online" when the clinic has online payments on (same body as 0021 plus pay_online).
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
    'billing', app.feature_cfg(v_org, 'billing'), 'rx_cfg', app.feature_cfg(v_org, 'prescriptions'),
    'pay_online', app.feature_cfg(v_org, 'online_payments') is not null) || extra;
end $$;

-- ═══ 0028_medical_alerts.sql ═══
-- ════════════════════════════════════════════════════════════════════════════
-- 0028 · Medical alerts on the printed prescription
--   The prescription print shows a "Medical alert" line (blood thinner, diabetes, high BP, heart condition, pregnancy)
--   worked out in the app from the patient's conditions and regular medicines, so the shared document needs those two
--   fields. Same body as 0027 otherwise. The link only ever shows the patient their own record.
-- ════════════════════════════════════════════════════════════════════════════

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
    'patient', (select jsonb_build_object('id', p.id, 'code', p.code, 'first_name', p.first_name, 'last_name', p.last_name, 'gender', p.gender, 'dob', p.dob, 'phone', p.phone, 'allergies', p.allergies,
                                         'medical_conditions', p.medical_conditions, 'medications', p.medications) from patients p where p.id = v_patient),
    'doctor', (select jsonb_build_object('id', m.id, 'full_name', m.full_name, 'title', m.title, 'specialization', m.specialization, 'qualifications', m.qualifications,
                                         'registration_no', m.registration_no, 'signature_url', m.signature_url, 'phone', m.phone) from memberships m where m.id = v_doctor),
    'billing', app.feature_cfg(v_org, 'billing'), 'rx_cfg', app.feature_cfg(v_org, 'prescriptions'),
    'pay_online', app.feature_cfg(v_org, 'online_payments') is not null) || extra;
end $$;

-- Online payments are switched on or off per clinic by DentoSys HQ (super admin) only, not by the clinic.
-- Direct database sessions and the service role (no user JWT) are not blocked.
-- The clinic owner still enters their own payment keys once it is on (Settings → Online payments).
create or replace function app.guard_hq_features() returns trigger language plpgsql security definer set search_path = public as $$
declare v_role text := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role';
begin
  if new.feature_key not in ('online_payments') then return new; end if;
  if not (case when tg_op = 'INSERT' then new.enabled else new.enabled is distinct from old.enabled end) then return new; end if;
  if v_role is null or v_role in ('service_role', 'supabase_admin') then return new; end if;   -- direct DB session / server
  if app.is_superadmin() then return new; end if;
  raise exception 'Online payments are switched on by DentoSys. Please contact DentoSys support.';
end $$;
drop trigger if exists guard_hq_features on public.org_features;
create trigger guard_hq_features before insert or update on public.org_features for each row execute function app.guard_hq_features();

-- ═══ 0029_clinical_and_privacy.sql ═══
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

-- ═══ 0030_role_access.sql ═══
-- 0030 role access: doctors get the queue (they see only their own patients there and can call the next one to the chair),
-- Accounts can send messages (payment reminders from the dues list). Adds the permission to every clinic's doctor and
-- accountant role and leaves the rest of each role as it is. Safe to run more than once.
update public.roles set permissions = array_append(permissions, 'queue.manage'), updated_at = now()
 where key = 'doctor' and not ('queue.manage' = any(permissions));
update public.roles set permissions = array_append(permissions, 'comms.send'), updated_at = now()
 where key = 'accountant' and not ('comms.send' = any(permissions));

-- ═══ 0031_clinic_website.sql ═══
-- 0031 clinic website: a public, Google-readable page per clinic at dentosys.in/clinic/<slug> (one page per branch when a
-- clinic has several, /clinic/<slug>/<branch>), served as plain HTML by the Netlify Edge Function `clinic-page` and listed
-- in /sitemap-clinics.xml. Content lives in the `clinic_page` feature config; the page only shows once the clinic publishes it.

-- Branch details that local search needs (area, PIN code, state, Google Maps link).
alter table public.clinics add column if not exists locality text;
alter table public.clinics add column if not exists pincode text;
alter table public.clinics add column if not exists state text;
alter table public.clinics add column if not exists map_url text;

-- URL-safe branch name: "Sunrise — MG Road" → "sunrise-mg-road"
create or replace function app.slugify(p text) returns text language sql immutable as $$
  select coalesce(nullif(trim(both '-' from regexp_replace(lower(coalesce(p, '')), '[^a-z0-9]+', '-', 'g')), ''), 'branch')
$$;

-- Public photos for the clinic page (anyone can view; staff with settings.manage add or remove them).
insert into storage.buckets (id, name, public) values ('site-media', 'site-media', true) on conflict (id) do nothing;
drop policy if exists "site_media_read" on storage.objects;
create policy "site_media_read" on storage.objects for select using (bucket_id = 'site-media');
drop policy if exists "site_media_write" on storage.objects;
create policy "site_media_write" on storage.objects for insert with check (bucket_id = 'site-media' and app.has_perm((storage.foldername(name))[1]::uuid, 'settings.manage'));
drop policy if exists "site_media_update" on storage.objects;
create policy "site_media_update" on storage.objects for update using (bucket_id = 'site-media' and app.has_perm((storage.foldername(name))[1]::uuid, 'settings.manage'));
drop policy if exists "site_media_delete" on storage.objects;
create policy "site_media_delete" on storage.objects for delete using (bucket_id = 'site-media' and app.has_perm((storage.foldername(name))[1]::uuid, 'settings.manage'));

-- Everything the public page shows, and nothing else. Null when the clinic is unknown, inactive or has not published.
create or replace function public.clinic_site(p_slug text) returns jsonb language sql stable security definer set search_path = public as $$
  select case when o.id is null then null else jsonb_build_object(
    'org', jsonb_build_object('name', o.name, 'slug', o.slug, 'logo_url', o.logo_url, 'accent', o.settings #>> '{brand,accent}'),
    'site', (select f.config - 'published' from org_features f where f.org_id = o.id and f.feature_key = 'clinic_page'),
    'clinics', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'slug', app.slugify(c.name), 'name', c.name, 'city', c.city, 'address', c.address,
        'locality', c.locality, 'pincode', c.pincode, 'state', c.state, 'map_url', c.map_url, 'phone', c.phone, 'email', c.email, 'working_hours', c.working_hours) order by c.created_at)
      from clinics c where c.org_id = o.id and c.is_active), '[]'),
    'doctors', coalesce((select jsonb_agg(jsonb_build_object('name', m.full_name, 'title', m.title, 'specialization', m.specialization,
        'qualifications', m.qualifications, 'visiting', m.is_visiting, 'clinic_ids', m.clinic_ids) order by m.is_visiting, m.created_at)
      from memberships m join roles r on r.id = m.role_id
      where m.org_id = o.id and m.is_active and m.is_clinician and coalesce(m.full_name, '') <> '' and (r.key = 'owner' or 'clinical.edit' = any (r.permissions))), '[]'),
    'booking', exists (select 1 from org_features f where f.org_id = o.id and f.feature_key = 'online_booking' and f.enabled),
    'privacy', exists (select 1 from org_features f where f.org_id = o.id and f.feature_key = 'privacy' and f.enabled),
    'review_url', (select f.config ->> 'review_url' from org_features f where f.org_id = o.id and f.feature_key = 'reviews'),
    'updated_at', greatest(o.updated_at, (select max(f.updated_at) from org_features f where f.org_id = o.id and f.feature_key = 'clinic_page'))
  ) end
  from organizations o
  where o.slug = lower(p_slug) and o.status in ('trial', 'active')
    and exists (select 1 from org_features f where f.org_id = o.id and f.feature_key = 'clinic_page' and f.enabled and coalesce((f.config ->> 'published')::boolean, false))
$$;

-- Every published clinic page, for the sitemap Google reads.
create or replace function public.clinic_sitemap() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('slug', o.slug, 'updated_at', greatest(o.updated_at, f.updated_at),
      'branches', (select coalesce(jsonb_agg(app.slugify(c.name) order by c.created_at), '[]') from clinics c where c.org_id = o.id and c.is_active)) order by o.slug), '[]')
  from organizations o join org_features f on f.org_id = o.id and f.feature_key = 'clinic_page' and f.enabled and coalesce((f.config ->> 'published')::boolean, false)
  where o.status in ('trial', 'active')
$$;

grant execute on function public.clinic_site(text) to anon, authenticated;
grant execute on function public.clinic_sitemap() to anon, authenticated;

-- ═══ 0032_calendar_doctors_only.sql ═══
-- 0032 calendar shows only people who treat patients. "Sees patients" (memberships.is_clinician) now needs a role that can
-- write clinical notes (clinical.edit) or the owner role, so front desk, accounts and assistants never appear as doctor
-- columns, in doctor pickers or on the booking page. Fixes existing rows (the invite form used to leave it on when the
-- role was changed) and keeps it right from now on.
create or replace function app.clinician_needs_clinical_role() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.is_clinician and not exists (select 1 from roles r where r.id = new.role_id and (r.key = 'owner' or 'clinical.edit' = any (r.permissions))) then
    new.is_clinician := false;
  end if;
  return new;
end $$;
drop trigger if exists clinician_needs_clinical_role on public.memberships;
create trigger clinician_needs_clinical_role before insert or update of is_clinician, role_id on public.memberships
  for each row execute function app.clinician_needs_clinical_role();

update public.memberships m set is_clinician = false, updated_at = now()
 where m.is_clinician and not exists (select 1 from roles r where r.id = m.role_id and (r.key = 'owner' or 'clinical.edit' = any (r.permissions)));
