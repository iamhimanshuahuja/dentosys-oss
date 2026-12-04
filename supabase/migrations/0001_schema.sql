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
