-- ════════════════════════════════════════════════════════════════════════
-- 0022 · Doctor night summary ignores soft-deleted payments.
-- Re-creates app.run_automations exactly as in 0004, changing only the payments sum
-- (added: py.deleted_at is null). 0004 is already applied, so the function is replaced here.
-- ════════════════════════════════════════════════════════════════════════

create or replace function app.run_automations(p_only_org uuid default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o record; a record; d record; cfg jsonb; rev jsonb; v_tz text; v_now_local timestamp; v_today date; v_url text; n int := 0;
  v_first timestamptz; v_last timestamptz; v_cnt int; v_pat int; v_amt numeric; v_owner boolean; v_msg text; v_hhmm text;
begin
  -- refresh delivery status for recent provider calls
  if to_regclass('net._http_response') is not null then
    execute $q$ update message_logs ml set status = case when r.status_code between 200 and 299 then 'delivered' else 'failed' end,
                 error = case when r.status_code between 200 and 299 then null else 'HTTP ' || r.status_code end
               from net._http_response r where ml.status = 'sent' and ml.provider_id ~ '^\d+$' and r.id = ml.provider_id::bigint and r.status_code is not null $q$;
  end if;

  for o in select * from organizations where status in ('trial', 'active') and (p_only_org is null or id = p_only_org) loop
    cfg := app.feature_cfg(o.id, 'automations');
    if cfg is null then continue; end if;
    v_tz := coalesce(o.settings ->> 'timezone', 'Asia/Kolkata');
    v_now_local := now() at time zone v_tz;
    v_today := v_now_local::date;
    v_url := app.app_url(o.id);

    -- a) appointment reminders with one-click confirm link
    if coalesce((cfg ->> 'reminders')::boolean, true) then
      for a in select ap.*, p.first_name, p.phone, c.name as clinic_name, m.full_name as doctor_name from appointments ap
                 join patients p on p.id = ap.patient_id join clinics c on c.id = ap.clinic_id left join memberships m on m.id = ap.doctor_id
               where ap.org_id = o.id and ap.status in ('scheduled', 'confirmed') and ap.reminded_at is null
                 and ap.starts_at > now() and ap.starts_at <= now() + make_interval(hours => coalesce((cfg ->> 'reminder_hours')::int, 24)) loop
        perform app.dispatch(o.id, a.patient_id, 'whatsapp', a.phone,
          app.fill(app.template(o.id, 'appointment_reminder', 'Hi {{name}}, a reminder of your appointment at {{clinic}} with {{doctor}} on {{when}}. Tap to confirm or reschedule: {{link}}'),
            jsonb_build_object('name', a.first_name, 'clinic', a.clinic_name, 'doctor', coalesce(a.doctor_name, 'your dentist'), 'when', to_char(a.starts_at at time zone v_tz, 'Dy DD Mon, HH12:MI AM'), 'link', v_url || '/c/' || a.confirm_token)),
          'reminder:' || a.id, 'appointment_reminder', v_url || '/c/' || a.confirm_token);
        update appointments set reminded_at = now() where id = a.id; n := n + 1;
      end loop;
    end if;

    -- b) follow-up reminders (prescription "next visit") with one-click booking link
    if coalesce((cfg ->> 'follow_ups')::boolean, true) then
      for a in select rx.id, rx.patient_id, rx.follow_up_on, p.first_name, p.phone from prescriptions rx join patients p on p.id = rx.patient_id
               where rx.org_id = o.id and rx.follow_up_on = v_today + coalesce((cfg ->> 'follow_up_days_before')::int, 1)
                 and not exists (select 1 from appointments x where x.patient_id = rx.patient_id and x.status not in ('cancelled', 'no_show') and (x.starts_at at time zone v_tz)::date between v_today and rx.follow_up_on + 3) loop
        perform app.dispatch(o.id, a.patient_id, 'whatsapp', a.phone,
          app.fill(app.template(o.id, 'follow_up', 'Hi {{name}}, your follow-up visit at {{clinic}} is due on {{date}}. Book your slot in one tap: {{link}}'),
            jsonb_build_object('name', a.first_name, 'clinic', o.name, 'date', to_char(a.follow_up_on, 'DD Mon'), 'link', v_url || '/book/' || o.slug || '?p=' || a.patient_id || '&d=' || a.follow_up_on)),
          'followup:' || a.id, 'follow_up', v_url || '/book/' || o.slug);
        n := n + 1;
      end loop;
    end if;

    -- c) Google review request after a completed visit
    rev := app.feature_cfg(o.id, 'reviews');
    if rev is not null and coalesce(rev ->> 'review_url', '') <> '' then
      for a in select ap.id, ap.patient_id, p.first_name, p.phone from appointments ap join patients p on p.id = ap.patient_id
               where ap.org_id = o.id and ap.status = 'completed'
                 and ap.updated_at <= now() - make_interval(mins => coalesce((rev ->> 'delay_minutes')::int, 120))
                 and ap.updated_at > now() - interval '3 days'
                 and not exists (select 1 from message_logs ml where ml.org_id = o.id and ml.patient_id = ap.patient_id and ml.kind = 'review_request' and ml.sent_at > now() - interval '60 days') loop
        perform app.dispatch(o.id, a.patient_id, 'whatsapp', a.phone,
          app.fill(app.template(o.id, 'review_request', 'Hi {{name}} 😊 Thank you for visiting {{clinic}} today! We hope you are smiling brighter. If you have a minute, a Google review would mean a lot to our team: {{link}}'),
            jsonb_build_object('name', a.first_name, 'clinic', o.name, 'link', rev ->> 'review_url')),
          'review:' || a.id, 'review_request', rev ->> 'review_url');
        n := n + 1;
      end loop;
    end if;

    -- d) doctor morning brief & night summary (to each active clinician's mobile + in-app)
    v_hhmm := to_char(v_now_local, 'HH24:MI');
    for d in select m.*, r.key as role_key from memberships m join roles r on r.id = m.role_id where m.org_id = o.id and m.is_active and m.is_clinician loop
      v_owner := d.role_key in ('owner', 'admin');
      if coalesce((cfg ->> 'doctor_morning')::boolean, true) and v_hhmm >= coalesce(cfg ->> 'morning_time', '08:00') and v_hhmm < '12:00' then
        select count(*), min(starts_at), max(starts_at) into v_cnt, v_first, v_last from appointments
          where doctor_id = d.id and status not in ('cancelled', 'no_show') and (starts_at at time zone v_tz)::date = v_today;
        v_msg := case when v_cnt = 0 then app.fill('Good morning {{doctor}} ☀️ No appointments booked for you today ({{date}}). Have a lovely day!',
                                                   jsonb_build_object('doctor', d.full_name, 'date', to_char(v_today, 'Dy DD Mon')))
          else app.fill(app.template(o.id, 'doctor_morning', 'Good morning {{doctor}} ☀️ Today ({{date}}) you have {{count}} appointment(s). First at {{first}}, last at {{last}}. Have a great day!'),
                 jsonb_build_object('doctor', d.full_name, 'date', to_char(v_today, 'Dy DD Mon'), 'count', v_cnt,
                   'first', to_char(v_first at time zone v_tz, 'HH12:MI AM'), 'last', to_char(v_last at time zone v_tz, 'HH12:MI AM'))) end;
        if app.dispatch(o.id, null, 'whatsapp', d.phone, v_msg, 'am:' || d.id || ':' || v_today, 'doctor_morning') is not null then
          insert into notifications (org_id, member_id, kind, title, body, link) values (o.id, d.id, 'summary', 'Today''s schedule', v_msg, '/app/calendar');
          n := n + 1;
        end if;
      end if;
      if coalesce((cfg ->> 'doctor_night')::boolean, true) and v_hhmm >= coalesce(cfg ->> 'night_time', '21:00') then
        select count(distinct patient_id) into v_pat from appointments
          where (v_owner or doctor_id = d.id) and org_id = o.id and status in ('completed', 'checked_in', 'in_progress') and (starts_at at time zone v_tz)::date = v_today;
        select coalesce(sum(case when py.kind = 'refund' then -py.amount else py.amount end), 0) into v_amt from payments py left join invoices i on i.id = py.invoice_id
          where py.org_id = o.id and py.received_on = v_today and py.deleted_at is null and (v_owner or i.doctor_id = d.id);
        v_msg := app.fill(app.template(o.id, 'doctor_night', 'Good night {{doctor}} 🌙 Today''s summary{{scope}}: {{patients}} patient(s) seen, ₹{{amount}} collected. Rest well!'),
                 jsonb_build_object('doctor', d.full_name, 'patients', v_pat, 'amount', to_char(v_amt, 'FM99,99,99,990'), 'scope', case when v_owner then ' (clinic)' else '' end));
        if app.dispatch(o.id, null, 'whatsapp', d.phone, v_msg, 'pm:' || d.id || ':' || v_today, 'doctor_night') is not null then
          insert into notifications (org_id, member_id, kind, title, body, link) values (o.id, d.id, 'summary', 'Day summary', v_msg, '/app/reports');
          n := n + 1;
        end if;
      end if;
    end loop;
  end loop;
  return jsonb_build_object('sent', n);
end $$;
