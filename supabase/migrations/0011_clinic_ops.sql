-- ════════════════════════════════════════════════════════════════════════════
-- DentoSys v2 — 0011: clinic operations batch.
--   1. Fixes: message_delivery for super admin (View & edit); patients.balance kept in sync with invoices
--   2. Invoices: percent discount + coupon reference
--   3. Self-declaration: medical questions + consent (default bilingual form in every clinic, at least one kept),
--      answers saved with timestamp at check-in / after online booking (public link by confirm token)
--   4. Follow-ups: scheduled WhatsApp follow-ups per patient, sent by pg_cron (app.run_follow_ups)
--   5. Coupons: codes (% / ₹ / free service), excluded services, patient targeting, booking + invoice redemption
--   6. Vendors: expenses linked to suppliers, vendor payments covering several bills
--   7. Staff: monthly salary (paid as an expense) and daily attendance
-- Idempotent.
-- ════════════════════════════════════════════════════════════════════════════

-- ── 1. Fixes ────────────────────────────────────────────────────────────────
create or replace function public.message_delivery(id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare m message_logs; r record;
begin
  select * into m from message_logs where message_logs.id = message_delivery.id;
  if m.id is null or not (app.is_member(m.org_id) or app.is_superadmin()) then raise exception 'not found'; end if;
  if m.provider_id is not null and to_regclass('net._http_response') is not null then
    execute 'select status_code, left(content::text, 400) as content, error_msg from net._http_response where id = $1' into r using m.provider_id::bigint;
    if r is not null and r.status_code is not null then
      update message_logs set status = case when r.status_code between 200 and 299 then 'delivered' else 'failed' end,
        error = case when r.status_code between 200 and 299 then null else 'HTTP ' || r.status_code || ': ' || coalesce(r.content, r.error_msg, '') end
      where message_logs.id = m.id;
      return jsonb_build_object('status', case when r.status_code between 200 and 299 then 'delivered' else 'failed' end, 'http', r.status_code, 'response', r.content);
    elsif r is not null and r.error_msg is not null then
      update message_logs set status = 'failed', error = r.error_msg where message_logs.id = m.id;
      return jsonb_build_object('status', 'failed', 'error', r.error_msg);
    end if;
  end if;
  return jsonb_build_object('status', m.status, 'error', m.error);
end $$;

-- patients.balance = what the patient owes on issued / part-paid invoices
create or replace function app.sync_patient_balance() returns trigger language plpgsql security definer set search_path = public as $$
declare v_ids uuid[];
begin
  v_ids := array_remove(array[case when tg_op <> 'INSERT' then old.patient_id end, case when tg_op <> 'DELETE' then new.patient_id end], null);
  update patients p set balance = coalesce((select sum(i.balance) from invoices i where i.patient_id = p.id and i.status in ('issued', 'partial')), 0)
    where p.id = any (v_ids);
  return null;
end $$;
drop trigger if exists sync_patient_balance on public.invoices;
create trigger sync_patient_balance after insert or update of balance, status, patient_id or delete on public.invoices
  for each row execute function app.sync_patient_balance();
update patients p set balance = coalesce((select sum(i.balance) from invoices i where i.patient_id = p.id and i.status in ('issued', 'partial')), 0)
  where p.balance is distinct from coalesce((select sum(i.balance) from invoices i where i.patient_id = p.id and i.status in ('issued', 'partial')), 0);

-- ── 2. Invoices ─────────────────────────────────────────────────────────────
alter table public.invoices add column if not exists discount_pct numeric(5,2);
alter table public.invoices add column if not exists coupon_code text;

-- ── 3. Self-declaration (medical questions + consent) ───────────────────────
alter table public.consent_templates add column if not exists kind text not null default 'consent';
alter table public.consent_templates add column if not exists questions jsonb not null default '[]'::jsonb;
alter table public.consent_templates add column if not exists is_default boolean not null default false;
alter table public.signed_consents add column if not exists answers jsonb not null default '{}'::jsonb;
alter table public.signed_consents add column if not exists source text not null default 'manual';
alter table public.signed_consents add column if not exists appointment_id uuid references public.appointments(id) on delete set null;
alter table public.signed_consents add column if not exists agreed boolean not null default true;
alter table public.signed_consents add column if not exists filled_by text;
alter table public.signed_consents alter column signature drop not null;
create index if not exists signed_consents_patient on public.signed_consents (patient_id, signed_at desc);

create or replace function app.default_declaration() returns jsonb language sql immutable as $$
  select jsonb_build_object(
    'name', 'Self declaration / स्व-घोषणा',
    'body', 'I, the undersigned, hereby give consent to undergo any type of operation, procedure, treatment or investigation, under any kind of anaesthesia or medication, for myself / my ward at my own risk and responsibility. The prognosis, risks involved and possible complications have been explained to me in my mother tongue and I have understood everything completely.' || chr(10) || chr(10) ||
            'मैं, अधोहस्ताक्षरी, अपने / अपने आश्रित के लिए किसी भी प्रकार के ऑपरेशन, प्रक्रिया, उपचार या जाँच, किसी भी प्रकार के एनेस्थीसिया या दवा के साथ, अपने जोखिम और ज़िम्मेदारी पर करवाने की सहमति देता / देती हूँ। उपचार के परिणाम, जोखिम और संभावित जटिलताएँ मुझे मेरी मातृभाषा में समझा दी गई हैं और मैंने सब कुछ पूरी तरह समझ लिया है।',
    'questions', '[
      {"id":"medication","en":"Are you taking any medication?","hi":"क्या आपकी कोई दवा चल रही है?","type":"yesno_detail"},
      {"id":"long_illness","en":"Have you had any long-term illness?","hi":"क्या आपको लम्बे समय तक कोई बीमारी रही है?","type":"yesno_detail"},
      {"id":"allergy","en":"Are you allergic to any medicine?","hi":"क्या आपको किसी दवा से एलर्जी है?","type":"yesno_detail"},
      {"id":"dental_problem","en":"Have you ever had any problems with dental treatment in the past?","hi":"पहले कभी दाँत का इलाज करवाते समय कोई परेशानी हुई?","type":"yesno_detail"},
      {"id":"bp_heart","en":"Have you ever had high blood pressure or any heart problem?","hi":"कभी हाई ब्लड प्रेशर या कोई दिल की परेशानी हुई?","type":"yesno_detail"},
      {"id":"diabetes","en":"Have you ever had any sugar / diabetes issues?","hi":"कभी शुगर / डायबिटीज़ की कोई समस्या रही है?","type":"yesno_detail"},
      {"id":"last_check","en":"How long ago did you get your blood pressure and sugar checked?","hi":"कितना वक़्त पहले ख़ून, बीपी व ब्लड शुगर की जाँच करवाई है?","type":"text"},
      {"id":"notes","en":"Any notes to keep in mind during your treatment","hi":"आपका इलाज करते समय कोई ध्यान रखने योग्य टिप्पणी","type":"text"}
    ]'::jsonb)
$$;

create or replace function app.seed_default_declaration(p_org uuid) returns void language plpgsql security definer set search_path = public as $$
declare d jsonb := app.default_declaration();
begin
  if not exists (select 1 from consent_templates where org_id = p_org and kind = 'declaration') then
    insert into consent_templates (org_id, name, body, is_active, kind, questions, is_default)
      values (p_org, d ->> 'name', d ->> 'body', true, 'declaration', d -> 'questions', true);
  end if;
end $$;
create or replace function app.seed_default_declaration_trg() returns trigger language plpgsql security definer set search_path = public as $$
begin perform app.seed_default_declaration(new.id); return null; end $$;
drop trigger if exists seed_default_declaration on public.organizations;
create trigger seed_default_declaration after insert on public.organizations for each row execute function app.seed_default_declaration_trg();
do $$ declare o record; begin for o in select id from organizations loop perform app.seed_default_declaration(o.id); end loop; end $$;

-- a clinic can edit its declaration but must always keep one active
create or replace function app.keep_one_declaration() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (tg_op = 'DELETE' and old.kind = 'declaration' and old.is_active)
     or (tg_op = 'UPDATE' and old.kind = 'declaration' and old.is_active and (not new.is_active or new.kind <> 'declaration')) then
    if not exists (select 1 from consent_templates c where c.org_id = old.org_id and c.kind = 'declaration' and c.is_active and c.id <> old.id) then
      raise exception 'Keep at least one active self-declaration form. Edit this one instead of removing it.';
    end if;
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists keep_one_declaration on public.consent_templates;
create trigger keep_one_declaration before update or delete on public.consent_templates for each row execute function app.keep_one_declaration();

create or replace function app.latest_declaration(p_patient uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('form', s.name, 'filled_at', s.signed_at, 'source', s.source, 'agreed', s.agreed,
           'answers', (select jsonb_agg(jsonb_build_object('question', q ->> 'en', 'answer', s.answers ->> (q ->> 'id')))
                       from consent_templates t, jsonb_array_elements(t.questions) q
                       where t.id = s.template_id and coalesce(s.answers ->> (q ->> 'id'), '') <> ''))
  from signed_consents s where s.patient_id = p_patient and s.answers <> '{}'::jsonb order by s.signed_at desc limit 1
$$;

-- public (online booking): fill the declaration with the appointment's confirm link token
create or replace function public.public_declaration(token text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare a appointments; t consent_templates; last jsonb;
begin
  select * into a from appointments where confirm_token = public_declaration.token;
  if a.id is null then return null; end if;
  select * into t from consent_templates where org_id = a.org_id and kind = 'declaration' and is_active order by is_default desc, created_at limit 1;
  if t.id is null then return null; end if;
  select s.answers into last from signed_consents s where s.patient_id = a.patient_id and s.answers <> '{}'::jsonb order by s.signed_at desc limit 1;
  return jsonb_build_object('clinic', (select name from organizations where id = a.org_id),
    'patient', (select first_name from patients where id = a.patient_id),
    'template', jsonb_build_object('id', t.id, 'name', t.name, 'body', t.body, 'questions', t.questions),
    'answers', coalesce(last, '{}'::jsonb),
    'filled', exists (select 1 from signed_consents s where s.appointment_id = a.id));
end $$;

create or replace function public.public_submit_declaration(token text, answers jsonb, agreed boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a appointments; t consent_templates; v uuid;
begin
  select * into a from appointments where confirm_token = public_submit_declaration.token;
  if a.id is null then raise exception 'This link is not valid'; end if;
  if not agreed then raise exception 'Please tick the consent box'; end if;
  select * into t from consent_templates where org_id = a.org_id and kind = 'declaration' and is_active order by is_default desc, created_at limit 1;
  insert into signed_consents (org_id, patient_id, template_id, name, body, answers, source, appointment_id, agreed, filled_by)
    values (a.org_id, a.patient_id, t.id, t.name, t.body, coalesce(answers, '{}'::jsonb), 'booking', a.id, true, 'Patient (online)')
    returning id into v;
  return jsonb_build_object('id', v);
end $$;
grant execute on function public.public_declaration(text) to anon, authenticated;
grant execute on function public.public_submit_declaration(text, jsonb, boolean) to anon, authenticated;

-- ── 4. Follow-ups ───────────────────────────────────────────────────────────
create table if not exists public.follow_ups (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  clinic_id uuid references public.clinics(id),
  patient_id uuid not null references public.patients(id) on delete cascade,
  prescription_id uuid references public.prescriptions(id) on delete set null,
  due_on date not null,
  send_at timestamptz not null,
  message text not null,
  include_dues boolean not null default true,
  status text not null default 'scheduled' check (status in ('scheduled', 'sent', 'failed', 'cancelled')),
  sent_at timestamptz, message_log_id uuid, error text,
  created_by uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists follow_ups_due on public.follow_ups (status, send_at);
create index if not exists follow_ups_patient on public.follow_ups (patient_id, due_on desc);

create or replace function app.send_follow_up(p_id uuid) returns text language plpgsql security definer set search_path = public as $$
declare f follow_ups; p patients; o organizations; v_url text; v_body text; v_log uuid; v_status text;
begin
  select * into f from follow_ups where id = p_id for update;
  if f.id is null or f.status <> 'scheduled' then return f.status; end if;
  select * into p from patients where id = f.patient_id;
  select * into o from organizations where id = f.org_id;
  v_url := coalesce(nullif(o.settings ->> 'app_url', ''), 'https://dentosys.in');
  v_body := app.fill(f.message, jsonb_build_object('name', coalesce(p.first_name, ''), 'clinic', o.name, 'date', to_char(f.due_on, 'DD Mon'),
                     'link', v_url || '/book/' || o.slug || '?p=' || p.id || '&d=' || f.due_on));
  if f.include_dues and coalesce(p.balance, 0) > 0 then
    v_body := v_body || chr(10) || chr(10) || 'Pending amount: ₹' || to_char(p.balance, 'FM99,99,99,990') || '. You can pay at the clinic or by UPI.';
  end if;
  v_log := app.dispatch(f.org_id, f.patient_id, 'whatsapp', p.phone, v_body,
           case when f.prescription_id is not null then 'followup:' || f.prescription_id else 'fu:' || f.id end, 'follow_up', '');  -- same ref as the Rx automation, so a patient never gets both
  if v_log is null then update follow_ups set status = 'sent', sent_at = coalesce(sent_at, now()) where id = f.id; return 'sent'; end if;  -- already sent once
  select status into v_status from message_logs where id = v_log;
  update follow_ups set status = case when v_status in ('sent', 'delivered') then 'sent' else 'failed' end, sent_at = now(), message_log_id = v_log,
                        error = case when v_status = 'queued' then 'WhatsApp sending is not set up (Settings → Messaging API)' else (select error from message_logs where id = v_log) end
    where id = f.id;
  return case when v_status in ('sent', 'delivered') then 'sent' else 'failed' end;
end $$;

create or replace function app.run_follow_ups() returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select id from follow_ups where status = 'scheduled' and send_at <= now() order by send_at limit 200 loop
    perform app.send_follow_up(r.id); n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.send_follow_up_now(follow_up_id uuid) returns text language plpgsql security definer set search_path = public as $$
declare f follow_ups;
begin
  select * into f from follow_ups where id = follow_up_id;
  if f.id is null or not app.has_perm(f.org_id, 'comms.send') then raise exception 'not allowed'; end if;
  return app.send_follow_up(f.id);
end $$;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'dentosys-follow-ups';
    perform cron.schedule('dentosys-follow-ups', '*/5 * * * *', 'select app.run_follow_ups()');
  end if;
end $$;

-- ── 5. Coupons ──────────────────────────────────────────────────────────────
create table if not exists public.coupons (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  code text not null,
  title text not null,
  description text,
  kind text not null default 'percent' check (kind in ('percent', 'amount', 'free_service')),
  value numeric(12,2) not null default 0,
  treatment_id uuid references public.treatments(id) on delete set null,      -- free_service: which service is free
  excluded_treatment_ids uuid[] not null default '{}',
  min_bill numeric(12,2) not null default 0,
  valid_from date, valid_to date,
  max_uses int, uses int not null default 0, per_patient int not null default 1,
  patient_ids uuid[],                     -- null = anyone; else only these patients
  allow_booking boolean not null default true,   -- patients can enter it while booking online
  attach_to_messages boolean not null default false, -- add to invoice / prescription WhatsApp for eligible patients
  is_active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (org_id, code)
);
create table if not exists public.coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  coupon_id uuid not null references public.coupons(id) on delete cascade,
  patient_id uuid references public.patients(id) on delete set null,
  invoice_id uuid references public.invoices(id) on delete set null,
  amount numeric(12,2) not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.appointments add column if not exists coupon_code text;
alter table public.invoices add column if not exists coupon_id uuid references public.coupons(id) on delete set null;

create or replace function app.coupon_used() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update coupons set uses = (select count(*) from coupon_redemptions r where r.coupon_id = coalesce(new.coupon_id, old.coupon_id))
    where id = coalesce(new.coupon_id, old.coupon_id);
  return null;
end $$;
drop trigger if exists coupon_used on public.coupon_redemptions;
create trigger coupon_used after insert or delete on public.coupon_redemptions for each row execute function app.coupon_used();

-- is this coupon usable by this patient today? returns the coupon or an error reason
create or replace function app.check_coupon(p_org uuid, p_code text, p_patient uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c coupons; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select * into c from coupons where org_id = p_org and upper(code) = upper(trim(p_code));
  if c.id is null or not c.is_active then return jsonb_build_object('ok', false, 'reason', 'This coupon code is not valid'); end if;
  if c.valid_from is not null and v_today < c.valid_from then return jsonb_build_object('ok', false, 'reason', 'This coupon starts on ' || to_char(c.valid_from, 'DD Mon')); end if;
  if c.valid_to is not null and v_today > c.valid_to then return jsonb_build_object('ok', false, 'reason', 'This coupon expired on ' || to_char(c.valid_to, 'DD Mon')); end if;
  if c.max_uses is not null and c.uses >= c.max_uses then return jsonb_build_object('ok', false, 'reason', 'This coupon has been fully used'); end if;
  if c.patient_ids is not null and (p_patient is null or not (p_patient = any (c.patient_ids))) then return jsonb_build_object('ok', false, 'reason', 'This coupon is not for this patient'); end if;
  if p_patient is not null and c.per_patient > 0 and (select count(*) from coupon_redemptions r where r.coupon_id = c.id and r.patient_id = p_patient) >= c.per_patient then
    return jsonb_build_object('ok', false, 'reason', 'Already used by this patient'); end if;
  return jsonb_build_object('ok', true, 'coupon', to_jsonb(c) - 'patient_ids');
end $$;

create or replace function public.check_coupon(org_id uuid, code text, patient_id uuid default null) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not app.is_member(check_coupon.org_id) and not app.is_superadmin() then raise exception 'not allowed'; end if;
  return app.check_coupon(check_coupon.org_id, check_coupon.code, check_coupon.patient_id);
end $$;

create or replace function public.public_check_coupon(org_id uuid, code text, phone text default null) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_pat uuid; r jsonb; v_digits text := right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 10);
begin
  if length(v_digits) = 10 then select p.id into v_pat from patients p where p.org_id = public_check_coupon.org_id and right(regexp_replace(p.phone, '\D', '', 'g'), 10) = v_digits limit 1; end if;
  r := app.check_coupon(public_check_coupon.org_id, public_check_coupon.code, v_pat);
  if not (r ->> 'ok')::boolean then return r; end if;
  if not ((r -> 'coupon' ->> 'allow_booking')::boolean) then return jsonb_build_object('ok', false, 'reason', 'Show this code at the clinic'); end if;
  return jsonb_build_object('ok', true, 'title', r -> 'coupon' ->> 'title', 'description', r -> 'coupon' ->> 'description');
end $$;
grant execute on function public.public_check_coupon(uuid, text, text) to anon, authenticated;

-- send a coupon to patients on WhatsApp
create or replace function public.send_coupon(coupon_id uuid, patient_ids uuid[], message text) returns jsonb language plpgsql security definer set search_path = public as $$
declare c coupons; p patients; o organizations; n int := 0; v_url text;
begin
  select * into c from coupons where id = send_coupon.coupon_id;
  if c.id is null or not app.has_perm(c.org_id, 'comms.send') then raise exception 'not allowed'; end if;
  if coalesce(array_length(patient_ids, 1), 0) > 500 then raise exception 'Send to at most 500 patients at a time'; end if;
  select * into o from organizations where id = c.org_id;
  v_url := coalesce(nullif(o.settings ->> 'app_url', ''), 'https://dentosys.in');
  for p in select * from patients where org_id = c.org_id and id = any (patient_ids) and coalesce(phone, '') <> '' loop
    perform app.dispatch(c.org_id, p.id, 'whatsapp', p.phone,
      app.fill(message, jsonb_build_object('name', coalesce(p.first_name, ''), 'clinic', o.name, 'code', c.code, 'offer', c.title,
               'valid', coalesce(to_char(c.valid_to, 'DD Mon'), ''), 'link', v_url || '/book/' || o.slug || '?coupon=' || c.code)),
      'coupon:' || c.id || ':' || p.id, 'coupon', v_url || '/book/' || o.slug);
    n := n + 1;
  end loop;
  return jsonb_build_object('sent', n);
end $$;

-- online booking: also accepts a coupon code (kept on the appointment, applied when the bill is made) and returns the confirm token
drop function if exists public.public_book(uuid, uuid, uuid, timestamptz, int, text, text, text, text, uuid);
create or replace function public.public_book(org_id uuid, clinic_id uuid, type_id uuid, starts_at timestamptz, duration int, name text, phone text,
  email text default null, notes text default null, doctor_id uuid default null, coupon_code text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare v_pat uuid; v_doc uuid := public_book.doctor_id; v_code text; v_appt uuid; v_token text; v_coupon text; r jsonb;
        v_digits text := right(regexp_replace(public_book.phone, '\D', '', 'g'), 10);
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
  if coalesce(trim(public_book.coupon_code), '') <> '' then
    r := app.check_coupon(public_book.org_id, public_book.coupon_code, v_pat);
    if (r ->> 'ok')::boolean and (r -> 'coupon' ->> 'allow_booking')::boolean then v_coupon := r -> 'coupon' ->> 'code'; end if;
  end if;
  if v_doc is null then select m.id into v_doc from memberships m where m.org_id = public_book.org_id and m.is_clinician and m.is_active order by random() limit 1; end if;
  insert into appointments (org_id, clinic_id, patient_id, doctor_id, type_id, starts_at, ends_at, status, source, notes, coupon_code)
    values (public_book.org_id, public_book.clinic_id, v_pat, v_doc, public_book.type_id, public_book.starts_at, public_book.starts_at + make_interval(mins => public_book.duration), 'requested', 'online', public_book.notes, v_coupon)
    returning id, confirm_token into v_appt, v_token;
  return jsonb_build_object('appointment', v_appt, 'patient', v_pat, 'token', v_token, 'coupon', v_coupon);
end $$;
grant execute on function public.public_book(uuid, uuid, uuid, timestamptz, int, text, text, text, text, uuid, text) to anon, authenticated;

-- ── 6. Vendors ──────────────────────────────────────────────────────────────
alter table public.expenses add column if not exists supplier_id uuid references public.suppliers(id) on delete set null;
alter table public.expenses add column if not exists bill_no text;
alter table public.expenses add column if not exists due_on date;
alter table public.expenses add column if not exists member_id uuid references public.memberships(id) on delete set null;
alter table public.expenses add column if not exists period text;      -- salary month, e.g. 2026-11
alter table public.suppliers add column if not exists category text;
create table if not exists public.vendor_payments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  clinic_id uuid references public.clinics(id),
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  paid_on date not null default current_date,
  method text not null default 'upi', reference text, note text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.expenses add column if not exists vendor_payment_id uuid references public.vendor_payments(id) on delete set null;

-- ── 7. Staff: salary and attendance ─────────────────────────────────────────
alter table public.memberships add column if not exists salary numeric(12,2);
create table if not exists public.attendance (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  member_id uuid not null references public.memberships(id) on delete cascade,
  day date not null,
  status text not null default 'present' check (status in ('present', 'absent', 'half_day', 'leave', 'holiday')),
  in_time time, out_time time, note text,
  marked_by uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (member_id, day)
);
create index if not exists attendance_org_day on public.attendance (org_id, day);

-- ── Security for the new tables ─────────────────────────────────────────────
do $$
declare r record;
  map jsonb := '{"follow_ups":"comms.send","coupons":"billing.manage","coupon_redemptions":"billing.manage","vendor_payments":"expenses.manage","attendance":"attendance.manage"}';
begin
  for r in select key as t, value #>> '{}' as perm from jsonb_each(map) loop
    execute format('alter table public.%I enable row level security', r.t);
    execute format('drop policy if exists "%1$s_read" on public.%1$I', r.t);
    execute format('drop policy if exists "%1$s_insert" on public.%1$I', r.t);
    execute format('drop policy if exists "%1$s_update" on public.%1$I', r.t);
    execute format('drop policy if exists "%1$s_delete" on public.%1$I', r.t);
    execute format('create policy "%1$s_read" on public.%1$I for select using (app.is_member(org_id) or app.is_superadmin())', r.t);
    execute format('create policy "%1$s_insert" on public.%1$I for insert with check (app.has_perm(org_id, %2$L))', r.t, r.perm);
    execute format('create policy "%1$s_update" on public.%1$I for update using (app.has_perm(org_id, %2$L)) with check (app.has_perm(org_id, %2$L))', r.t, r.perm);
    execute format('create policy "%1$s_delete" on public.%1$I for delete using (app.has_perm(org_id, %2$L))', r.t, r.perm);
    execute format('drop trigger if exists touch_%1$s on public.%1$I', r.t);
    execute format('create trigger touch_%1$s before update on public.%1$I for each row execute function app.touch()', r.t);
    execute format('drop trigger if exists audit_%1$s on public.%1$I', r.t);
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$I for each row execute function app.audit()', r.t);
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
       and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = r.t) then
      execute format('alter publication supabase_realtime add table public.%I', r.t);
    end if;
  end loop;
end $$;
-- staff with "Staff & roles" can also mark attendance; a member may record a redemption while billing
drop policy if exists "attendance_staff_write" on public.attendance;
create policy "attendance_staff_write" on public.attendance for all using (app.has_perm(org_id, 'staff.manage')) with check (app.has_perm(org_id, 'staff.manage'));
-- whoever records expenses can add a vendor from the expense form
drop policy if exists "suppliers_expense_insert" on public.suppliers;
create policy "suppliers_expense_insert" on public.suppliers for insert with check (app.has_perm(org_id, 'expenses.manage'));
drop policy if exists "suppliers_expense_update" on public.suppliers;
create policy "suppliers_expense_update" on public.suppliers for update using (app.has_perm(org_id, 'expenses.manage')) with check (app.has_perm(org_id, 'expenses.manage'));

grant execute on function public.send_follow_up_now(uuid) to authenticated;
grant execute on function public.check_coupon(uuid, text, uuid) to authenticated;
grant execute on function public.send_coupon(uuid, uuid[], text) to authenticated;

-- AI brief also sees the latest self-declaration answers
create or replace function public.ai_patient_context(p_patient uuid, p_compact boolean default false) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p patients; tz text; money_ok boolean; n int := case when p_compact then 4 else 12 end;
begin
  select * into p from patients where id = p_patient;
  if p.id is null then raise exception 'patient not found'; end if;
  if not app.has_perm(p.org_id, 'clinical.view') then raise exception 'you do not have access to clinical records'; end if;
  money_ok := app.has_perm(p.org_id, 'billing.view');
  select coalesce(nullif(settings ->> 'timezone', ''), 'Asia/Kolkata') into tz from organizations where id = p.org_id;

  return jsonb_strip_nulls(jsonb_build_object(
    'org_id', p.org_id,
    'today', (now() at time zone tz)::date,
    'patient', jsonb_build_object(
      'id', p.id, 'code', p.code, 'name', trim(p.first_name || ' ' || coalesce(p.last_name, '')), 'gender', p.gender,
      'age', case when p.dob is not null then extract(year from age(p.dob))::int end,
      'allergies', p.allergies, 'medical_conditions', p.medical_conditions, 'regular_medications', p.medications,
      'tags', p.tags, 'notes', p.notes, 'registered_on', p.created_at::date, 'last_visit_at', p.last_visit_at),
    'health_declaration', app.latest_declaration(p.id),
    'appointments', (select jsonb_agg(x) from (
        select to_char(a.starts_at at time zone tz, 'YYYY-MM-DD HH24:MI') as at, a.status, t.name as type, m.full_name as doctor, a.notes
        from appointments a left join appointment_types t on t.id = a.type_id left join memberships m on m.id = a.doctor_id
        where a.patient_id = p.id order by a.starts_at desc limit n) x),
    'clinical_notes', (select jsonb_agg(x) from (
        select c.created_at::date as on, c.kind, m.full_name as doctor, c.teeth, c.subjective, c.objective, c.assessment, c.plan, left(c.body, 600) as body
        from clinical_notes c left join memberships m on m.id = c.doctor_id
        where c.patient_id = p.id order by c.created_at desc limit n) x),
    'chart', (select jsonb_agg(x) from (
        select e.tooth, e.condition, e.status, e.surfaces, e.recorded_on, e.notes
        from chart_entries e where e.patient_id = p.id and e.condition <> 'healthy' order by e.recorded_on desc limit 40) x),
    'treatment_plans', (select jsonb_agg(x) from (
        select tp.title, tp.status, tp.created_at::date as created_on, tp.accepted_on, tp.notes,
          (select jsonb_agg(jsonb_build_object('item', i.name, 'tooth', i.tooth, 'phase', i.phase, 'status', i.status,
                    'price', case when money_ok then i.price * i.qty - i.discount end, 'updated_on', i.updated_at::date) order by i.phase, i.sort)
             from plan_items i where i.plan_id = tp.id) as items
        from treatment_plans tp where tp.patient_id = p.id and tp.status <> 'declined' order by tp.created_at desc limit case when p_compact then 2 else 5 end) x),
    'prescriptions', (select jsonb_agg(x) from (
        select r.created_at::date as on, m.full_name as doctor, r.complaints, r.diagnosis, r.advice, r.follow_up_on, r.status,
          (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('name', it ->> 'name', 'dose', it ->> 'dose', 'frequency', it ->> 'frequency',
                    'duration', it ->> 'duration', 'timing', it ->> 'timing', 'instructions', it ->> 'instructions'))) from jsonb_array_elements(r.items) it) as medicines
        from prescriptions r left join memberships m on m.id = r.doctor_id
        where r.patient_id = p.id and r.status <> 'cancelled' order by r.created_at desc limit case when p_compact then 2 else 5 end) x),
    'lab_work', (select jsonb_agg(x) from (
        select l.work_type, l.lab_name, l.teeth, l.status, l.sent_on, l.due_on, l.received_on
        from lab_orders l where l.patient_id = p.id order by l.sent_on desc limit 5) x),
    'billing', case when money_ok then jsonb_build_object(
        'total_billed', (select coalesce(sum(total), 0) from invoices where patient_id = p.id and status <> 'void'),
        'outstanding', (select coalesce(sum(balance), 0) from invoices where patient_id = p.id and status <> 'void'),
        'paid', (select coalesce(sum(case when kind = 'refund' then -amount else amount end), 0) from payments where patient_id = p.id),
        'recent_invoices', (select jsonb_agg(x) from (
            select i.number, i.issued_on, i.status, i.total, i.balance,
              (select string_agg(ii.description, ', ') from invoice_items ii where ii.invoice_id = i.id) as items
            from invoices i where i.patient_id = p.id and i.status <> 'void' order by i.issued_on desc limit n) x)) end
  ));
end $$;

-- ── Fix: saving your own profile failed with "infinite recursion detected in policy for relation profiles".
-- The update check read profiles inside a profiles policy; app.is_superadmin() reads it without RLS.
drop policy if exists "profile_self_update" on public.profiles;
create policy "profile_self_update" on public.profiles for update using (id = app.uid())
  with check (id = app.uid() and is_superadmin = app.is_superadmin());
