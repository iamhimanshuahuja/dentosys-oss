-- ════════════════════════════════════════════════════════════════════════════
-- 0024 · Revenue and outstanding dues are for owners (permission revenue.view).
--   • Owners get revenue.view (not admin). Doctors see their own collections; front desk sees no revenue or outstanding totals.
--   • Daily messages carry no money: evening = today's total visits; morning plan goes to clinicians and owners.
--   • Ask AI: clinic-wide money answers only when the user has revenue.view.
-- Redefines app.run_automations (from 0022) and public.ai_clinic_context (from 0021). Idempotent.
-- ════════════════════════════════════════════════════════════════════════════

update public.roles set permissions = array_append(permissions, 'revenue.view')
  where key = 'owner' and not ('revenue.view' = any (permissions));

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
    for d in select m.*, r.key as role_key, (r.key = 'owner' or 'revenue.view' = any (r.permissions)) as sees_revenue from memberships m join roles r on r.id = m.role_id where m.org_id = o.id and m.is_active and m.is_clinician loop
      v_owner := d.sees_revenue;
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
      -- evening: today's total visits only (no money in daily messages)
      if coalesce((cfg ->> 'doctor_night')::boolean, true) and v_hhmm >= coalesce(cfg ->> 'night_time', '21:00') then
        select count(*) into v_pat from appointments
          where (v_owner or doctor_id = d.id) and org_id = o.id and status in ('completed', 'checked_in', 'in_progress') and (starts_at at time zone v_tz)::date = v_today;
        v_msg := app.fill(app.template(o.id, 'doctor_night', 'Good night {{doctor}} 🌙 Today''s total visits{{scope}}: {{visits}}. Rest well!'),
                 jsonb_build_object('doctor', d.full_name, 'visits', v_pat, 'scope', case when v_owner then ' (clinic)' else '' end));
        if app.dispatch(o.id, null, 'whatsapp', d.phone, v_msg, 'vn:' || d.id || ':' || v_today, 'doctor_night') is not null then
          insert into notifications (org_id, member_id, kind, title, body, link) values (o.id, d.id, 'summary', 'Day summary', v_msg, '/app/reports');
          n := n + 1;
        end if;
      end if;
    end loop;

    -- e) other staff (not clinicians). Owners also get the morning plan; everyone non-clinical gets the clinic's visit total, no money.
    for d in select m.*, r.key as role_key, (r.key = 'owner' or 'revenue.view' = any (r.permissions)) as sees_revenue from memberships m join roles r on r.id = m.role_id
        where m.org_id = o.id and m.is_active and not m.is_clinician and coalesce(m.phone, '') <> '' loop
      if d.sees_revenue and coalesce((cfg ->> 'doctor_morning')::boolean, true) and v_hhmm >= coalesce(cfg ->> 'morning_time', '08:00') and v_hhmm < '12:00' then
        select count(*), min(starts_at), max(starts_at) into v_cnt, v_first, v_last from appointments
          where org_id = o.id and status not in ('cancelled', 'no_show') and (starts_at at time zone v_tz)::date = v_today;
        v_msg := case when v_cnt = 0 then app.fill('Good morning {{doctor}} ☀️ No appointments are booked at the clinic today ({{date}}). Have a lovely day!',
                                                   jsonb_build_object('doctor', d.full_name, 'date', to_char(v_today, 'Dy DD Mon')))
          else app.fill(app.template(o.id, 'doctor_morning', 'Good morning {{doctor}} ☀️ Today ({{date}}) you have {{count}} appointment(s). First at {{first}}, last at {{last}}. Have a great day!'),
                 jsonb_build_object('doctor', d.full_name, 'date', to_char(v_today, 'Dy DD Mon'), 'count', v_cnt,
                   'first', to_char(v_first at time zone v_tz, 'HH12:MI AM'), 'last', to_char(v_last at time zone v_tz, 'HH12:MI AM'))) end;
        if app.dispatch(o.id, null, 'whatsapp', d.phone, v_msg, 'pam:' || d.id || ':' || v_today, 'doctor_morning') is not null then
          insert into notifications (org_id, member_id, kind, title, body, link) values (o.id, d.id, 'summary', 'Today''s schedule', v_msg, '/app/calendar');
          n := n + 1;
        end if;
      end if;
      if coalesce((cfg ->> 'doctor_night')::boolean, true) and v_hhmm >= coalesce(cfg ->> 'night_time', '21:00') then
        select count(*) into v_pat from appointments
          where org_id = o.id and status in ('completed', 'checked_in', 'in_progress') and (starts_at at time zone v_tz)::date = v_today;
        v_msg := app.fill(app.template(o.id, 'doctor_night', 'Good night {{doctor}} 🌙 Today''s total visits{{scope}}: {{visits}}. Rest well!'),
                 jsonb_build_object('doctor', d.full_name, 'visits', v_pat, 'scope', ''));
        if app.dispatch(o.id, null, 'whatsapp', d.phone, v_msg, 'vs:' || d.id || ':' || v_today, 'doctor_night') is not null then
          insert into notifications (org_id, member_id, kind, title, body, link) values (o.id, d.id, 'summary', 'Day summary', v_msg, '/app/reports');
          n := n + 1;
        end if;
      end if;
    end loop;
  end loop;
  return jsonb_build_object('sent', n);
