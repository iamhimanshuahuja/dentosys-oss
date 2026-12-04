-- ════════════════════════════════════════════════════════════════════════════
-- 0028 · Medical alerts on the printed prescription
--   The prescription print shows a "Medical alert" line (blood thinner, diabetes, high BP, heart condition, pregnancy)
--   worked out in the app from the patient's conditions and regular medicines, so the shared document needs those two
--   fields. Same body as 0027 otherwise. The link only ever shows the patient their own record.
-- ════════════════════════════════════════════════════════════════════════════

create or replace function public.public_document(kind text, token text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_org uuid; v_patient uuid; v_doctor uuid; v_clinic uuid; doc jsonb; extra jsonb := '{}'::jsonb;
begin
  if public_document.kind = 'rx' then
    select to_jsonb(p), p.org_id, p.patient_id, p.doctor_id, p.clinic_id into doc, v_org, v_patient, v_doctor, v_clinic from prescriptions p where p.share_token = public_document.token;
  elsif public_document.kind = 'invoice' then
    select to_jsonb(i), i.org_id, i.patient_id, i.doctor_id, i.clinic_id into doc, v_org, v_patient, v_doctor, v_clinic from invoices i where i.share_token = public_document.token and i.deleted_at is null;
    extra := jsonb_build_object(
      'items', coalesce((select jsonb_agg(to_jsonb(it) order by it.created_at) from invoice_items it where it.invoice_id = (doc ->> 'id')::uuid), '[]'),
      'payments', coalesce((select jsonb_agg(to_jsonb(py) order by py.received_on) from payments py where py.invoice_id = (doc ->> 'id')::uuid and py.deleted_at is null), '[]'));
  end if;
  if doc is null then return null; end if;
  if v_clinic is null then select clinic_id into v_clinic from patients where id = v_patient; end if;
  return jsonb_build_object('kind', public_document.kind, 'doc', doc,
    'org', (select jsonb_build_object('id', o.id, 'name', o.name, 'slug', o.slug, 'logo_url', o.logo_url, 'settings', o.settings) from organizations o where o.id = v_org),
    'clinic', (select to_jsonb(c) from clinics c where c.id = v_clinic),
    'patient', (select jsonb_build_object('id', p.id, 'code', p.code, 'first_name', p.first_name, 'last_name', p.last_name, 'gender', p.gender, 'dob', p.dob, 'phone', p.phone, 'allergies', p.allergies,
                                         'medical_conditions', p.medical_conditions, 'medications', p.medications) from patients p where p.id = v_patient),
    'doctor', (select jsonb_build_object('id', m.id, 'full_name', m.full_name, 'title', m.title, 'specialization', m.specialization, 'qualifications', m.qualifications,
                                         'registration_no', m.registration_no, 'signature_url', m.signature_url, 'phone', m.phone) from memberships m where m.id = v_doctor),
    'billing', app.feature_cfg(v_org, 'billing'), 'rx_cfg', app.feature_cfg(v_org, 'prescriptions'),
    'pay_online', app.feature_cfg(v_org, 'online_payments') is not null) || extra;
end $$;

-- Online payments are switched on or off per clinic by DentoSys HQ (super admin) only, not by the clinic.
-- Direct database sessions and the service role (no user JWT) are not blocked.
-- The clinic owner still enters their own payment keys once it is on (Settings → Online payments).
create or replace function app.guard_hq_features() returns trigger language plpgsql security definer set search_path = public as $$
declare v_role text := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role';
begin
  if new.feature_key not in ('online_payments') then return new; end if;
  if not (case when tg_op = 'INSERT' then new.enabled else new.enabled is distinct from old.enabled end) then return new; end if;
  if v_role is null or v_role in ('service_role', 'supabase_admin') then return new; end if;   -- direct DB session / server
  if app.is_superadmin() then return new; end if;
  raise exception 'Online payments are switched on by DentoSys. Please contact DentoSys support.';
end $$;
drop trigger if exists guard_hq_features on public.org_features;
create trigger guard_hq_features before insert or update on public.org_features for each row execute function app.guard_hq_features();
