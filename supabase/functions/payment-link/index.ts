// Supabase Edge Function: payment-link
// Makes (or reuses) an online payment link for an invoice's balance with the clinic's own Razorpay, Cashfree or Stripe account.
//
// Called by staff signed in ({ invoice_id }) or by the patient from the public invoice page ({ token } = invoice share token).
// rpc payment_link_prepare decides who may ask and how much is due; the provider keys are read here with the service role
// from integrations (kind 'payments') and never reach the browser. The link is kept on the invoice and reused while the
// balance is unchanged. Payment is recorded only by payment-webhook, after the provider's signature is checked.
// Deploy: supabase functions deploy payment-link --no-verify-jwt
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const REUSE_HOURS: Record<string, number> = { razorpay: 24 * 6, cashfree: 24 * 6, stripe: 20 }   // Stripe Checkout links expire in 24 h

interface Prep { org_id: string; invoice_id: string; number: string; amount: number; patient_name: string; phone: string | null; clinic: string; return_url: string; existing?: { url: string; at: string } | null }
interface Keys { provider?: string; key_id?: string; key_secret?: string }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  let a: { invoice_id?: string; token?: string }
  try { a = await req.json() } catch { return json({ error: 'Invalid request' }, 400) }

  const auth = req.headers.get('Authorization') ?? ''
  const caller = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, auth ? { global: { headers: { Authorization: auth } } } : {})
  const { data: prep, error: perr } = await caller.rpc('payment_link_prepare', { p_invoice: a.invoice_id ?? null, p_token: a.token ?? null })
  if (perr) return json({ error: perr.message }, perr.message === 'not allowed' ? 403 : 400)
  const p = prep as Prep

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const { data: integ } = await admin.from('integrations').select('config').eq('org_id', p.org_id).eq('kind', 'payments').maybeSingle()
  const k = (integ?.config ?? {}) as Keys
  const provider = k.provider ?? 'razorpay'
  if (!k.key_id || !k.key_secret) return json({ error: 'Online payments are not set up yet. Add your keys in Settings → Online payments.' }, 400)

  if (p.existing?.url && Date.now() - new Date(p.existing.at).getTime() < (REUSE_HOURS[provider] ?? 20) * 3600_000) return json({ url: p.existing.url, reused: true })

  const paise = Math.round(Number(p.amount) * 100)
  const desc = `${p.clinic} · invoice ${p.number}`
  const phone = (p.phone ?? '').replace(/\D/g, '').slice(-10)
  let url = '', id = ''
  try {
    if (provider === 'razorpay') {
      const r = await fetch('https://api.razorpay.com/v1/payment_links', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + btoa(`${k.key_id}:${k.key_secret}`) },
        body: JSON.stringify({ amount: paise, currency: 'INR', description: desc.slice(0, 2048), reference_id: `${p.number}-${Date.now().toString(36)}`.slice(0, 40),
          customer: { name: p.patient_name, ...(phone ? { contact: `+91${phone}` } : {}) }, notify: { sms: false, email: false }, reminder_enable: false,
          notes: { invoice_id: p.invoice_id, org_id: p.org_id }, callback_url: p.return_url, callback_method: 'get' }) })
      const j = await r.json()
      if (!r.ok) throw new Error(j?.error?.description ?? 'Razorpay refused the request')
      url = j.short_url; id = j.id
    } else if (provider === 'cashfree') {
      const linkId = `inv_${p.invoice_id.replace(/-/g, '').slice(0, 20)}_${Date.now().toString(36)}`
      const r = await fetch(`https://${k.key_id.startsWith('TEST') ? 'sandbox' : 'api'}.cashfree.com/pg/links`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-version': '2023-08-01', 'x-client-id': k.key_id, 'x-client-secret': k.key_secret },
        body: JSON.stringify({ link_id: linkId, link_amount: Number(p.amount), link_currency: 'INR', link_purpose: desc.slice(0, 500),
          customer_details: { customer_name: p.patient_name, customer_phone: phone || '9999999999' }, link_notify: { send_sms: false, send_email: false },
          link_notes: { invoice_id: p.invoice_id, org_id: p.org_id }, link_meta: { return_url: p.return_url } }) })
      const j = await r.json()
      if (!r.ok) throw new Error(j?.message ?? 'Cashfree refused the request')
      url = j.link_url; id = j.link_id
    } else if (provider === 'stripe') {
      const f = new URLSearchParams({ mode: 'payment', success_url: p.return_url + '?paid=1', cancel_url: p.return_url,
        'line_items[0][quantity]': '1', 'line_items[0][price_data][currency]': 'inr', 'line_items[0][price_data][unit_amount]': String(paise),
        'line_items[0][price_data][product_data][name]': desc, 'metadata[invoice_id]': p.invoice_id, 'metadata[org_id]': p.org_id,
        'payment_intent_data[metadata][invoice_id]': p.invoice_id })
      const r = await fetch('https://api.stripe.com/v1/checkout/sessions', { method: 'POST', headers: { Authorization: `Bearer ${k.key_secret}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: f })
      const j = await r.json()
      if (!r.ok) throw new Error(j?.error?.message ?? 'Stripe refused the request')
      url = j.url; id = j.id
    } else return json({ error: 'Unknown payment provider' }, 400)
  } catch (e) { return json({ error: (e as Error).message }, 502) }

  await admin.from('invoices').update({ pay_link: url, pay_link_id: id, pay_link_amount: p.amount, pay_link_at: new Date().toISOString() }).eq('id', p.invoice_id)
  return json({ url })
})
