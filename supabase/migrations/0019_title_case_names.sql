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
