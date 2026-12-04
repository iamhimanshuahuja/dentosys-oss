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