end $$;

create or replace function public.ai_clinic_context(p_org uuid, p_clinic uuid default null, p_question text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare tz text; today date; money_ok boolean; clin_ok boolean; words text[]; digits text; o organizations;
begin
  if not (app.is_member(p_org) or app.is_superadmin()) then raise exception 'not a member of this clinic'; end if;
  select * into o from organizations where id = p_org;
  tz := coalesce(nullif(o.settings ->> 'timezone', ''), 'Asia/Kolkata');
  today := (now() at time zone tz)::date;
  money_ok := app.has_perm(p_org, 'revenue.view');
  clin_ok := app.has_perm(p_org, 'clinical.view');
  words := array(select w from regexp_split_to_table(lower(coalesce(p_question, '')), '[^a-z0-9]+') w where length(w) >= 3);
  digits := regexp_replace(coalesce(p_question, ''), '\D', '', 'g');

  return jsonb_strip_nulls(jsonb_build_object(
    'clinic_group', o.name,
    'now', to_char(now() at time zone tz, 'YYYY-MM-DD HH24:MI (Dy)'),
    'branches', (select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'city', c.city)) from clinics c where c.org_id = p_org),
    'branch_filter', (select name from clinics where id = p_clinic),
    'can_see_money', money_ok,
    'doctors_and_staff', (select jsonb_agg(jsonb_build_object('name', m.full_name, 'title', m.title, 'doctor', m.is_clinician))
        from memberships m where m.org_id = p_org and m.is_active),
    'patients_total', (select count(*) from patients where org_id = p_org and (p_clinic is null or clinic_id = p_clinic)),
    'appointments_today', (select jsonb_agg(x) from (
        select to_char(a.starts_at at time zone tz, 'HH24:MI') as time, trim(pt.first_name || ' ' || coalesce(pt.last_name, '')) as patient,
               pt.code, m.full_name as doctor, t.name as type, a.status, a.token_no as token, a.source
        from appointments a join patients pt on pt.id = a.patient_id left join memberships m on m.id = a.doctor_id left join appointment_types t on t.id = a.type_id
        where a.org_id = p_org and (p_clinic is null or a.clinic_id = p_clinic) and (a.starts_at at time zone tz)::date = today
        order by a.starts_at limit 120) x),
    'appointments_tomorrow', (select jsonb_agg(x) from (
        select to_char(a.starts_at at time zone tz, 'HH24:MI') as time, trim(pt.first_name || ' ' || coalesce(pt.last_name, '')) as patient, m.full_name as doctor, a.status
        from appointments a join patients pt on pt.id = a.patient_id left join memberships m on m.id = a.doctor_id
        where a.org_id = p_org and (p_clinic is null or a.clinic_id = p_clinic) and (a.starts_at at time zone tz)::date = today + 1 and a.status not in ('cancelled')
        order by a.starts_at limit 80) x),
    'daily_last_31_days', (select jsonb_agg(x order by x.day desc) from (
        select d::date as day,
          (select count(*) from appointments a where a.org_id = p_org and (p_clinic is null or a.clinic_id = p_clinic) and (a.starts_at at time zone tz)::date = d and a.status not in ('cancelled')) as appointments,
          (select count(*) from appointments a where a.org_id = p_org and (p_clinic is null or a.clinic_id = p_clinic) and (a.starts_at at time zone tz)::date = d and a.status = 'completed') as completed,
          (select count(*) from appointments a where a.org_id = p_org and (p_clinic is null or a.clinic_id = p_clinic) and (a.starts_at at time zone tz)::date = d and a.status = 'no_show') as no_shows,
          (select count(*) from patients pt where pt.org_id = p_org and (p_clinic is null or pt.clinic_id = p_clinic) and (pt.created_at at time zone tz)::date = d) as new_patients,
          case when money_ok then (select coalesce(sum(case when y.kind = 'refund' then -y.amount else y.amount end), 0) from payments y where y.org_id = p_org and (p_clinic is null or y.clinic_id = p_clinic) and y.received_on = d and y.deleted_at is null) end as collected,
          case when money_ok then (select coalesce(sum(i.total), 0) from invoices i where i.org_id = p_org and (p_clinic is null or i.clinic_id = p_clinic) and i.issued_on = d and i.status <> 'void' and i.deleted_at is null) end as billed
        from generate_series(today - 30, today, interval '1 day') d) x),
    'payments_today', case when money_ok then (select jsonb_agg(x) from (
        select trim(pt.first_name || ' ' || coalesce(pt.last_name, '')) as patient, y.amount, y.method, y.kind
        from payments y join patients pt on pt.id = y.patient_id
        where y.org_id = p_org and (p_clinic is null or y.clinic_id = p_clinic) and y.received_on = today and y.deleted_at is null order by y.created_at limit 100) x) end,
    'month_to_date', case when money_ok then jsonb_build_object(
        'collected', (select coalesce(sum(case when kind = 'refund' then -amount else amount end), 0) from payments where org_id = p_org and (p_clinic is null or clinic_id = p_clinic) and received_on >= date_trunc('month', today)::date and deleted_at is null),
        'billed', (select coalesce(sum(total), 0) from invoices where org_id = p_org and (p_clinic is null or clinic_id = p_clinic) and issued_on >= date_trunc('month', today)::date and status <> 'void' and deleted_at is null),
        'expenses', (select coalesce(sum(amount), 0) from expenses where org_id = p_org and (p_clinic is null or clinic_id = p_clinic) and spent_on >= date_trunc('month', today)::date)) end,
    'pending_dues', case when money_ok then jsonb_build_object(
        'total_outstanding', (select coalesce(sum(balance), 0) from invoices where org_id = p_org and (p_clinic is null or clinic_id = p_clinic) and status not in ('void', 'draft', 'paid') and deleted_at is null),
        'top_patients', (select jsonb_agg(x) from (
            select trim(pt.first_name || ' ' || coalesce(pt.last_name, '')) as patient, pt.code, sum(i.balance) as due, min(i.issued_on) as oldest_bill
            from invoices i join patients pt on pt.id = i.patient_id
            where i.org_id = p_org and (p_clinic is null or i.clinic_id = p_clinic) and i.status not in ('void', 'draft', 'paid') and i.balance > 0 and i.deleted_at is null
            group by pt.id order by sum(i.balance) desc limit 15) x)) end,
    'follow_ups_due', case when clin_ok then (select jsonb_agg(x) from (
        select trim(pt.first_name || ' ' || coalesce(pt.last_name, '')) as patient, r.follow_up_on
        from prescriptions r join patients pt on pt.id = r.patient_id
        where r.org_id = p_org and r.follow_up_on between today - 7 and today + 7 and r.status <> 'cancelled'
        order by r.follow_up_on limit 30) x) end,
    'mentioned_patients', (select jsonb_agg(
          case when clin_ok then public.ai_patient_context(x.id, true) - 'org_id' - 'today'
               else jsonb_build_object('patient', jsonb_build_object('name', x.name, 'code', x.code, 'last_visit_at', x.last_visit_at)) end)
        from (
          select pt.id, trim(pt.first_name || ' ' || coalesce(pt.last_name, '')) as name, pt.code, pt.last_visit_at
          from patients pt
          where pt.org_id = p_org and (
                lower(pt.first_name) = any (words) or lower(coalesce(pt.last_name, '')) = any (words)
             or lower(pt.code) = any (words) or position(lower(pt.code) in lower(p_question)) > 0
             or (length(digits) >= 10 and right(regexp_replace(pt.phone, '\D', '', 'g'), 10) = right(digits, 10)))
          order by (lower(pt.first_name) = any (words))::int + (lower(coalesce(pt.last_name, '')) = any (words))::int * 2
                 + (position(lower(pt.code) in lower(p_question)) > 0)::int * 4
                 + (length(digits) >= 10 and right(regexp_replace(pt.phone, '\D', '', 'g'), 10) = right(digits, 10))::int * 4 desc,
                   pt.last_visit_at desc nulls last
          limit 3) x)
  ));
end $$;
