-- ════════════════════════════════════════════════════════════════════════════
-- 0023 · WhatsApp attachments (prescription PDFs, images) sent as files, not links.
--   The file itself is never stored: the browser sends it to the Edge Function `send-attachment`, which forwards it to the
--   clinic's WhatsApp provider from memory and discards it. The database keeps only the log line and the file NAME.
--   This function runs first: it checks the sender's permission, honours patient opt-outs, adds the automated-message
--   notice (same text as app.dispatch, 0016), writes the log row and returns the number to send to.
--   Provider keys stay server-side: the Edge Function reads them with the service role, never this function's caller.
-- ════════════════════════════════════════════════════════════════════════════

alter table public.message_logs add column if not exists attachment_name text;

create or replace function public.attachment_prepare(
  p_patient uuid default null, p_org uuid default null, p_to text default null,
  p_caption text default '', p_kind text default 'attachment', p_file_name text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := p_org; v_to text := p_to; v_body text := coalesce(p_caption, ''); v_cc text; v_digits text;
  v_dnd_all boolean; v_dnd_promo boolean; v_clinic_name text; v_clinic_phone text; v_id uuid; v_cfg jsonb;
begin
  if p_patient is not null then
    select pt.org_id, coalesce(v_to, pt.phone) into v_org, v_to from patients pt where pt.id = p_patient;
  end if;
  if v_org is null or not app.has_perm(v_org, 'comms.send') then raise exception 'not allowed'; end if;
  if coalesce(v_to, '') = '' then raise exception 'This patient has no phone number'; end if;
  if coalesce(btrim(p_file_name), '') = '' then raise exception 'No file to send'; end if;

  -- same footer app.dispatch adds to every patient message (0016)
  if p_patient is not null then
    select c.name, c.phone into v_clinic_name, v_clinic_phone from patients pt join clinics c on c.id = pt.clinic_id where pt.id = p_patient;
    v_body := v_body || E'\n\n— This is an automated message from ' || coalesce(v_clinic_name, 'your clinic') || '. Please do not reply to or call this number.'
      || case when coalesce(v_clinic_phone, '') <> '' then ' For appointments, call the clinic on ' || v_clinic_phone || ' only.' else ' For appointments, contact the clinic directly.' end;

    select pt.dnd_all, pt.dnd_promo into v_dnd_all, v_dnd_promo from patients pt where pt.id = p_patient;
    if coalesce(v_dnd_all, false) or (coalesce(v_dnd_promo, false) and app.is_promotional(p_kind)) then
      insert into message_logs (org_id, patient_id, channel, "to", body, status, sent_at, kind, attachment_name, error)
        values (v_org, p_patient, 'whatsapp', v_to, v_body, 'opted_out', now(), p_kind, p_file_name,
                'Patient has opted out of ' || case when coalesce(v_dnd_all, false) then 'all messages' else 'promotional messages' end)
        returning id into v_id;
      return jsonb_build_object('log_id', v_id, 'opted_out', true);
    end if;
  end if;

  select config into v_cfg from integrations where org_id = v_org and kind = 'messaging';
  v_cc := coalesce(nullif(v_cfg ->> 'country_code', ''), '91');
  v_digits := regexp_replace(v_to, '\D', '', 'g');
  insert into message_logs (org_id, patient_id, channel, "to", body, status, sent_at, kind, attachment_name)
    values (v_org, p_patient, 'whatsapp', v_to, v_body, 'queued', now(), coalesce(p_kind, 'attachment'), p_file_name)
    returning id into v_id;
  return jsonb_build_object('log_id', v_id, 'org_id', v_org, 'caption', v_body,
                            'to', case when length(v_digits) = 10 then v_cc || v_digits else v_digits end);
end $$;

revoke execute on function public.attachment_prepare(uuid, uuid, text, text, text, text) from public, anon;
grant execute on function public.attachment_prepare(uuid, uuid, text, text, text, text) to authenticated;
