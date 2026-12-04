// Supabase Edge Function: payment-webhook
// Razorpay, Cashfree and Stripe call this when a payment link is paid. Webhook URL to paste in the provider's dashboard:
//   https://<project>.supabase.co/functions/v1/payment-webhook?org=<organisation id>      (shown in Settings → Online payments)
// Every request is checked against the clinic's webhook secret (Cashfree: the client secret) before anything is written.
// The payment is then recorded by rpc payment_online_received (service role only; safe to repeat per payment reference).
// Deploy: supabase functions deploy payment-webhook --no-verify-jwt
import { createClient } from 'npm:@supabase/supabase-js@2'

const ok = (body: unknown = { ok: true }, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const enc = new TextEncoder()

async function hmac(secret: string, msg: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(msg)))
}
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b))
function same(a: string, b: string) {                       // constant-time compare
  if (a.length !== b.length) return false
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return ok({ error: 'POST only' }, 405)
  const org = new URL(req.url).searchParams.get('org') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(org)) return ok({ error: 'missing org' }, 400)
  const raw = await req.text()

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const { data: integ } = await admin.from('integrations').select('config').eq('org_id', org).eq('kind', 'payments').maybeSingle()
  const k = (integ?.config ?? {}) as { provider?: string; key_secret?: string; webhook_secret?: string }
  const provider = k.provider ?? 'razorpay'

  let invoice = '', amount = 0, reference = ''
  try {
    if (provider === 'razorpay') {
      if (!k.webhook_secret || !same(hex(await hmac(k.webhook_secret, raw)), req.headers.get('x-razorpay-signature') ?? '')) return ok({ error: 'bad signature' }, 401)
      const e = JSON.parse(raw)
      if (e.event !== 'payment_link.paid') return ok({ ignored: e.event })
      const link = e.payload?.payment_link?.entity; const pay = e.payload?.payment?.entity
      invoice = link?.notes?.invoice_id; amount = Number(pay?.amount ?? link?.amount_paid) / 100; reference = pay?.id ?? link?.id
    } else if (provider === 'cashfree') {
      const ts = req.headers.get('x-webhook-timestamp') ?? ''
      if (!k.key_secret || !same(b64(await hmac(k.key_secret, ts + raw)), req.headers.get('x-webhook-signature') ?? '')) return ok({ error: 'bad signature' }, 401)
      const e = JSON.parse(raw); const d = e.data ?? {}
      if (!String(e.type ?? '').startsWith('PAYMENT_LINK') || d.link_status !== 'PAID') return ok({ ignored: e.type })
      invoice = d.link_notes?.invoice_id; amount = Number(d.link_amount_paid ?? d.link_amount); reference = d.cf_link_id ? `cf_${d.cf_link_id}` : d.link_id
    } else if (provider === 'stripe') {
      const sig = Object.fromEntries((req.headers.get('stripe-signature') ?? '').split(',').map((x) => x.split('=') as [string, string]))
      if (!k.webhook_secret || !sig.t || !same(hex(await hmac(k.webhook_secret, `${sig.t}.${raw}`)), sig.v1 ?? '')) return ok({ error: 'bad signature' }, 401)
      if (Math.abs(Date.now() / 1000 - Number(sig.t)) > 600) return ok({ error: 'stale' }, 401)
      const e = JSON.parse(raw); const s = e.data?.object ?? {}
      if (e.type !== 'checkout.session.completed' || s.payment_status !== 'paid') return ok({ ignored: e.type })
      invoice = s.metadata?.invoice_id; amount = Number(s.amount_total) / 100; reference = s.payment_intent ?? s.id
    } else return ok({ error: 'unknown provider' }, 400)
  } catch { return ok({ error: 'bad payload' }, 400) }

  if (!invoice || !(amount > 0) || !reference) return ok({ error: 'missing invoice or amount' }, 400)
  const { error } = await admin.rpc('payment_online_received', { p_org: org, p_invoice: invoice, p_amount: amount, p_reference: String(reference), p_provider: provider })
  if (error) return ok({ error: error.message }, 500)            // provider retries later
  return ok()
})
