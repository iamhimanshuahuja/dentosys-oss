-- ════════════════════════════════════════════════════════════════════════════
-- DentoSys v2 — 0004: printing, sharing, one-click confirmations, notifications,
-- external messaging provider, scheduled automations, doctor day summaries, HQ leads.
-- Idempotent: safe to run more than once.
-- Uses plain Postgres. Two optional extensions make it fully hands-off:
--   pg_net  → sends messages to your provider's HTTP API
--   pg_cron → runs app.run_automations() every 5 minutes
-- Without them everything still works; messages are logged as "queued".
-- ════════════════════════════════════════════════════════════════════════════

create or replace function app.token() returns text language sql volatile as $$ select replace(gen_random_uuid()::text, '-', '') $$;

-- ── 1. Columns ─────────────────────────────────────────────────────────────
alter table public.memberships   add column if not exists qualifications text,
                                 add column if not exists signature_url text;
alter table public.prescriptions add column if not exists complaints text,
                                 add column if not exists clinic_id uuid references public.clinics(id) on delete set null,
                                 add column if not exists share_token text not null default app.token();
alter table public.invoices      add column if not exists share_token text not null default app.token();
alter table public.appointments  add column if not exists confirm_token text not null default app.token(),
                                 add column if not exists confirmed_at timestamptz,
                                 add column if not exists reminded_at timestamptz;
alter table public.message_logs  add column if not exists ref text,
                                 add column if not exists kind text;
alter table public.leads         add column if not exists notes text,
                                 add column if not exists follow_up_on date,
                                 add column if not exists org_id uuid references public.organizations(id) on delete set null;
alter table public.leads drop constraint if exists leads_status_check;
alter table public.leads add constraint leads_status_check check (status in ('new','contacted','demo','trial','won','lost'));

create unique index if not exists prescriptions_share_token_key on public.prescriptions (share_token);
create unique index if not exists invoices_share_token_key on public.invoices (share_token);
create unique index if not exists appointments_confirm_token_key on public.appointments (confirm_token);
create unique index if not exists message_logs_ref_key on public.message_logs (org_id, ref) where ref is not null;

-- ── 2. In-app notifications (bell + toast) ────────────────────────────────
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  clinic_id uuid references public.clinics(id) on delete cascade,
  member_id uuid references public.memberships(id) on delete cascade,   -- null = everyone in the org
  kind text not null default 'info', title text not null, body text, link text,
  read_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists notifications_org_created on public.notifications (org_id, created_at desc);
alter table public.notifications enable row level security;
drop policy if exists "notifications_read" on public.notifications;
drop policy if exists "notifications_write" on public.notifications;
drop policy if exists "notifications_update" on public.notifications;
create policy "notifications_read" on public.notifications for select using (app.is_member(org_id) and (member_id is null or member_id in (select id from memberships where user_id = app.uid())));
create policy "notifications_write" on public.notifications for insert with check (app.is_member(org_id));
create policy "notifications_update" on public.notifications for update using (app.is_member(org_id)) with check (app.is_member(org_id));

-- ── 3. Integrations (secrets: only settings.manage can read) ──────────────
create table if not exists public.integrations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  kind text not null,                -- 'messaging'
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (org_id, kind)
);
alter table public.integrations enable row level security;
drop policy if exists "integrations_admin" on public.integrations;
create policy "integrations_admin" on public.integrations for all using (app.has_perm(org_id, 'settings.manage')) with check (app.has_perm(org_id, 'settings.manage'));

do $$ declare t text; begin
  foreach t in array array['notifications','integrations'] loop
    if not exists (select 1 from pg_trigger where tgname = 'touch_' || t) then
      execute format('create trigger touch_%1$s before update on public.%1$I for each row execute function app.touch()', t);
    end if;
  end loop;
end $$;

-- ── 4. Doctor edits own print profile (signature, qualifications…) ────────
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
    phone           = case when patch ? 'phone' then patch ->> 'phone' else m.phone end
  where m.user_id = app.uid() and m.id = (patch ->> 'id')::uuid
  returning to_jsonb(m) into v;
  if v is null then raise exception 'membership not found'; end if;
  return v;
end $$;

-- ── 5. Helpers: templates, links, url-encoding ────────────────────────────
create or replace function app.urlencode(t text) returns text language sql immutable as $$
  select string_agg(case when c ~ '[A-Za-z0-9_.~-]' then c else
    (select string_agg('%' || upper(lpad(to_hex(b), 2, '0')), '') from (select get_byte(convert_to(c, 'UTF8'), i) b from generate_series(0, octet_length(convert_to(c, 'UTF8')) - 1) i) x) end, '' order by n)
  from regexp_split_to_table(coalesce(t, ''), '') with ordinality as s(c, n)
