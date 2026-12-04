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
