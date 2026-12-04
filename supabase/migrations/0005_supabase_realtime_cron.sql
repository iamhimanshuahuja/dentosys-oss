-- ════════════════════════════════════════════════════════════════════════════
-- Supabase glue for 0004 (idempotent). Other hosts: use any logical-replication
-- feed for realtime and any scheduler that runs `select app.run_automations()`.
-- ════════════════════════════════════════════════════════════════════════════

-- Realtime on every tenant table, so open screens update when another user changes data.
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
  foreach t in array array['clinics','memberships','roles','org_features','patients','patient_documents','chairs','appointment_types','appointments',
                           'chart_entries','treatments','treatment_plans','plan_items','clinical_notes','medicines','prescriptions','lab_orders',
                           'consent_templates','signed_consents','invoices','invoice_items','payments','expenses','suppliers','inventory_items',
                           'stock_movements','message_templates','automations','message_logs','notifications','leads','organizations','subscriptions'] loop
    if to_regclass('public.' || t) is not null and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- pg_net (outbound HTTP to your messaging provider) and pg_cron (scheduler).
do $$ begin create extension if not exists pg_net; exception when others then raise notice 'pg_net not available: %', sqlerrm; end $$;
do $$ begin create extension if not exists pg_cron; exception when others then raise notice 'pg_cron not available: %', sqlerrm; end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'dentosys-automations';
    perform cron.schedule('dentosys-automations', '*/5 * * * *', 'select app.run_automations()');
  end if;
end $$;
