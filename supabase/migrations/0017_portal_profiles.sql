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
