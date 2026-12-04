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
