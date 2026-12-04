// Supabase Edge Function: run-automations (schedule every 5 min with pg_cron — see 0003_supabase.sql)
// For each active automation, finds patients whose trigger time falls in the last window and sends the template.
import { createClient } from 'npm:@supabase/supabase-js@2'

const WINDOW_MIN = 5
const render = (t: string, v: Record<string, unknown>) => t.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => String(v[k] ?? ''))

Deno.serve(async () => {
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const now = Date.now()
  const { data: autos } = await sb.from('automations').select('*, message_templates(*), organizations!inner(name, slug, status)').eq('is_active', true)
  let sent = 0
  for (const a of autos ?? []) {
    if (!['trial', 'active'].includes(a.organizations.status)) continue
    const { data: feat } = await sb.from('org_features').select('enabled').eq('org_id', a.org_id).eq('feature_key', 'automations').maybeSingle()
    if (feat && !feat.enabled) continue
    // target instant = event time + offset → event window = [now - offset - WINDOW, now - offset]
    const from = new Date(now - a.offset_minutes * 60000 - WINDOW_MIN * 60000).toISOString()
    const to = new Date(now - a.offset_minutes * 60000).toISOString()
    let rows: { patient_id: string; starts_at?: string }[] = []
    if (a.trigger === 'appointment_reminder') rows = (await sb.from('appointments').select('patient_id, starts_at').eq('org_id', a.org_id).in('status', ['scheduled', 'confirmed']).gte('starts_at', from).lt('starts_at', to)).data ?? []
    if (a.trigger === 'appointment_missed') rows = (await sb.from('appointments').select('patient_id, starts_at').eq('org_id', a.org_id).eq('status', 'no_show').gte('ends_at', from).lt('ends_at', to)).data ?? []
    if (a.trigger === 'treatment_completed' || a.trigger === 'review_request') rows = (await sb.from('appointments').select('patient_id, starts_at').eq('org_id', a.org_id).eq('status', 'completed').gte('ends_at', from).lt('ends_at', to)).data ?? []
    // birthday / recall / payment_due: daily jobs — implement with date filters as needed
    for (const r of rows) {
      const { data: p } = await sb.from('patients').select('id, first_name, phone, email').eq('id', r.patient_id).single()
      if (!p) continue
      const body = render(a.message_templates.body, { patient_name: p.first_name, clinic_name: a.organizations.name, time: r.starts_at ? new Date(r.starts_at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '', booking_link: `https://dentosys.in/book/${a.organizations.slug}` })
      for (const channel of a.channels) {
        await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/send-message`, { method: 'POST', headers: { Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ patient_id: p.id, channel, to: channel === 'email' ? p.email : p.phone, body }) })
        sent++
      }
    }
  }
  return new Response(JSON.stringify({ ok: true, sent }), { headers: { 'Content-Type': 'application/json' } })
})
