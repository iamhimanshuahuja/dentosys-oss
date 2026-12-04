/* Settings → Online payments: the clinic's own Razorpay, Cashfree or Stripe keys for payment links on invoices and reminders.
   Secrets go to the server (integrations, migration 0027) and are never shown again; the Edge Functions use them. */
import { useEffect, useState } from 'react'
import { CheckCircle2, Copy, CreditCard, ExternalLink } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import { useTenant } from '@/app/tenant'
import { SUPABASE_URL } from '@/lib/env'
import { Button, Card, CardHeader, PageHeader } from '@/components/ui/core'
import { Input, Label, Select } from '@/components/ui/form'

type Provider = 'razorpay' | 'cashfree' | 'stripe'
interface Status { provider: Provider; key_id: string; has_secret: boolean; has_webhook_secret: boolean }

const HELP: Record<Provider, { id: string; secret: string; hook: string; events: string; dash: string; idHint: string }> = {
  razorpay: { id: 'Key ID', secret: 'Key secret', hook: 'Webhook secret', events: 'payment_link.paid', dash: 'https://dashboard.razorpay.com/app/website-app-settings/api-keys', idHint: 'rzp_live_… (rzp_test_… to try it)' },
  cashfree: { id: 'App ID (client id)', secret: 'Secret key', hook: '', events: 'Payment link events', dash: 'https://merchant.cashfree.com/merchants/pg/developers/api-keys', idHint: 'Starts with TEST for the sandbox' },
  stripe: { id: 'Publishable key', secret: 'Secret key', hook: 'Signing secret (whsec_…)', events: 'checkout.session.completed', dash: 'https://dashboard.stripe.com/apikeys', idHint: 'pk_live_…' },
}

export default function PaymentSettings() {
  const { org } = useTenant()
  const [st, setSt] = useState<Status | null>(null)
  const [provider, setProvider] = useState<Provider>('razorpay')
  const [keyId, setKeyId] = useState('')
  const [secret, setSecret] = useState('')
  const [hook, setHook] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!org) return
    void db.fn.call<Status>('payment_keys_status', { p_org: org.id }).then((s) => { setSt(s); setProvider(s.provider); setKeyId(s.key_id) }).catch((e) => toast.error((e as Error).message))
  }, [org])
  if (!org) return null
  const h = HELP[provider]
  const hookUrl = `${SUPABASE_URL ? SUPABASE_URL.replace(/\/$/, '') : 'https://<your-project>.supabase.co'}/functions/v1/payment-webhook?org=${org.id}`

  const save = async () => {
    if (!keyId.trim()) return toast.error(`Enter the ${h.id}`)
    if (!secret.trim() && !st?.has_secret) return toast.error(`Enter the ${h.secret}`)
    setBusy(true)
    try {
      const s = await db.fn.call<Status>('save_payment_keys', { p_org: org.id, p_provider: provider, p_key_id: keyId.trim(), p_key_secret: secret.trim() || null, p_webhook_secret: hook.trim() || null })
      setSt(s); setSecret(''); setHook(''); toast.success('Payment keys saved')
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <div>
      <PageHeader title="Online payments" subtitle="Patients pay their bill online by UPI, card or net banking. Payments land in your own account and are recorded on the invoice automatically." />
      <div className="grid gap-3 xl:grid-cols-2">
        <Card className="pb-5">
          <CardHeader title="Your payment account" subtitle="Keys from your own Razorpay, Cashfree or Stripe dashboard" />
          <div className="space-y-4 px-5 pt-4">
            <div><Label>Provider</Label><Select value={provider} onChange={(e) => setProvider(e.target.value as Provider)} options={[{ value: 'razorpay', label: 'Razorpay' }, { value: 'cashfree', label: 'Cashfree' }, { value: 'stripe', label: 'Stripe' }]} /></div>
            <div><Label required help={h.idHint}>{h.id}</Label><Input value={keyId} onChange={(e) => setKeyId(e.target.value)} autoComplete="off" spellCheck={false} /></div>
            <div><Label required={!st?.has_secret}>{h.secret}</Label><Input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="new-password" placeholder={st?.has_secret ? 'Saved · type to replace' : ''} /></div>
            {h.hook && <div><Label>{h.hook}</Label><Input type="password" value={hook} onChange={(e) => setHook(e.target.value)} autoComplete="new-password" placeholder={st?.has_webhook_secret ? 'Saved · type to replace' : 'From the webhook you add below'} /></div>}
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" loading={busy} icon={<CreditCard className="size-4" />} onClick={() => void save()}>Save keys</Button>
              <a href={h.dash} target="_blank" rel="noreferrer"><Button variant="ghost" icon={<ExternalLink className="size-4" />}>Open dashboard</Button></a>
            </div>
            {st?.has_secret && <div className="flex items-center gap-2 text-sm text-mint"><CheckCircle2 className="size-4" />Keys saved. Secrets are never shown again.</div>}
          </div>
        </Card>
        <Card className="pb-5">
          <CardHeader title="Mark bills paid automatically" subtitle="Add this webhook in your provider's dashboard" />
          <div className="space-y-3 px-5 pt-4 text-sm">
            <div className="flex items-center gap-2"><code className="min-w-0 flex-1 truncate rounded-xl border hairline px-3 py-2 text-xs">{hookUrl}</code>
              <Button size="sm" icon={<Copy className="size-4" />} onClick={() => void navigator.clipboard.writeText(hookUrl).then(() => toast.success('Webhook URL copied'))}>Copy</Button></div>
            <ol className="list-decimal space-y-1 pl-5 text-ink-2">
              <li>In the dashboard, add a webhook with this URL.</li>
              <li>Choose the event <b>{h.events}</b>.</li>
              {h.hook ? <li>Copy its secret into <b>{h.hook}</b> here and save.</li> : <li>Cashfree signs webhooks with your secret key, so nothing else is needed.</li>}
            </ol>
            <p className="text-muted">Then use <b>WhatsApp → Send payment link</b> on an invoice, or send a dues reminder: it carries the link. Patients also see <b>Pay online</b> on the bill you share and in the portal.</p>
          </div>
        </Card>
      </div>
    </div>
  )
}
