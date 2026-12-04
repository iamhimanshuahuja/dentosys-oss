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
