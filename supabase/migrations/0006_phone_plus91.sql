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