$$;

create or replace function app.json_inner(t text) returns text language sql immutable as $$
  select substr(to_json(coalesce(t, ''))::text, 2, length(to_json(coalesce(t, ''))::text) - 2)
$$;

-- {{key}} replacement from a jsonb object
create or replace function app.fill(tpl text, vars jsonb) returns text language plpgsql immutable as $$
declare k text; v text; out text := coalesce(tpl, '');
begin
  for k, v in select key, value from jsonb_each_text(coalesce(vars, '{}'::jsonb)) loop
    out := replace(out, '{{' || k || '}}', coalesce(v, ''));
  end loop;
  return out;
end $$;

create or replace function app.app_url(p_org uuid) returns text language sql stable security definer set search_path = public as $$
  select rtrim(coalesce(nullif((select config ->> 'app_url' from integrations where org_id = p_org and kind = 'messaging'), ''),
                        nullif(o.settings ->> 'app_url', ''), 'https://dentosys.in'), '/')
  from organizations o where o.id = p_org
$$;

create or replace function app.template(p_org uuid, p_key text, p_default text) returns text language sql stable security definer set search_path = public as $$
  select coalesce((select body from message_templates where org_id = p_org and key = p_key and is_active order by updated_at desc limit 1), p_default)
$$;

create or replace function app.feature_cfg(p_org uuid, p_key text) returns jsonb language sql stable security definer set search_path = public as $$
  select case when enabled then coalesce(config, '{}'::jsonb) else null end from org_features where org_id = p_org and feature_key = p_key
$$;

