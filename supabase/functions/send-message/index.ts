// Supabase Edge Function: send-message
// Sends a WhatsApp / SMS / email using the provider configured in org_features.messaging.config
// and logs it to message_logs. Deploy: supabase functions deploy send-message
// Secrets: WHATSAPP_TOKEN, WHATSAPP_PHONE_ID (Meta Cloud API), MSG91_KEY, RESEND_KEY …
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type, apikey' }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const auth = req.headers.get('Authorization') ?? ''
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } })
  const { patient_id, channel, to, body, subject } = await req.json()
  const { data: patient } = await sb.from('patients').select('org_id').eq('id', patient_id).single()
  if (!patient) return new Response(JSON.stringify({ error: 'patient not found' }), { status: 404, headers: cors })

  let status = 'sent', error: string | null = null, provider_id: string | null = null
  try {
    if (channel === 'whatsapp' && Deno.env.get('WHATSAPP_TOKEN')) {
      const r = await fetch(`https://graph.facebook.com/v20.0/${Deno.env.get('WHATSAPP_PHONE_ID')}/messages`, {
        method: 'POST', headers: { Authorization: `Bearer ${Deno.env.get('WHATSAPP_TOKEN')}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', to: String(to).replace(/\D/g, ''), type: 'text', text: { body } }),
      })
      const j = await r.json(); if (!r.ok) throw new Error(JSON.stringify(j)); provider_id = j.messages?.[0]?.id ?? null
    } else if (channel === 'sms' && Deno.env.get('MSG91_KEY')) {
      const r = await fetch('https://control.msg91.com/api/v5/flow/', { method: 'POST', headers: { authkey: Deno.env.get('MSG91_KEY')!, 'Content-Type': 'application/json' }, body: JSON.stringify({ mobiles: String(to).replace(/\D/g, ''), message: body }) })
      if (!r.ok) throw new Error(await r.text())
    } else if (channel === 'email' && Deno.env.get('RESEND_KEY')) {
      const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${Deno.env.get('RESEND_KEY')}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from: 'DentoSys <noreply@dentosys.in>', to, subject: subject ?? 'Message from your dentist', text: body }) })
      if (!r.ok) throw new Error(await r.text())
    } else { status = 'queued' }   // provider not configured — logged only
  } catch (e) { status = 'failed'; error = String(e) }

  const { data } = await sb.from('message_logs').insert({ org_id: patient.org_id, patient_id, channel, to, body, status, error, provider_id }).select().single()
  return new Response(JSON.stringify(data), { headers: { ...cors, 'Content-Type': 'application/json' } })
})
