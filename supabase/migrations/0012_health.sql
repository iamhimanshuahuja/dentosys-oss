-- ════════════════════════════════════════════════════════════════════════════
-- 0012 · Health check + system status
--   • public.health(): for uptime monitors (UptimeRobot, Better Stack…). Anyone may call it; it reveals no data.
--     Returns {"status":"ok",…} with HTTP 200, or raises → HTTP 4xx/5xx so the monitor alerts you.
--     URL: https://dentosys.in/api/health  (Netlify proxies it to /rest/v1/rpc/health)
--   • public.hq_system_status(): super admin only, the detail behind HQ → System status.
-- Re-runnable.
-- ════════════════════════════════════════════════════════════════════════════

create or replace function app.health_problems() returns text[] language plpgsql stable security definer set search_path = public as $$
declare probs text[] := '{}'; j record; last record;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_net') then probs := array_append(probs, 'pg_net extension missing (messages cannot be sent)'); end if;
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    probs := array_append(probs, 'pg_cron extension missing (reminders and follow-ups will not run)');
  else
    for j in execute $q$select jobid, jobname, active from cron.job where jobname in ('dentosys-automations', 'dentosys-follow-ups')$q$ loop
      if not j.active then probs := array_append(probs, (j.jobname || ' is paused')); continue; end if;
      execute 'select status, start_time from cron.job_run_details where jobid = $1 order by start_time desc limit 1' into last using j.jobid;
      if last.start_time is null then continue; end if;  -- never ran yet (just scheduled)
      if last.start_time < now() - interval '20 minutes' then probs := array_append(probs, (j.jobname || ' has not run for ' || date_trunc('minute', now() - last.start_time)::text)); end if;
      if last.status = 'failed' then probs := array_append(probs, (j.jobname || ' failed on its last run')); end if;
    end loop;
    if (select count(*) from cron.job where jobname in ('dentosys-automations', 'dentosys-follow-ups')) < 2 then probs := array_append(probs, 'a scheduled job is missing (automations / follow-ups)'); end if;
  end if;
  return probs;
end $$;

create or replace function public.health() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare probs text[] := app.health_problems();
begin
  if cardinality(probs) > 0 then
    raise exception 'DentoSys unhealthy: %', array_to_string(probs, '; ') using errcode = 'P0001';
  end if;
  return jsonb_build_object('status', 'ok', 'service', 'dentosys', 'database', 'up', 'jobs', 'running', 'time', now());
end $$;
grant execute on function public.health() to anon, authenticated;

-- Public status page (dentosys.in/status, no login): one up/down line per component. No names, counts or data.
create or replace function public.public_status() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare probs text[] := app.health_problems(); jobs_ok boolean; net_ok boolean;
begin
  net_ok := not exists (select 1 from unnest(probs) x where x like 'pg_net%');
  jobs_ok := not exists (select 1 from unnest(probs) x where x not like 'pg_net%');
  return jsonb_build_object('status', case when cardinality(probs) = 0 then 'ok' else 'degraded' end, 'time', now(),
    'components', jsonb_build_array(
      jsonb_build_object('key', 'database', 'name', 'Database & sign-in', 'ok', true),
      jsonb_build_object('key', 'jobs', 'name', 'Reminders & follow-ups', 'ok', jobs_ok),
      jsonb_build_object('key', 'messaging', 'name', 'WhatsApp sending engine', 'ok', net_ok)));
end $$;
grant execute on function public.public_status() to anon, authenticated;

create or replace function public.hq_system_status() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb := '{}'; jobs jsonb := '[]'; net jsonb := null; ai_key boolean := false; r record;
begin
  if not app.is_superadmin() then raise exception 'not allowed'; end if;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    for r in execute $q$
      select j.jobname, j.schedule, j.active,
             (select d.start_time from cron.job_run_details d where d.jobid = j.jobid order by d.start_time desc limit 1) as last_run,
             (select d.status from cron.job_run_details d where d.jobid = j.jobid order by d.start_time desc limit 1) as last_status,
             (select left(d.return_message, 300) from cron.job_run_details d where d.jobid = j.jobid order by d.start_time desc limit 1) as last_message,
             (select count(*) from cron.job_run_details d where d.jobid = j.jobid and d.status = 'failed' and d.start_time > now() - interval '24 hours') as failed_24h,
             (select count(*) from cron.job_run_details d where d.jobid = j.jobid and d.start_time > now() - interval '24 hours') as runs_24h
      from cron.job j where j.jobname like 'dentosys-%' order by j.jobname$q$ loop
      jobs := jobs || jsonb_build_object('name', r.jobname, 'schedule', r.schedule, 'active', r.active, 'last_run', r.last_run, 'last_status', r.last_status,
                                         'last_message', r.last_message, 'failed_24h', r.failed_24h, 'runs_24h', r.runs_24h);
    end loop;
  end if;
  if to_regclass('net._http_response') is not null then
    execute $q$select jsonb_build_object('total', count(*), 'ok', count(*) filter (where status_code between 200 and 299),
                 'failed', count(*) filter (where error_msg is not null or status_code >= 400)) from net._http_response$q$ into net;
  end if;
  if to_regclass('vault.secrets') is not null then
    execute $q$select exists (select 1 from vault.secrets where name = 'ai_api_key')$q$ into ai_key;
  end if;
  return jsonb_build_object(
    'time', now(),
    'problems', to_jsonb(app.health_problems()),
    'database', jsonb_build_object('version', split_part(version(), ' ', 2), 'size', pg_size_pretty(pg_database_size(current_database())),
                                   'connections', (select count(*) from pg_stat_activity where datname = current_database())),
    'extensions', (select jsonb_object_agg(e, exists (select 1 from pg_extension where extname = e)) from unnest(array['pg_cron', 'pg_net', 'supabase_vault', 'pgcrypto']) e),
    'jobs', jobs,
    'http_recent', net,
    'messages_24h', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from message_logs where created_at > now() - interval '24 hours' group by status) x),
    'messaging_enabled_clinics', (select count(*) from integrations where kind = 'messaging' and coalesce((config ->> 'enabled')::boolean, false)),
    'follow_ups', jsonb_build_object('overdue', (select count(*) from follow_ups where status = 'scheduled' and send_at < now() - interval '15 minutes'),
                                     'failed_24h', (select count(*) from follow_ups where status = 'failed' and updated_at > now() - interval '24 hours'),
                                     'queued', (select count(*) from follow_ups where status = 'scheduled')),
    'ai', jsonb_build_object('key_in_vault', ai_key,
                             'last_24h', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from ai_chat_logs where created_at > now() - interval '24 hours' group by status) x),
                             'last_answer', (select max(created_at) from ai_chat_logs where status = 'answered')),
    'tenants', jsonb_build_object('clinics', (select count(*) from organizations), 'active', (select count(*) from organizations where status = 'active'),
                                  'trial', (select count(*) from organizations where status = 'trial'),
                                  'appointments_today', (select count(*) from appointments where starts_at::date = current_date),
                                  'signups_7d', (select count(*) from organizations where created_at > now() - interval '7 days'),
                                  'leads_new', (select count(*) from leads where status = 'new'))
  );
end $$;
grant execute on function public.hq_system_status() to authenticated;
