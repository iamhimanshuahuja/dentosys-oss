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
