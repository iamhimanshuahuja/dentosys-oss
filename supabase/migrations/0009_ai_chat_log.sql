-- ════════════════════════════════════════════════════════════════════════════
-- DentoSys v2 — 0009: AI chat history for super admin review (30 days).
-- Every Ask AI question (answered, off-topic or failed) and every patient brief is logged by the `ai`
-- Edge Function (service role). Only super admins can read it (HQ → AI history). Rows older than
-- 30 days are deleted daily by pg_cron, and on every insert as a fallback. Idempotent.
-- ════════════════════════════════════════════════════════════════════════════
create table if not exists public.ai_chat_logs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  clinic_id uuid,
  user_id uuid,
  member_name text,
  kind text not null check (kind in ('chat', 'summary')),
  status text not null check (status in ('answered', 'off_topic', 'error', 'limit')),
  question text,
  answer text,
  patient_id uuid,
  patient_codes text[] not null default '{}',
  model text,
  ms int,
  created_at timestamptz not null default now()
);
create index if not exists ai_chat_logs_created on public.ai_chat_logs (created_at desc);
create index if not exists ai_chat_logs_org on public.ai_chat_logs (org_id, created_at desc);

alter table public.ai_chat_logs enable row level security;
drop policy if exists "ai_chat_logs_read" on public.ai_chat_logs;
create policy "ai_chat_logs_read" on public.ai_chat_logs for select using (app.is_superadmin());
-- no write policies: the Edge Function writes with the service role

create or replace function app.ai_chat_logs_trim() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if random() < 0.05 then delete from ai_chat_logs where created_at < now() - interval '30 days'; end if;
  return null;
end $$;
drop trigger if exists trim_ai_chat_logs on public.ai_chat_logs;
create trigger trim_ai_chat_logs after insert on public.ai_chat_logs for each statement execute function app.ai_chat_logs_trim();

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'dentosys-ai-log-retention';
    perform cron.schedule('dentosys-ai-log-retention', '15 3 * * *', $c$delete from public.ai_chat_logs where created_at < now() - interval '30 days'$c$);
  end if;
end $$;