-- ── 6. Dispatch through the clinic's own provider (generic HTTP API) ──────
-- integrations.config (kind 'messaging'):
--   enabled, url, method (POST|GET), headers (json object), body (json template),
--   country_code ('91'), app_url. Placeholders: {{to}} {{to_local}} {{message}} {{link}} {{name}} {{clinic}}
create or replace function app.dispatch(p_org uuid, p_patient uuid, p_channel text, p_to text, p_body text,
                                        p_ref text default null, p_kind text default null, p_link text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  cfg jsonb; v_id uuid; v_req bigint; v_digits text; v_to text; v_url text; v_body text; v_headers jsonb; v_vars jsonb; v_status text := 'queued'; v_err text;
begin
  if p_ref is not null and exists (select 1 from message_logs where org_id = p_org and ref = p_ref) then return null; end if;
  insert into message_logs (org_id, patient_id, channel, "to", body, status, sent_at, ref, kind)
    values (p_org, p_patient, coalesce(p_channel, 'whatsapp'), coalesce(p_to, ''), p_body, 'queued', now(), p_ref, p_kind)
    returning id into v_id;
  select config into cfg from integrations where org_id = p_org and kind = 'messaging';
  if cfg is null or not coalesce((cfg ->> 'enabled')::boolean, false) or coalesce(cfg ->> 'url', '') = '' or coalesce(p_to, '') = ''
     or to_regnamespace('net') is null then return v_id; end if;   -- no provider / pg_net → stays queued

  v_digits := regexp_replace(p_to, '\D', '', 'g');
  v_to := case when length(v_digits) = 10 then coalesce(nullif(cfg ->> 'country_code', ''), '91') || v_digits else v_digits end;
  v_vars := jsonb_build_object('to', v_to, 'to_local', right(v_digits, 10), 'message', p_body, 'link', coalesce(p_link, ''),
                               'name', coalesce((select first_name from patients where id = p_patient), ''),
                               'clinic', coalesce((select name from organizations where id = p_org), ''), 'channel', coalesce(p_channel, 'whatsapp'));
  begin
    v_headers := coalesce(nullif(cfg ->> 'headers', '')::jsonb, '{}'::jsonb) || jsonb_build_object('Content-Type', 'application/json');
    if upper(coalesce(cfg ->> 'method', 'POST')) = 'GET' then
      v_url := app.fill(cfg ->> 'url', (select jsonb_object_agg(key, app.urlencode(value)) from jsonb_each_text(v_vars)));
      execute 'select net.http_get(url := $1, headers := $2)' into v_req using v_url, v_headers;
    else
      v_url := app.fill(cfg ->> 'url', (select jsonb_object_agg(key, app.urlencode(value)) from jsonb_each_text(v_vars)));
      v_body := app.fill(coalesce(nullif(cfg ->> 'body', ''), '{"to":"{{to}}","message":"{{message}}"}'),
                         (select jsonb_object_agg(key, app.json_inner(value)) from jsonb_each_text(v_vars)));
      execute 'select net.http_post(url := $1, body := $2, headers := $3)' into v_req using v_url, v_body::jsonb, v_headers;
    end if;
    v_status := 'sent';
  exception when others then
    v_status := 'failed'; v_err := sqlerrm;
  end;
  update message_logs set status = v_status, provider_id = v_req::text, error = v_err where id = v_id;
  return v_id;
end $$;

-- staff "Send on WhatsApp" (replaces the edge function; portable)
create or replace function public.send_message(patient_id uuid default null, channel text default 'whatsapp', "to" text default null, body text default '',
                                               org_id uuid default null, kind text default null, link text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
#variable_conflict use_variable
declare v_org uuid := send_message.org_id; v_to text := send_message."to"; v_id uuid;
begin
  if v_org is null then select p.org_id, coalesce(v_to, p.phone) into v_org, v_to from patients p where p.id = send_message.patient_id; end if;
  if v_org is null or not app.has_perm(v_org, 'comms.send') then raise exception 'not allowed'; end if;
  v_id := app.dispatch(v_org, send_message.patient_id, send_message.channel, v_to, send_message.body, null, coalesce(send_message.kind, 'manual'), send_message.link);
  return (select to_jsonb(m) from message_logs m where m.id = v_id);
end $$;

-- provider test + delivery check (reads pg_net's response table when present)
create or replace function public.message_delivery(id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare m message_logs; r record;
begin
  select * into m from message_logs where message_logs.id = message_delivery.id;
  if m.id is null or not app.is_member(m.org_id) then raise exception 'not found'; end if;
  if m.provider_id is not null and to_regclass('net._http_response') is not null then
    execute 'select status_code, left(content::text, 400) as content, error_msg from net._http_response where id = $1' into r using m.provider_id::bigint;
    if r is not null and r.status_code is not null then
      update message_logs set status = case when r.status_code between 200 and 299 then 'delivered' else 'failed' end,
        error = case when r.status_code between 200 and 299 then null else 'HTTP ' || r.status_code || ': ' || coalesce(r.content, r.error_msg, '') end
      where message_logs.id = m.id;
      return jsonb_build_object('status', case when r.status_code between 200 and 299 then 'delivered' else 'failed' end, 'http', r.status_code, 'response', r.content);
    end if;
  end if;
  return jsonb_build_object('status', m.status, 'error', m.error);
end $$;

-- ── 7. Public documents (WhatsApp links): invoice / prescription by token ─
create or replace function public.public_document(kind text, token text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_org uuid; v_patient uuid; v_doctor uuid; v_clinic uuid; doc jsonb; extra jsonb := '{}'::jsonb;
begin
  if public_document.kind = 'rx' then
    select to_jsonb(p), p.org_id, p.patient_id, p.doctor_id, p.clinic_id into doc, v_org, v_patient, v_doctor, v_clinic from prescriptions p where p.share_token = public_document.token;
  elsif public_document.kind = 'invoice' then
    select to_jsonb(i), i.org_id, i.patient_id, i.doctor_id, i.clinic_id into doc, v_org, v_patient, v_doctor, v_clinic from invoices i where i.share_token = public_document.token;
    extra := jsonb_build_object(
      'items', coalesce((select jsonb_agg(to_jsonb(it) order by it.created_at) from invoice_items it where it.invoice_id = (doc ->> 'id')::uuid), '[]'),
      'payments', coalesce((select jsonb_agg(to_jsonb(py) order by py.received_on) from payments py where py.invoice_id = (doc ->> 'id')::uuid), '[]'));
  end if;
  if doc is null then return null; end if;
  if v_clinic is null then select clinic_id into v_clinic from patients where id = v_patient; end if;
  return jsonb_build_object('kind', public_document.kind, 'doc', doc,
    'org', (select jsonb_build_object('id', o.id, 'name', o.name, 'slug', o.slug, 'logo_url', o.logo_url, 'settings', o.settings) from organizations o where o.id = v_org),
    'clinic', (select to_jsonb(c) from clinics c where c.id = v_clinic),
    'patient', (select jsonb_build_object('id', p.id, 'code', p.code, 'first_name', p.first_name, 'last_name', p.last_name, 'gender', p.gender, 'dob', p.dob, 'phone', p.phone, 'allergies', p.allergies) from patients p where p.id = v_patient),
    'doctor', (select jsonb_build_object('id', m.id, 'full_name', m.full_name, 'title', m.title, 'specialization', m.specialization, 'qualifications', m.qualifications,
                                         'registration_no', m.registration_no, 'signature_url', m.signature_url, 'phone', m.phone) from memberships m where m.id = v_doctor),
    'billing', app.feature_cfg(v_org, 'billing'), 'rx_cfg', app.feature_cfg(v_org, 'prescriptions')) || extra;
end $$;

-- ── 8. One-click appointment confirm / cancel ─────────────────────────────
create or replace function public.public_appointment(token text) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', a.id, 'status', a.status, 'starts_at', a.starts_at, 'ends_at', a.ends_at, 'confirmed_at', a.confirmed_at,
    'patient', p.first_name, 'doctor', m.full_name, 'type', t.name,
    'clinic', jsonb_build_object('name', c.name, 'address', c.address, 'phone', c.phone, 'city', c.city),
    'org', jsonb_build_object('name', o.name, 'slug', o.slug, 'logo_url', o.logo_url, 'timezone', coalesce(o.settings ->> 'timezone', 'Asia/Kolkata'), 'brand', o.settings -> 'brand'))
  from appointments a join patients p on p.id = a.patient_id join clinics c on c.id = a.clinic_id join organizations o on o.id = a.org_id
  left join memberships m on m.id = a.doctor_id left join appointment_types t on t.id = a.type_id
  where a.confirm_token = public_appointment.token
$$;

create or replace function public.public_appointment_action(token text, action text, reason text default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare a appointments; v_name text; v_when text; v_tz text;
begin
  select * into a from appointments where confirm_token = public_appointment_action.token;
  if a.id is null then raise exception 'link expired'; end if;
  if a.status in ('completed', 'cancelled', 'no_show', 'checked_in', 'in_progress') then return public.public_appointment(token); end if;
  select p.first_name || coalesce(' ' || p.last_name, ''), coalesce(o.settings ->> 'timezone', 'Asia/Kolkata') into v_name, v_tz
    from patients p join organizations o on o.id = p.org_id where p.id = a.patient_id;
  v_when := to_char(a.starts_at at time zone v_tz, 'Dy DD Mon, HH12:MI AM');
  if public_appointment_action.action = 'confirm' then
    update appointments set status = case when status in ('requested', 'scheduled') then 'confirmed' else status end, confirmed_at = now() where id = a.id;
    insert into notifications (org_id, clinic_id, kind, title, body, link)
      values (a.org_id, a.clinic_id, 'confirmed', v_name || ' confirmed', v_when, '/app/calendar?date=' || to_char(a.starts_at at time zone v_tz, 'YYYY-MM-DD'));
    if a.doctor_id is not null then
      insert into notifications (org_id, clinic_id, member_id, kind, title, body, link)
        values (a.org_id, a.clinic_id, a.doctor_id, 'confirmed', v_name || ' confirmed', v_when, '/app/calendar');
    end if;
  elsif public_appointment_action.action = 'cancel' then
    update appointments set status = 'cancelled', cancel_reason = coalesce(reason, 'Cancelled by patient via link') where id = a.id;
    insert into notifications (org_id, clinic_id, kind, title, body, link)
      values (a.org_id, a.clinic_id, 'cancelled', v_name || ' cancelled', v_when, '/app/calendar');
  end if;
  return public.public_appointment(token);
end $$;

-- ── 9. Automations (run every 5 min by pg_cron, or "Run now" in Settings) ─
-- Rules live in org_features.config of 'automations' + 'reviews'; text in message_templates (keys below).
create or replace function app.run_automations(p_only_org uuid default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o record; a record; d record; cfg jsonb; rev jsonb; v_tz text; v_now_local timestamp; v_today date; v_url text; n int := 0;
  v_first timestamptz; v_last timestamptz; v_cnt int; v_pat int; v_amt numeric; v_owner boolean; v_msg text; v_hhmm text;
begin
  -- refresh delivery status for recent provider calls
  if to_regclass('net._http_response') is not null then
    execute $q$ update message_logs ml set status = case when r.status_code between 200 and 299 then 'delivered' else 'failed' end,
                 error = case when r.status_code between 200 and 299 then null else 'HTTP ' || r.status_code end
               from net._http_response r where ml.status = 'sent' and ml.provider_id ~ '^\d+$' and r.id = ml.provider_id::bigint and r.status_code is not null $q$;
  end if;

  for o in select * from organizations where status in ('trial', 'active') and (p_only_org is null or id = p_only_org) loop
    cfg := app.feature_cfg(o.id, 'automations');
    if cfg is null then continue; end if;
    v_tz := coalesce(o.settings ->> 'timezone', 'Asia/Kolkata');
    v_now_local := now() at time zone v_tz;
    v_today := v_now_local::date;
    v_url := app.app_url(o.id);

    -- a) appointment reminders with one-click confirm link
    if coalesce((cfg ->> 'reminders')::boolean, true) then
      for a in select ap.*, p.first_name, p.phone, c.name as clinic_name, m.full_name as doctor_name from appointments ap
                 join patients p on p.id = ap.patient_id join clinics c on c.id = ap.clinic_id left join memberships m on m.id = ap.doctor_id
               where ap.org_id = o.id and ap.status in ('scheduled', 'confirmed') and ap.reminded_at is null
                 and ap.starts_at > now() and ap.starts_at <= now() + make_interval(hours => coalesce((cfg ->> 'reminder_hours')::int, 24)) loop
        perform app.dispatch(o.id, a.patient_id, 'whatsapp', a.phone,
          app.fill(app.template(o.id, 'appointment_reminder', 'Hi {{name}}, a reminder of your appointment at {{clinic}} with {{doctor}} on {{when}}. Tap to confirm or reschedule: {{link}}'),
            jsonb_build_object('name', a.first_name, 'clinic', a.clinic_name, 'doctor', coalesce(a.doctor_name, 'your dentist'), 'when', to_char(a.starts_at at time zone v_tz, 'Dy DD Mon, HH12:MI AM'), 'link', v_url || '/c/' || a.confirm_token)),
          'reminder:' || a.id, 'appointment_reminder', v_url || '/c/' || a.confirm_token);
        update appointments set reminded_at = now() where id = a.id; n := n + 1;
      end loop;
    end if;

    -- b) follow-up reminders (prescription "next visit") with one-click booking link
    if coalesce((cfg ->> 'follow_ups')::boolean, true) then
      for a in select rx.id, rx.patient_id, rx.follow_up_on, p.first_name, p.phone from prescriptions rx join patients p on p.id = rx.patient_id
               where rx.org_id = o.id and rx.follow_up_on = v_today + coalesce((cfg ->> 'follow_up_days_before')::int, 1)
                 and not exists (select 1 from appointments x where x.patient_id = rx.patient_id and x.status not in ('cancelled', 'no_show') and (x.starts_at at time zone v_tz)::date between v_today and rx.follow_up_on + 3) loop
        perform app.dispatch(o.id, a.patient_id, 'whatsapp', a.phone,
          app.fill(app.template(o.id, 'follow_up', 'Hi {{name}}, your follow-up visit at {{clinic}} is due on {{date}}. Book your slot in one tap: {{link}}'),
            jsonb_build_object('name', a.first_name, 'clinic', o.name, 'date', to_char(a.follow_up_on, 'DD Mon'), 'link', v_url || '/book/' || o.slug || '?p=' || a.patient_id || '&d=' || a.follow_up_on)),
          'followup:' || a.id, 'follow_up', v_url || '/book/' || o.slug);
        n := n + 1;
      end loop;
    end if;

    -- c) Google review request after a completed visit
    rev := app.feature_cfg(o.id, 'reviews');
    if rev is not null and coalesce(rev ->> 'review_url', '') <> '' then
      for a in select ap.id, ap.patient_id, p.first_name, p.phone from appointments ap join patients p on p.id = ap.patient_id
               where ap.org_id = o.id and ap.status = 'completed'
                 and ap.updated_at <= now() - make_interval(mins => coalesce((rev ->> 'delay_minutes')::int, 120))
                 and ap.updated_at > now() - interval '3 days'
                 and not exists (select 1 from message_logs ml where ml.org_id = o.id and ml.patient_id = ap.patient_id and ml.kind = 'review_request' and ml.sent_at > now() - interval '60 days') loop
        perform app.dispatch(o.id, a.patient_id, 'whatsapp', a.phone,
          app.fill(app.template(o.id, 'review_request', 'Hi {{name}} 😊 Thank you for visiting {{clinic}} today! We hope you are smiling brighter. If you have a minute, a Google review would mean a lot to our team: {{link}}'),
            jsonb_build_object('name', a.first_name, 'clinic', o.name, 'link', rev ->> 'review_url')),
          'review:' || a.id, 'review_request', rev ->> 'review_url');
        n := n + 1;
      end loop;
    end if;

    -- d) doctor morning brief & night summary (to each active clinician's mobile + in-app)
    v_hhmm := to_char(v_now_local, 'HH24:MI');
    for d in select m.*, r.key as role_key from memberships m join roles r on r.id = m.role_id where m.org_id = o.id and m.is_active and m.is_clinician loop
      v_owner := d.role_key in ('owner', 'admin');
      if coalesce((cfg ->> 'doctor_morning')::boolean, true) and v_hhmm >= coalesce(cfg ->> 'morning_time', '08:00') and v_hhmm < '12:00' then
        select count(*), min(starts_at), max(starts_at) into v_cnt, v_first, v_last from appointments
          where doctor_id = d.id and status not in ('cancelled', 'no_show') and (starts_at at time zone v_tz)::date = v_today;
        v_msg := case when v_cnt = 0 then app.fill('Good morning {{doctor}} ☀️ No appointments booked for you today ({{date}}). Have a lovely day!',
                                                   jsonb_build_object('doctor', d.full_name, 'date', to_char(v_today, 'Dy DD Mon')))
          else app.fill(app.template(o.id, 'doctor_morning', 'Good morning {{doctor}} ☀️ Today ({{date}}) you have {{count}} appointment(s). First at {{first}}, last at {{last}}. Have a great day!'),
                 jsonb_build_object('doctor', d.full_name, 'date', to_char(v_today, 'Dy DD Mon'), 'count', v_cnt,
                   'first', to_char(v_first at time zone v_tz, 'HH12:MI AM'), 'last', to_char(v_last at time zone v_tz, 'HH12:MI AM'))) end;
        if app.dispatch(o.id, null, 'whatsapp', d.phone, v_msg, 'am:' || d.id || ':' || v_today, 'doctor_morning') is not null then
          insert into notifications (org_id, member_id, kind, title, body, link) values (o.id, d.id, 'summary', 'Today''s schedule', v_msg, '/app/calendar');
          n := n + 1;
        end if;
      end if;
      if coalesce((cfg ->> 'doctor_night')::boolean, true) and v_hhmm >= coalesce(cfg ->> 'night_time', '21:00') then
        select count(distinct patient_id) into v_pat from appointments
          where (v_owner or doctor_id = d.id) and org_id = o.id and status in ('completed', 'checked_in', 'in_progress') and (starts_at at time zone v_tz)::date = v_today;
        select coalesce(sum(case when py.kind = 'refund' then -py.amount else py.amount end), 0) into v_amt from payments py left join invoices i on i.id = py.invoice_id
          where py.org_id = o.id and py.received_on = v_today and (v_owner or i.doctor_id = d.id);
        v_msg := app.fill(app.template(o.id, 'doctor_night', 'Good night {{doctor}} 🌙 Today''s summary{{scope}}: {{patients}} patient(s) seen, ₹{{amount}} collected. Rest well!'),
                 jsonb_build_object('doctor', d.full_name, 'patients', v_pat, 'amount', to_char(v_amt, 'FM99,99,99,990'), 'scope', case when v_owner then ' (clinic)' else '' end));
        if app.dispatch(o.id, null, 'whatsapp', d.phone, v_msg, 'pm:' || d.id || ':' || v_today, 'doctor_night') is not null then
          insert into notifications (org_id, member_id, kind, title, body, link) values (o.id, d.id, 'summary', 'Day summary', v_msg, '/app/reports');
          n := n + 1;
        end if;
      end if;
    end loop;
  end loop;
  return jsonb_build_object('sent', n);
end $$;

create or replace function public.run_automations_now(org_id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not app.has_perm(run_automations_now.org_id, 'comms.manage') then raise exception 'not allowed'; end if;
  return app.run_automations(run_automations_now.org_id);
end $$;

-- ── 10. Grants ─────────────────────────────────────────────────────────────
grant execute on function public.public_document(text, text), public.public_appointment(text), public.public_appointment_action(text, text, text) to anon, authenticated;
grant execute on function public.update_my_membership(jsonb), public.send_message(uuid, text, text, text, uuid, text, text),
  public.message_delivery(uuid), public.run_automations_now(uuid) to authenticated;
grant execute on all functions in schema app to anon, authenticated;
grant select, insert, update, delete on public.notifications, public.integrations to authenticated;
