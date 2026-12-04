-- ════════════════════════════════════════════════════════════════════════════
-- DentoSys v2 — 0008: AI provider settings from Supabase Vault (alternative to Edge Function secrets).
-- Store once in the SQL editor (your AI provider's key; never commit it):
--   select vault.create_secret('<key>', 'ai_api_key');  -- also ai_provider, ai_model, ai_base_url (optional)
-- Only the service role (the `ai` Edge Function) can read them. Idempotent; no-op where Vault is absent.
-- ════════════════════════════════════════════════════════════════════════════
do $outer$ begin
  if exists (select 1 from pg_extension where extname = 'supabase_vault') then
    execute $f$
      create or replace function public.ai_runtime_config() returns jsonb language sql stable security definer set search_path = '' as $$
        select coalesce(jsonb_object_agg(name, decrypted_secret), '{}'::jsonb)
        from vault.decrypted_secrets where name in ('ai_provider', 'ai_api_key', 'ai_model', 'ai_base_url')
      $$ $f$;
    -- safe check for admins: shows what is set, never the key itself
    execute $f$
      create or replace function public.ai_config_status() returns jsonb language sql stable security definer set search_path = '' as $$
        select jsonb_build_object(
          'provider', max(decrypted_secret) filter (where name = 'ai_provider'),
          'model', max(decrypted_secret) filter (where name = 'ai_model'),
          'base_url', max(decrypted_secret) filter (where name = 'ai_base_url'),
          'key_set', bool_or(name = 'ai_api_key' and length(decrypted_secret) > 10),
          'key_ends', right(max(decrypted_secret) filter (where name = 'ai_api_key'), 4))
        from vault.decrypted_secrets where name like 'ai\_%'
      $$ $f$;
    revoke all on function public.ai_runtime_config() from public, anon, authenticated;
    revoke all on function public.ai_config_status() from public, anon, authenticated;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      grant execute on function public.ai_runtime_config() to service_role;
    end if;
  end if;
end $outer$;
