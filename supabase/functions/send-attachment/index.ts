// Supabase Edge Function: send-attachment
// Sends a file (prescription PDF, image) on WhatsApp through the clinic's own provider, as an attachment, not a link.
//
// PRIVACY: the file is held in memory for this request only. It is never written to Storage, a table, a queue or a log;
// only the message text and the file NAME are recorded (message_logs.attachment_name). Do not add logging of `data`.
//
// Flow: browser → this function (JWT) → rpc attachment_prepare (permission, patient opt-out, notice, log row)
//       → provider (WAHA) with the file inline → message_logs updated with the result.
// Provider keys are read here with the service role from `integrations`; they never reach the browser.
//
// Currently supports WAHA (self-hosted WhatsApp HTTP API): the provider URL in Settings → Messaging API must be
// the WAHA /api/sendText URL. Deploy: supabase functions deploy send-attachment
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const MAX_BYTES = 6 * 1024 * 1024            // decoded file size
const ALLOWED = /^(application\/pdf|image\/(jpeg|png|webp))$/

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)

  const auth = req.headers.get('Authorization') ?? ''
  const user = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } })

  let a: { patient_id?: string; org_id?: string; to?: string; caption?: string; kind?: string; file_name?: string; mime?: string; data?: string }
  try { a = await req.json() } catch { return json({ error: 'Invalid request' }, 400) }
  if (!a.data || !a.file_name || !a.mime) return json({ error: 'No file to send' }, 400)
  if (!ALLOWED.test(a.mime)) return json({ error: 'Only PDF, JPG, PNG or WebP files can be sent' }, 415)
  if (Math.floor((a.data.length * 3) / 4) > MAX_BYTES) return json({ error: 'File is too large (6 MB limit)' }, 413)
  const fileName = a.file_name.replace(/[^\w.\- ()]/g, '_').slice(0, 80)

  // 1. permission, opt-out, notice, log row (all server-side)
  const { data: prep, error: perr } = await user.rpc('attachment_prepare', {
    p_patient: a.patient_id ?? null, p_org: a.org_id ?? null, p_to: a.to ?? null, p_caption: a.caption ?? '', p_kind: a.kind ?? 'attachment', p_file_name: fileName })
  if (perr) return json({ error: perr.message }, perr.message === 'not allowed' ? 403 : 400)
  if (prep.opted_out) return json({ id: prep.log_id, status: 'opted_out' })

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const finish = async (status: 'sent' | 'failed' | 'queued', error: string | null, provider_id: string | null = null) => {
    await admin.from('message_logs').update({ status, error, provider_id }).eq('id', prep.log_id)
    return json({ id: prep.log_id, status, error })
  }

  // 2. provider settings (admin-only table; read with the service role)
  const { data: integ } = await admin.from('integrations').select('config').eq('org_id', prep.org_id).eq('kind', 'messaging').maybeSingle()
  const cfg = integ?.config as Record<string, string | boolean> | undefined
  if (!cfg || !cfg.enabled || !cfg.url) return finish('queued', 'Sending is switched off or no provider is set. Turn it on in Settings → Messaging API.')
  const m = String(cfg.url).match(/^(https?:\/\/.+?\/api)\/send[A-Za-z]+/)
  if (!m) return finish('failed', 'Attachments need a WAHA provider. Set the API URL in Settings → Messaging API to your WAHA /api/sendText address.')

  let headers: Record<string, string> = {}
  try { headers = JSON.parse(String(cfg.headers || '{}')) } catch { /* use none */ }
  let session = 'default'
  try { session = JSON.parse(String(cfg.body || '{}').replace(/\{\{\w+\}\}/g, 'x')).session || 'default' } catch { /* default session */ }

  // 3. send the file inline. WAHA: images go to sendImage, everything else to sendFile.
  const endpoint = `${m[1]}/${a.mime.startsWith('image/') ? 'sendImage' : 'sendFile'}`
  try {
    const r = await fetch(endpoint, {
      method: 'POST', signal: AbortSignal.timeout(45_000),
      headers: { ...headers, 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ session, chatId: `${prep.to}@c.us`, caption: prep.caption, file: { mimetype: a.mime, filename: fileName, data: a.data } }),
    })
    const text = await r.text()
    if (!r.ok) return finish('failed', `Provider said HTTP ${r.status}: ${text.slice(0, 300)}`)
    let id: string | null = null
    try { const j = JSON.parse(text); id = j?.id?._serialized ?? j?.id ?? null } catch { /* not JSON */ }
    return finish('sent', null, typeof id === 'string' ? id : null)
  } catch (e) {
    return finish('failed', `Could not reach the provider: ${(e as Error).message}`)
  }
})
