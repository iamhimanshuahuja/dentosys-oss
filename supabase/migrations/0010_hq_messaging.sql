-- ════════════════════════════════════════════════════════════════════════════
-- DentoSys v2 — 0010: HQ messaging to leads (super admin only).
--   • platform_settings: DentoSys-wide settings; id 'messaging' holds the HQ sender
--     (same shape as a clinic's integrations.config: url, method, headers, body, …).
--   • lead_messages: every WhatsApp/SMS sent to a lead (or as a test), with delivery status.
--   • hq_send_lead_messages / hq_send_test / hq_message_delivery: super admin RPCs.
-- Leads with status 'new' move to 'contacted' when messaged. Idempotent.
-- ════════════════════════════════════════════════════════════════════════════
create table if not exists public.platform_settings (
  id text primary key,
  value jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.lead_messages (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid references public.leads(id) on delete cascade,
  "to" text not null default '',
  body text not null default '',
  status text not null default 'queued' check (status in ('queued', 'sent', 'delivered', 'failed')),
  provider_id text,
  error text,
  sent_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists lead_messages_lead on public.lead_messages (lead_id, created_at desc);

alter table public.platform_settings enable row level security;
alter table public.lead_messages enable row level security;
drop policy if exists "platform_settings_admin" on public.platform_settings;
create policy "platform_settings_admin" on public.platform_settings for all using (app.is_superadmin()) with check (app.is_superadmin());
drop policy if exists "lead_messages_read" on public.lead_messages;
create policy "lead_messages_read" on public.lead_messages for select using (app.is_superadmin());

drop trigger if exists touch_platform_settings on public.platform_settings;
create trigger touch_platform_settings before update on public.platform_settings for each row execute function app.touch();
drop trigger if exists touch_lead_messages on public.lead_messages;
create trigger touch_lead_messages before update on public.lead_messages for each row execute function app.touch();

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'lead_messages') then
    alter publication supabase_realtime add table public.lead_messages;
  end if;
end $$;

-- Send one message through the HQ sender. Same templating as app.dispatch (0004).
create or replace function app.hq_dispatch(p_lead uuid, p_to text, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare cfg jsonb; v_id uuid; v_req bigint; v_digits text; v_to text; v_url text; v_body text; v_headers jsonb; v_vars jsonb;
        v_status text := 'queued'; v_err text; l leads;
begin
  select * into l from leads where id = p_lead;
  insert into lead_messages (lead_id, "to", body, status, sent_by) values (p_lead, coalesce(p_to, ''), p_body, 'queued', app.uid()) returning id into v_id;
  select value into cfg from platform_settings where id = 'messaging';
  if cfg is null or not coalesce((cfg ->> 'enabled')::boolean, false) or coalesce(cfg ->> 'url', '') = '' or coalesce(p_to, '') = ''
     or to_regnamespace('net') is null then return v_id; end if;
  v_digits := regexp_replace(p_to, '\D', '', 'g');
  v_to := case when length(v_digits) = 10 then coalesce(nullif(cfg ->> 'country_code', ''), '91') || v_digits else v_digits end;
  v_vars := jsonb_build_object('to', v_to, 'to_local', right(v_digits, 10), 'message', p_body, 'link', '',
                               'name', coalesce(split_part(regexp_replace(coalesce(l.name, ''), '^\s*(dr|mr|mrs|ms|prof)\.?\s+', '', 'i'), ' ', 1), ''), 'clinic', coalesce(l.clinic_name, ''), 'channel', 'whatsapp');
  begin
    v_headers := coalesce(nullif(cfg ->> 'headers', '')::jsonb, '{}'::jsonb) || jsonb_build_object('Content-Type', 'application/json');
    v_url := app.fill(cfg ->> 'url', (select jsonb_object_agg(key, app.urlencode(value)) from jsonb_each_text(v_vars)));
    if upper(coalesce(cfg ->> 'method', 'POST')) = 'GET' then
      execute 'select net.http_get(url := $1, headers := $2)' into v_req using v_url, v_headers;
    else
      v_body := app.fill(coalesce(nullif(cfg ->> 'body', ''), '{"to":"{{to}}","message":"{{message}}"}'),
                         (select jsonb_object_agg(key, app.json_inner(value)) from jsonb_each_text(v_vars)));
      execute 'select net.http_post(url := $1, body := $2, headers := $3)' into v_req using v_url, v_body::jsonb, v_headers;
    end if;
    v_status := 'sent';
  exception when others then v_status := 'failed'; v_err := sqlerrm;
  end;
  update lead_messages set status = v_status, provider_id = v_req::text, error = v_err where id = v_id;
  return v_id;
end $$;

-- Super admin: message one or more leads. {{name}} {{clinic}} {{city}} are filled per lead.
create or replace function public.hq_send_lead_messages(p_lead_ids uuid[], p_body text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare l leads; v_id uuid; v_text text; n_sent int := 0; n_queued int := 0; n_failed int := 0; n_skipped int := 0; st text;
begin
  if not app.is_superadmin() then raise exception 'not allowed'; end if;
  if coalesce(trim(p_body), '') = '' then raise exception 'Write a message first'; end if;
  if coalesce(array_length(p_lead_ids, 1), 0) > 100 then raise exception 'Send to at most 100 leads at a time'; end if;
  for l in select * from leads where id = any (p_lead_ids) loop
    if coalesce(l.phone, '') = '' then n_skipped := n_skipped + 1; continue; end if;
    v_text := replace(replace(replace(p_body, '{{name}}', coalesce(nullif(split_part(regexp_replace(coalesce(l.name, ''), '^\s*(dr|mr|mrs|ms|prof)\.?\s+', '', 'i'), ' ', 1), ''), 'there')),
                      '{{clinic}}', coalesce(nullif(l.clinic_name, ''), 'your clinic')), '{{city}}', coalesce(l.city, ''));
    v_id := app.hq_dispatch(l.id, l.phone, v_text);
    select status into st from lead_messages where id = v_id;
    if st = 'sent' then n_sent := n_sent + 1; elsif st = 'queued' then n_queued := n_queued + 1; else n_failed := n_failed + 1; end if;
    if st <> 'failed' and l.status = 'new' then update leads set status = 'contacted' where id = l.id; end if;
  end loop;
  return jsonb_build_object('sent', n_sent, 'queued', n_queued, 'failed', n_failed, 'skipped', n_skipped);
end $$;

create or replace function public.hq_send_test(p_to text, p_body text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not app.is_superadmin() then raise exception 'not allowed'; end if;
  v_id := app.hq_dispatch(null, p_to, coalesce(nullif(p_body, ''), '✅ Test from DentoSys HQ: lead messaging is connected.'));
  return (select to_jsonb(m) from lead_messages m where m.id = v_id);
end $$;

create or replace function public.hq_message_delivery(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m lead_messages; r record;
begin
  if not app.is_superadmin() then raise exception 'not allowed'; end if;
  select * into m from lead_messages where id = p_id;
  if m.id is null then raise exception 'not found'; end if;
  if m.provider_id is not null and to_regclass('net._http_response') is not null then
    execute 'select status_code, left(content::text, 400) as content, error_msg from net._http_response where id = $1' into r using m.provider_id::bigint;
    if r is not null and r.status_code is not null then
      update lead_messages set status = case when r.status_code between 200 and 299 then 'delivered' else 'failed' end,
        error = case when r.status_code between 200 and 299 then null else 'HTTP ' || r.status_code || ': ' || coalesce(r.content, r.error_msg, '') end
      where id = m.id;
      return jsonb_build_object('status', case when r.status_code between 200 and 299 then 'delivered' else 'failed' end, 'http', r.status_code, 'response', r.content);
    elsif r is not null and r.error_msg is not null then
      update lead_messages set status = 'failed', error = r.error_msg where id = m.id;
      return jsonb_build_object('status', 'failed', 'error', r.error_msg);
    end if;
  end if;
  return jsonb_build_object('status', m.status, 'error', m.error);
end $$;

revoke all on function app.hq_dispatch(uuid, text, text) from public, anon, authenticated;
grant execute on function public.hq_send_lead_messages(uuid[], text) to authenticated;
grant execute on function public.hq_send_test(text, text) to authenticated;
grant execute on function public.hq_message_delivery(uuid) to authenticated;
