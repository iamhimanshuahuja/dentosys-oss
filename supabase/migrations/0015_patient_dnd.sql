-- ════════════════════════════════════════════════════════════════════════════
-- DentoSys v2 — 0015: patient "do not disturb" (message opt-outs).
--   1. patients.dnd_all   — no messages of any kind (reminders, follow-ups, Rx, bills, campaigns)
--   2. patients.dnd_promo — no promotional messages only (campaigns, coupons, review requests)
--   Both are off by default. app.dispatch (every patient message: automations, follow-ups, manual and
--   campaign sends) checks them before anything is queued, and logs the message as 'opted_out'.
-- Idempotent.
-- ════════════════════════════════════════════════════════════════════════════

alter table public.patients add column if not exists dnd_all boolean not null default false;
alter table public.patients add column if not exists dnd_promo boolean not null default false;

-- message_logs gets a status for messages that were not sent because of an opt-out
alter table public.message_logs drop constraint if exists message_logs_status_check;
alter table public.message_logs add constraint message_logs_status_check
  check (status in ('queued', 'sent', 'delivered', 'read', 'failed', 'opted_out'));

-- Which message kinds count as promotional. Add new marketing kinds here.
create or replace function app.is_promotional(p_kind text) returns boolean language sql immutable as $$
  select coalesce(p_kind, '') in ('campaign', 'coupon', 'review_request')
$$;

create or replace function app.dispatch(p_org uuid, p_patient uuid, p_channel text, p_to text, p_body text,
                                        p_ref text default null, p_kind text default null, p_link text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  cfg jsonb; v_id uuid; v_req bigint; v_digits text; v_to text; v_url text; v_body text; v_headers jsonb; v_vars jsonb; v_status text := 'queued'; v_err text;
  v_dnd_all boolean; v_dnd_promo boolean;
begin
  if p_ref is not null and exists (select 1 from message_logs where org_id = p_org and ref = p_ref) then return null; end if;

  -- patient opt-outs: log the message as opted out and send nothing
  if p_patient is not null then
    select p.dnd_all, p.dnd_promo into v_dnd_all, v_dnd_promo from patients p where p.id = p_patient;
    if coalesce(v_dnd_all, false) or (coalesce(v_dnd_promo, false) and app.is_promotional(p_kind)) then
      insert into message_logs (org_id, patient_id, channel, "to", body, status, sent_at, ref, kind, error)
        values (p_org, p_patient, coalesce(p_channel, 'whatsapp'), coalesce(p_to, ''), p_body, 'opted_out', now(), p_ref, p_kind,
                'Patient has opted out of ' || case when coalesce(v_dnd_all, false) then 'all messages' else 'promotional messages' end)
        returning id into v_id;
      return v_id;
    end if;
  end if;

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
