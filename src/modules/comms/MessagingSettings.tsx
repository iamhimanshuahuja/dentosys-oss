/* Settings → Messaging API. Connect any WhatsApp / SMS tool that has an HTTP API.
   Stored in `integrations` (only admins can read it — it holds API keys). Sending happens
   server-side in Postgres (app.dispatch via pg_net), so keys never reach staff browsers. */
import { useEffect, useState } from 'react'
import { CheckCircle2, Plug, Send, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import { useTenant } from '@/app/tenant'
import type { Integration, MessagingConfig } from '@/data/types'
import { useList } from '@/lib/hooks'
import { Badge, Button, Card, CardHeader, PageHeader } from '@/components/ui/core'
import { Input, Label, Select, Textarea, Toggle, PhoneInput } from '@/components/ui/form'

const PRESETS: Record<string, { label: string; note: string; cfg: Partial<MessagingConfig> }> = {
  custom: { label: 'Custom JSON API (any tool)', note: 'Most tools accept a JSON POST. Copy the URL, auth header and body format from your tool’s API docs.',
    cfg: { method: 'POST', url: 'https://api.your-tool.com/send', headers: '{\n  "Authorization": "Bearer YOUR_API_KEY"\n}', body: '{\n  "to": "{{to}}",\n  "message": "{{message}}"\n}' } },
  get: { label: 'URL / GET API (many SMS gateways)', note: 'For tools that send with a single URL. Placeholders are URL-encoded automatically.',
    cfg: { method: 'GET', url: 'https://sms.your-gateway.com/api?apikey=YOUR_KEY&to={{to}}&text={{message}}', headers: '{}', body: '' } },
  waha: { label: 'WAHA (self-hosted WhatsApp HTTP API)', note: 'Your WAHA server’s /api/sendText. Put your WAHA API key in the X-Api-Key header and keep the session name the same as in WAHA. The server must be reachable from the internet (HTTPS recommended).',
    cfg: { method: 'POST', url: 'https://your-waha-server/api/sendText', headers: '{\n  "X-Api-Key": "YOUR_WAHA_API_KEY",\n  "accept": "application/json"\n}',
      body: '{\n  "session": "default",\n  "chatId": "{{to}}@c.us",\n  "text": "{{message}}",\n  "linkPreview": true,\n  "linkPreviewHighQuality": false\n}' } },
  wati: { label: 'WATI (session message)', note: 'Use your WATI API endpoint and access token. Session messages only reach patients who messaged you in the last 24 h; for others WATI needs an approved template.',
    cfg: { method: 'POST', url: 'https://live-server-XXXXX.wati.io/api/v1/sendSessionMessage/{{to}}?messageText={{message}}', headers: '{\n  "Authorization": "Bearer YOUR_WATI_TOKEN"\n}', body: '{}' } },
  meta: { label: 'Meta WhatsApp Cloud API (text)', note: 'Replace PHONE_NUMBER_ID and the token. Free-form text works inside the 24 h service window; reminders to new patients need approved templates.',
    cfg: { method: 'POST', url: 'https://graph.facebook.com/v20.0/PHONE_NUMBER_ID/messages', headers: '{\n  "Authorization": "Bearer YOUR_PERMANENT_TOKEN"\n}', body: '{\n  "messaging_product": "whatsapp",\n  "to": "{{to}}",\n  "type": "text",\n  "text": { "preview_url": true, "body": "{{message}}" }\n}' } },
}

const EMPTY: MessagingConfig = { enabled: false, preset: 'custom', url: '', method: 'POST', headers: '{}', body: '', country_code: '91', app_url: '' }

/** orgId = a clinic's sender (integrations). hq = DentoSys HQ's own sender for lead messages (platform_settings 'messaging'). */
export function MessagingConfigForm({ orgId, hq }: { orgId?: string; hq?: boolean }) {
  const orgQ = useList('integrations', { filters: [{ column: 'org_id', op: 'eq', value: orgId ?? '' }, { column: 'kind', op: 'eq', value: 'messaging' }] }, { scope: 'none', enabled: !hq })
  const hqQ = useList('platform_settings', { filters: [{ column: 'id', op: 'eq', value: 'messaging' }] }, { scope: 'none', enabled: !!hq })
  const loading = hq ? hqQ.loading : orgQ.loading
  // Use the stable row object from useList as the effect dependency. Building a fresh wrapper
  // object here on every render made the effect re-run each render and wipe unsaved toggles.
  const hqRow = hqQ.rows[0]
  const srcRow = hq ? hqRow : orgQ.rows[0]
  const row = (srcRow ? { id: srcRow.id, config: hq ? (hqRow?.value as unknown) : (orgQ.rows[0] as Integration).config } : undefined) as Pick<Integration, 'id' | 'config'> | undefined
  const [c, setC] = useState<MessagingConfig>(EMPTY)
  const [busy, setBusy] = useState(false)
  const [testTo, setTestTo] = useState('')
  const [result, setResult] = useState<null | { status: string; http?: number; response?: string; error?: string; note?: string }>(null)
  useEffect(() => { if (row) setC({ ...EMPTY, ...row.config } as MessagingConfig) }, [srcRow]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (p: Partial<MessagingConfig>) => setC((s) => ({ ...s, ...p }))

  const validJson = (s: string) => { if (!s.trim()) return true; try { JSON.parse(s.replace(/\{\{\w+\}\}/g, 'x')); return true } catch { return false } }
  const save = async () => {
    if (c.enabled && !c.url) return toast.error('Add the API URL')
    if (!validJson(c.headers)) return toast.error('Headers must be valid JSON')
    if (c.method === 'POST' && !validJson(c.body)) return toast.error('Body must be valid JSON (placeholders like {{message}} are fine inside quotes)')
    setBusy(true)
    try {
      const config = { ...c, app_url: c.app_url || window.location.origin }
      if (hq) { if (row) await db.table('platform_settings').update('messaging', { value: config as never }); else await db.table('platform_settings').insert({ id: 'messaging', value: config as never }) }
      else if (row) await db.table('integrations').update(row.id, { config }); else await db.table('integrations').insert({ org_id: orgId, kind: 'messaging', config })
      toast.success('Messaging settings saved')
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  const test = async () => {
    if (!testTo) return toast.error('Enter a mobile number to test')
    setResult(null); setBusy(true)
    try {
      await save()
      const body = `✅ Test from DentoSys${hq ? ' HQ' : ''}: your messaging API is connected. ${new Date().toLocaleTimeString('en-IN')}`
      const log = hq ? await db.fn.call<{ id: string; status: string; error?: string }>('hq_send_test', { p_to: testTo, p_body: body })
        : await db.fn.call<{ id: string; status: string; error?: string }>('send_message', { org_id: orgId, to: testTo, body, kind: 'test' })
      if (!log) throw new Error('Nothing was sent')
      if (log.status === 'queued') { setResult({ status: 'queued', note: c.enabled ? 'Saved as queued: the server could not reach out (is the pg_net extension enabled?).' : 'Sending is switched off. Turn on “Send messages” first.' }); return }
      await new Promise((r) => setTimeout(r, 3500))
      setResult(await db.fn.call(hq ? 'hq_message_delivery' : 'message_delivery', hq ? { p_id: log.id } : { id: log.id }))
    } catch (e) { setResult({ status: 'failed', error: (e as Error).message }) } finally { setBusy(false) }
  }

  if (loading) return <div className="shimmer h-64 rounded-3xl" />
  const preset = PRESETS[c.preset ?? 'custom'] ?? PRESETS.custom
  return (
    <div className="grid gap-3 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <Card className="min-w-0 pb-5">
        <CardHeader title="Provider" subtitle="Works with any tool that has an HTTP API" action={<div className="flex items-center gap-2 text-sm">Send messages<Toggle label="Send messages" checked={c.enabled} onChange={(v) => set({ enabled: v })} /></div>} />
        <div className="space-y-4 px-5 pt-4">
          <div><Label>Start from</Label><Select value={c.preset ?? 'custom'} onChange={(e) => { const p = PRESETS[e.target.value]; set({ preset: e.target.value, ...p.cfg }) }} options={Object.entries(PRESETS).map(([k, v]) => ({ value: k, label: v.label }))} /><p className="mt-1.5 text-xs text-muted">{preset.note}</p></div>
          <div className="grid gap-3 sm:grid-cols-[110px_1fr]">
            <div><Label>Method</Label><Select value={c.method} onChange={(e) => set({ method: e.target.value as 'POST' | 'GET' })} options={[{ value: 'POST', label: 'POST' }, { value: 'GET', label: 'GET' }]} /></div>
            <div><Label required>API URL</Label><Input value={c.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://…" className="font-mono text-xs" /></div>
          </div>
          <div><Label help="JSON — API key / token goes here">Headers</Label><Textarea rows={3} value={c.headers} onChange={(e) => set({ headers: e.target.value })} className="font-mono text-xs" /></div>
          {c.method === 'POST' && <div><Label help="JSON with placeholders">Body</Label><Textarea rows={6} value={c.body} onChange={(e) => set({ body: e.target.value })} className="font-mono text-xs" /></div>}
          <div className="grid gap-3 sm:grid-cols-2">
            <div><Label help="added to 10-digit numbers">Country code</Label><Input value={c.country_code} onChange={(e) => set({ country_code: e.target.value.replace(/\D/g, '') })} /></div>
            <div><Label help="used in links">App address</Label><Input value={c.app_url} onChange={(e) => set({ app_url: e.target.value })} placeholder={window.location.origin} /></div>
          </div>
          <div className="flex justify-end"><Button variant="primary" loading={busy} onClick={() => void save()}>Save</Button></div>
        </div>
      </Card>
      <div className="min-w-0 space-y-3">
        <Card className="pb-5">
          <CardHeader title="Placeholders" subtitle="Filled in for every message" />
          <div className="space-y-1.5 px-5 pt-3 text-sm">
            {[['{{to}}', 'Mobile with country code, e.g. 919811012345'], ['{{to_local}}', '10-digit mobile'], ['{{message}}', 'The full message text'], ['{{link}}', 'Confirm / document / review link, if any'], ['{{name}}', 'Patient first name'], ['{{clinic}}', 'Clinic name']].map(([k, v]) => <div key={k} className="flex gap-3"><code className="w-24 shrink-0 font-mono text-xs text-accent-text">{k}</code><span className="text-ink-2">{v}</span></div>)}
          </div>
        </Card>
        <Card className="pb-5">
          <CardHeader title={<span className="flex items-center gap-2"><Send className="size-4 text-accent-text" />Send a test</span>} />
          <div className="space-y-3 px-5 pt-4">
            <div className="flex gap-2"><PhoneInput className="flex-1" value={testTo} onChange={setTestTo} /><Button loading={busy} onClick={() => void test()}>Send</Button></div>
            {result && (
              <div className={`rounded-2xl p-3 text-sm ${result.status === 'delivered' || result.status === 'sent' ? 'bg-mint/12 text-mint' : result.status === 'queued' ? 'bg-[rgb(var(--line)/0.06)] text-ink-2' : 'bg-rose/12 text-rose'}`}>
                <div className="flex items-center gap-2 font-medium">{result.status === 'delivered' || result.status === 'sent' ? <CheckCircle2 className="size-4" /> : <XCircle className="size-4" />}{result.status === 'delivered' ? 'Provider accepted the message' : result.status === 'sent' ? 'Sent — waiting for the provider’s reply' : result.status === 'queued' ? 'Queued' : 'Failed'}{result.http && <Badge tone="neutral">HTTP {result.http}</Badge>}</div>
                {(result.response || result.error || result.note) && <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] opacity-80">{result.note ?? result.error ?? result.response}</pre>}
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  )
}

export default function MessagingSettings() {
  const { org } = useTenant()
  if (!org) return null
  return (
    <div>
      <PageHeader title="Messaging API" subtitle="Connect the WhatsApp / SMS tool you already use. Reminders, confirmations, invoices, prescriptions, review requests and doctor summaries go out through it." />
      <Card className="mb-3 flex items-start gap-3 p-4 text-sm text-ink-2"><Plug className="mt-0.5 size-5 shrink-0 text-accent-text" /><span>Your API key is stored server-side and is only visible to admins. Messages are sent by the database, so they go out even when nobody has DentoSys open. No tool yet? Staff can still use <b>Open WhatsApp</b> on any invoice or prescription.</span></Card>
      <MessagingConfigForm orgId={org.id} />
    </div>
  )
}
