-- ════════════════════════════════════════════════════════════════════════════
-- Supabase-specific glue. This is the ONLY migration tied to Supabase.
-- When moving to another Postgres host, replace this file with equivalents:
--   • profile-on-signup trigger  → call from your auth provider's webhook
--   • storage bucket             → S3 / R2 / GCS + signed URLs
--   • realtime publication       → logical replication / websockets of your choice
--   • pg_cron job                → any scheduler hitting the run-automations function
-- ════════════════════════════════════════════════════════════════════════════

-- 1. Create a profile row whenever someone signs up
create or replace function app.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, email, phone)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''), new.email, coalesce(new.phone, new.raw_user_meta_data ->> 'phone'))
  on conflict (id) do nothing;
  -- link pending staff invites (memberships created with this email/phone)
  update public.memberships set user_id = new.id
  where user_id is null and ((new.email is not null and lower(email) = lower(new.email))
     or (new.phone is not null and right(regexp_replace(phone, '\D', '', 'g'), 10) = right(regexp_replace(new.phone, '\D', '', 'g'), 10)));
  -- link a patient record to a portal login by phone (OTP sign-in)
  if new.phone is not null then
    update public.patients set user_id = new.id
    where user_id is null and right(regexp_replace(phone, '\D', '', 'g'), 10) = right(regexp_replace(new.phone, '\D', '', 'g'), 10);
  end if;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function app.handle_new_user();

-- profiles.id should follow auth.users
alter table public.profiles add constraint profiles_auth_fk foreign key (id) references auth.users(id) on delete cascade;

-- 2. Private storage bucket for X-rays, photos, consent PDFs, receipts
insert into storage.buckets (id, name, public) values ('patient-files', 'patient-files', false) on conflict (id) do nothing;
create policy "patient_files_rw" on storage.objects for all
  using (bucket_id = 'patient-files' and app.is_member((storage.foldername(name))[1]::uuid))
  with check (bucket_id = 'patient-files' and app.has_perm((storage.foldername(name))[1]::uuid, 'documents.manage'));

-- 3. Realtime for live calendar / queue / settings
alter publication supabase_realtime add table public.appointments, public.org_features, public.roles, public.memberships, public.message_logs, public.invoices, public.payments;

-- 4. Automations runner every 5 minutes (enable pg_cron + pg_net in the dashboard first)
-- select cron.schedule('run-automations', '*/5 * * * *', $$
--   select net.http_post(url := 'https://<project>.functions.supabase.co/run-automations',
--                        headers := jsonb_build_object('Authorization', 'Bearer <service-role-key>'));
-- $$);
