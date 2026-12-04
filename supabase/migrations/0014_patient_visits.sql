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
