-- ════════════════════════════════════════════════════════════════════════════
-- 0027 · Online payment links (Razorpay, Cashfree, Stripe)
--   Keys live in integrations (kind 'payments': provider, key_id, key_secret, webhook_secret). That table is readable
--   only by settings.manage; the Edge Functions read it with the service role, so secrets never reach other staff or patients.
--   Flow: staff (invoice menu, dues reminder) or the patient (Pay online on the public invoice page) →
--         Edge Function payment-link → payment_link_prepare (who may ask, how much) → provider → link kept on the invoice.
--         Provider → Edge Function payment-webhook (signature checked) → payment_online_received → payment row + recalc.
-- ════════════════════════════════════════════════════════════════════════════

alter table public.invoices add column if not exists pay_link text;
alter table public.invoices add column if not exists pay_link_id text;
alter table public.invoices add column if not exists pay_link_amount numeric(12,2);
alter table public.invoices add column if not exists pay_link_at timestamptz;

-- Who may ask for a link and for how much. By invoice id: staff who bill or message patients. By share token: anyone holding
-- the invoice link (the patient). Returns what the Edge Function needs; never the keys.
create or replace function public.payment_link_prepare(p_invoice uuid default null, p_token text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare inv invoices%rowtype; v_cfg jsonb; v_name text; v_phone text; v_clinic text;
begin
  if p_invoice is not null then
    select * into inv from invoices where id = p_invoice and deleted_at is null;
    if inv.id is null or not (app.has_perm(inv.org_id, 'billing.manage') or app.has_perm(inv.org_id, 'comms.send')) then raise exception 'not allowed'; end if;
  elsif coalesce(p_token, '') <> '' then
    select * into inv from invoices where share_token = p_token and deleted_at is null;
    if inv.id is null then raise exception 'Invoice not found'; end if;
  else raise exception 'Invoice not found';
  end if;
  v_cfg := app.feature_cfg(inv.org_id, 'online_payments');
  if v_cfg is null then raise exception 'Online payments are switched off for this clinic'; end if;
  if inv.status not in ('issued', 'partial') or inv.balance <= 0 then raise exception 'Nothing is due on this invoice'; end if;
  select trim(p.first_name || ' ' || coalesce(p.last_name, '')), p.phone into v_name, v_phone from patients p where p.id = inv.patient_id;
  select o.name into v_clinic from organizations o where o.id = inv.org_id;
  return jsonb_build_object('org_id', inv.org_id, 'invoice_id', inv.id, 'number', inv.number, 'amount', inv.balance,
    'patient_name', v_name, 'phone', v_phone, 'clinic', v_clinic, 'return_url', app.app_url(inv.org_id) || '/d/invoice/' || inv.share_token,
    'existing', case when inv.pay_link is not null and inv.pay_link_amount = inv.balance then
      jsonb_build_object('url', inv.pay_link, 'at', inv.pay_link_at) end);
end $$;
grant execute on function public.payment_link_prepare(uuid, text) to anon, authenticated;

-- Called only by the webhook (service role) after the provider's signature is checked. Safe to repeat: one row per reference.
create or replace function public.payment_online_received(p_org uuid, p_invoice uuid, p_amount numeric, p_reference text, p_provider text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare inv invoices%rowtype; v_id uuid; v_tz text;
begin
  select * into inv from invoices where id = p_invoice and org_id = p_org;
  if inv.id is null then raise exception 'invoice not found'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'bad amount'; end if;
  select id into v_id from payments where invoice_id = inv.id and reference = p_reference and deleted_at is null;
  if v_id is not null then return jsonb_build_object('id', v_id, 'duplicate', true); end if;
  select coalesce(nullif(settings ->> 'timezone', ''), 'Asia/Kolkata') into v_tz from organizations where id = p_org;
  insert into payments (org_id, clinic_id, patient_id, invoice_id, amount, method, kind, reference, received_on, notes)
  values (inv.org_id, inv.clinic_id, inv.patient_id, inv.id, p_amount, 'online', 'payment', p_reference, (now() at time zone v_tz)::date, 'Paid online via ' || p_provider)
  returning id into v_id;
  perform app.recalc_invoice(inv.id);
  update invoices set pay_link = null, pay_link_id = null, pay_link_amount = null, pay_link_at = null where id = inv.id;
  insert into notifications (org_id, clinic_id, kind, title, body, link)
  values (inv.org_id, inv.clinic_id, 'payment', 'Paid online · ' || inv.number, '₹' || to_char(p_amount, 'FM99,99,99,990.00') || ' received via ' || p_provider, '/app/billing/' || inv.id);
  return jsonb_build_object('id', v_id, 'duplicate', false);
end $$;
revoke all on function public.payment_online_received(uuid, uuid, numeric, text, text) from public, anon, authenticated;

-- Settings → Online payments: save keys without sending the secrets back. Blank secret = keep the saved one.
create or replace function public.save_payment_keys(p_org uuid, p_provider text, p_key_id text, p_key_secret text default null, p_webhook_secret text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_old jsonb; v_new jsonb;
begin
  if not (app.has_perm(p_org, 'settings.manage') or app.is_superadmin()) then raise exception 'not allowed'; end if;
  if p_provider not in ('razorpay', 'cashfree', 'stripe') then raise exception 'Choose Razorpay, Cashfree or Stripe'; end if;
  select config into v_old from integrations where org_id = p_org and kind = 'payments';
  v_new := jsonb_build_object('provider', p_provider, 'key_id', btrim(coalesce(p_key_id, '')),
    'key_secret', coalesce(nullif(btrim(p_key_secret), ''), v_old ->> 'key_secret', ''),
    'webhook_secret', coalesce(nullif(btrim(p_webhook_secret), ''), v_old ->> 'webhook_secret', ''));
  insert into integrations (org_id, kind, config) values (p_org, 'payments', v_new)
  on conflict (org_id, kind) do update set config = excluded.config, updated_at = now();
  return payment_keys_status(p_org);
end $$;

-- What the settings screen may show: which keys are set, never the secrets themselves.
create or replace function public.payment_keys_status(p_org uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c jsonb;
begin
  if not (app.has_perm(p_org, 'settings.manage') or app.is_superadmin()) then raise exception 'not allowed'; end if;
  select config into c from integrations where org_id = p_org and kind = 'payments';
  return jsonb_build_object('provider', coalesce(c ->> 'provider', 'razorpay'), 'key_id', coalesce(c ->> 'key_id', ''),
    'has_secret', coalesce(c ->> 'key_secret', '') <> '', 'has_webhook_secret', coalesce(c ->> 'webhook_secret', '') <> '');
end $$;
grant execute on function public.save_payment_keys(uuid, text, text, text, text), public.payment_keys_status(uuid) to authenticated;

-- The shared invoice page shows "Pay online" when the clinic has online payments on (same body as 0021 plus pay_online).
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
    'patient', (select jsonb_build_object('id', p.id, 'code', p.code, 'first_name', p.first_name, 'last_name', p.last_name, 'gender', p.gender, 'dob', p.dob, 'phone', p.phone, 'allergies', p.allergies) from patients p where p.id = v_patient),
    'doctor', (select jsonb_build_object('id', m.id, 'full_name', m.full_name, 'title', m.title, 'specialization', m.specialization, 'qualifications', m.qualifications,
                                         'registration_no', m.registration_no, 'signature_url', m.signature_url, 'phone', m.phone) from memberships m where m.id = v_doctor),
    'billing', app.feature_cfg(v_org, 'billing'), 'rx_cfg', app.feature_cfg(v_org, 'prescriptions'),
    'pay_online', app.feature_cfg(v_org, 'online_payments') is not null) || extra;
end $$;
