import { Link } from 'react-router-dom'
/* Settings → WhatsApp Business. A step-by-step wizard for connecting the clinic's own number to the WhatsApp Business
   Platform (Meta), and the message templates Meta must approve before the app can send them.
   Progress, IDs and template status are saved in the messaging settings. The access token is never kept here: it goes
   on Settings → Messaging API, which stores secrets server-side. */
import { useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, Check, Copy, ExternalLink, KeyRound, Phone, Plug, Send, ShieldCheck, Smartphone } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import { useTenant } from '@/app/tenant'
import { useList } from '@/lib/hooks'
import { cn } from '@/lib/utils'
import { Badge, Button, Card, CardHeader, PageHeader } from '@/components/ui/core'
import { Input, Label, Select } from '@/components/ui/form'

/* ── Meta links (verify on Meta's site if they move) ─────────────────────────── */
const LINKS = {
  developers: { label: 'Meta for Developers: your apps', url: 'https://developers.facebook.com/apps/' },
  docs: { label: 'WhatsApp Cloud API docs', url: 'https://developers.facebook.com/docs/whatsapp/cloud-api/get-started' },
  businessSettings: { label: 'Meta Business Settings', url: 'https://business.facebook.com/settings' },
  verification: { label: 'Business verification', url: 'https://business.facebook.com/settings/security' },
  manager: { label: 'WhatsApp Manager: phone numbers', url: 'https://business.facebook.com/wa/manage/phone-numbers/' },
  templates: { label: 'WhatsApp Manager: message templates', url: 'https://business.facebook.com/wa/manage/message-templates/' },
  systemUsers: { label: 'System users (permanent token)', url: 'https://business.facebook.com/settings/system-users' },
  pricing: { label: 'WhatsApp pricing', url: 'https://developers.facebook.com/docs/whatsapp/pricing' },
  policy: { label: 'WhatsApp Business policy', url: 'https://business.whatsapp.com/policy' },
}

/* ── Templates the app sends ────────────────────────────────────────────────
   `key` is the name used in the app (message_templates.key). `metaName` is the name to submit to Meta.
   Variables are numbered in the order they appear in `body`. `source` lists the app's own fields for each number. */
type Tpl = { key: string; metaName: string; category: 'UTILITY' | 'MARKETING'; when: string; body: string; source: string[]; sample: string[] }
export const TEMPLATES: Tpl[] = [
  { key: 'appointment_reminder', metaName: 'appointment_reminder', category: 'UTILITY', when: 'Automatic, hours before the visit (Settings → Automations)',
    body: 'Hi {{1}}, a reminder of your appointment at {{2}} with {{3}} on {{4}}. Tap to confirm: {{5}}',
    source: ['patient first name', 'clinic name', 'doctor name', 'date and time', 'confirm link (button URL suffix)'], sample: ['Aarav', 'Demo Dental', 'Dr. Ananya Rao', '28 Nov 10:30 AM', 'abc123'] },
  { key: 'appointment_confirmed', metaName: 'appointment_confirmed', category: 'UTILITY', when: 'When a booking is confirmed (online booking or staff)',
    body: 'Hi {{1}}, your appointment at {{2}} with {{3}} on {{4}} is confirmed. See you then.',
    source: ['patient first name', 'clinic name', 'doctor name', 'date and time'], sample: ['Aarav', 'Demo Dental', 'Dr. Ananya Rao', '28 Nov 10:30 AM'] },
  { key: 'follow_up', metaName: 'follow_up_visit', category: 'UTILITY', when: 'Automatic, days before a follow-up due date',
    body: 'Hi {{1}}, your follow-up visit at {{2}} is due on {{3}}. Book your slot here: {{4}}',
    source: ['patient first name', 'clinic name', 'due date', 'booking link (button URL suffix)'], sample: ['Aarav', 'Demo Dental', '5 Dec 2026', 'book'] },
  { key: 'invoice_issued', metaName: 'invoice_issued', category: 'UTILITY', when: 'When you share an invoice with the patient',
    body: 'Hi {{1}}, your invoice {{2}} from {{3}} for {{4}} is ready. Balance due: {{5}}. View and pay: {{6}}',
    source: ['patient first name', 'invoice number', 'clinic name', 'total', 'balance', 'invoice link (button URL suffix)'], sample: ['Aarav', 'INV-1001', 'Demo Dental', '₹3,500', '₹500', 'x9y8'] },
  { key: 'payment_received', metaName: 'payment_received', category: 'UTILITY', when: 'When a payment is recorded',
    body: 'Hi {{1}}, we received {{2}} for invoice {{3}}. Thank you, {{4}}.',
    source: ['patient first name', 'amount', 'invoice number', 'clinic name'], sample: ['Aarav', '₹3,000', 'INV-1001', 'Demo Dental'] },
  { key: 'prescription_ready', metaName: 'prescription_ready', category: 'UTILITY', when: 'When you share a prescription',
    body: 'Hi {{1}}, your prescription from {{2}} is ready. View it here: {{3}}',
    source: ['patient first name', 'doctor or clinic name', 'prescription link (button URL suffix)'], sample: ['Aarav', 'Dr. Ananya Rao', 'rx7'] },
  { key: 'doctor_morning', metaName: 'doctor_morning_brief', category: 'UTILITY', when: 'Automatic, to the doctor, each morning',
    body: 'Good morning {{1}}. Today ({{2}}) you have {{3}} appointment(s). First at {{4}}.',
    source: ['doctor name', 'date', 'appointment count', 'first appointment time'], sample: ['Dr. Ananya Rao', '28 Nov', '8', '10:30 AM'] },
  { key: 'doctor_night', metaName: 'doctor_day_summary', category: 'UTILITY', when: 'Automatic, to clinicians and owners, each evening',
    body: 'Good night {{1}}. Today\'s total visits{{2}}: {{3}}.',
    source: ['doctor or owner name', 'scope (" (clinic)" for owners, empty for doctors)', 'total visits today'], sample: ['Dr. Ananya Rao', ' (clinic)', '8'] },
  { key: 'review_request', metaName: 'review_request', category: 'MARKETING', when: 'Automatic, after a completed visit (only if the patient has not opted out of promotions)',
    body: 'Hi {{1}}, thank you for visiting {{2}}. If you have a minute, a Google review would mean a lot: {{3}}',
    source: ['patient first name', 'clinic name', 'Google review link'], sample: ['Aarav', 'Demo Dental', 'g.page/r/review'] },
  { key: 'campaign', metaName: 'recall_campaign', category: 'MARKETING', when: 'Campaigns and recall messages (Messages → Campaign)',
    body: 'Hi {{1}}, it has been a while since your visit to {{2}}. Book your check-up here: {{3}}',
    source: ['patient first name', 'clinic name', 'booking link (button URL suffix)'], sample: ['Aarav', 'Demo Dental', 'book'] },
]

/* ── Wizard steps ──────────────────────────────────────────────────────────── */
type Cfg = { step?: number; done?: Record<string, boolean>; phone_number_id?: string; waba_id?: string; business_id?: string; display_name?: string; phone?: string; templates?: Record<string, string> }
const STEPS = [
  { id: 'requirements', title: 'Check what you need' },
  { id: 'business', title: 'Create the business and app' },
  { id: 'number', title: 'Register your number' },
  { id: 'ids', title: 'Copy the IDs and token' },
  { id: 'templates', title: 'Get templates approved' },
  { id: 'live', title: 'Test and go live' },
]

export default function WhatsAppBusiness() {
  const { org, can } = useTenant()
  const feats = useList('org_features', { filters: [{ column: 'feature_key', op: 'eq', value: 'messaging' }] }, { scope: 'org' })
  const row = feats.rows[0]
  const cfg: Cfg = (row?.config as Cfg) ?? {}
  const [draft, setDraft] = useState<Cfg>({})
  const [step, setStep] = useState(cfg.step ?? 0)
  const merged: Cfg = { ...cfg, ...draft }
  const done = merged.done ?? {}
  const tplStatus = merged.templates ?? {}
  const doneCount = STEPS.filter((s) => done[s.id]).length

  const save = async (patch: Partial<Cfg>) => {
    const next: Cfg = { ...cfg, ...draft, ...patch }
    setDraft({})
    if (!can('settings.manage')) return toast.error('Only admins can change these settings')
    try {
      if (row) await db.table('org_features').update(row.id, { config: next as never })
      else await db.table('org_features').insert({ org_id: org!.id, feature_key: 'messaging', enabled: true, config: next as never })
      toast.success('Saved')
    } catch (e) { toast.error((e as Error).message) }
  }
  const goto = (i: number) => { setStep(i); void save({ step: i }) }
  const markDone = (id: string, on = true) => void save({ done: { ...done, [id]: on } })
  const copy = (text: string) => void navigator.clipboard?.writeText(text).then(() => toast.success('Copied'), () => toast.message('Select the text and copy it'))

  const s = STEPS[step]
  const nextBtn = (id?: string) => (
    <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t hairline pt-5">
      <Button variant="ghost" icon={<ArrowLeft className="size-4" />} disabled={step === 0} onClick={() => goto(step - 1)}>Back</Button>
      <div className="flex gap-2">
        {id && <Button variant="secondary" onClick={() => markDone(id, !done[id])}>{done[id] ? 'Mark not done' : 'Mark as done'}</Button>}
        <Button variant="primary" icon={<ArrowRight className="size-4" />} disabled={step === STEPS.length - 1} onClick={() => { if (id) markDone(id, true); goto(step + 1) }}>Next</Button>
      </div>
    </div>
  )

  const ExtLink = ({ to, children }: { to: keyof typeof LINKS; children?: ReactNode }) => (
    <a href={LINKS[to].url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-xl border hairline px-4 py-2.5 text-sm transition hover:border-accent/50 hover:text-ink">
      <ExternalLink className="size-4 shrink-0 text-muted" />{children ?? LINKS[to].label}
    </a>
  )

  const body = (() => {
    switch (s.id) {
      case 'requirements': return (<>
        <p className="text-sm text-ink-2">Before you start, make sure you have these. Missing one is the most common reason a setup stops halfway.</p>
        <ul className="mt-4 space-y-3 text-sm">
          {[
            ['A Facebook account you own, to manage the business.', 'Use the account of the clinic owner, not a staff member who may leave.'],
            ['A clinic phone number that is not already used in the WhatsApp app.', 'A number on the normal WhatsApp app must be removed from it first. Patient chats on that number will stop. Use a number you can give up, or a new one.'],
            ['Your clinic name and website, as they appear on the business.', 'Meta checks these when it verifies the business.'],
            ['A way to receive a one-time code (SMS or call) on that number.', 'Meta sends a code to verify the number.'],
          ].map(([t, d], i) => (
            <li key={i} className="flex gap-3"><span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-[rgb(var(--line)/0.08)] text-[11px]">{i + 1}</span><div><div>{t}</div><div className="text-muted">{d}</div></div></li>
          ))}
        </ul>
        <p className="mt-5 text-xs text-muted">Meta also charges per message for business-initiated messages. See <a className="text-accent-text hover:underline" href={LINKS.pricing.url} target="_blank" rel="noopener noreferrer">WhatsApp pricing</a>.</p>
        {nextBtn('requirements')}
      </>)
      case 'business': return (<>
        <p className="text-sm text-ink-2">A business in Meta Business Manager owns the WhatsApp account. An app connects DentoSys to it.</p>
        <ol className="mt-4 space-y-2 text-sm text-ink-2">
          <li>1. Open Meta Business Settings and check the business exists (create one with your clinic name if not).</li>
          <li>2. Start business verification. Meta usually asks for a registration document. Verification can take days.</li>
          <li>3. In Meta for Developers, create an app with the type <b>Business</b> and add the <b>WhatsApp</b> product.</li>
        </ol>
        <div className="mt-5 grid gap-2 sm:grid-cols-2"><ExtLink to="businessSettings" /><ExtLink to="verification" /><ExtLink to="developers" /><ExtLink to="docs" /></div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <div><Label help="As in Meta Business Settings">Business ID (optional)</Label><Input value={merged.business_id ?? ''} onChange={(e) => setDraft({ ...draft, business_id: e.target.value.replace(/\s/g, '') })} placeholder="1234567890123456" /></div>
        </div>
        {nextBtn('business')}
      </>)
      case 'number': return (<>
        <p className="text-sm text-ink-2">Add the clinic number in WhatsApp Manager. Meta sends a code to it, and you enter the code there.</p>
        <ol className="mt-4 space-y-2 text-sm text-ink-2">
          <li>1. In WhatsApp Manager, choose <b>Phone numbers → Add phone number</b>.</li>
          <li>2. Enter the number with the country code (+91 for India), and choose how to receive the code.</li>
          <li>3. Enter the code. Then set the display name. Use your clinic name exactly, because Meta reviews it.</li>
        </ol>
        <div className="mt-5"><ExtLink to="manager" /></div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <div><Label>Clinic number on WhatsApp</Label><Input value={merged.phone ?? ''} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} placeholder="+91 98xxx xxxxx" /></div>
          <div><Label>Display name</Label><Input value={merged.display_name ?? ''} onChange={(e) => setDraft({ ...draft, display_name: e.target.value })} placeholder={org?.name ?? 'Clinic name'} /></div>
        </div>
        <p className="mt-3 text-xs text-muted">Meta reviews the display name. If it is rejected, change it to match your clinic name and try again.</p>
        {nextBtn('number')}
      </>)
      case 'ids': return (<>
        <p className="text-sm text-ink-2">DentoSys needs two IDs from the app's <b>API setup</b> page. They are not secret, so you can paste them here.</p>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <div><Label>Phone number ID</Label><Input className="font-mono" value={merged.phone_number_id ?? ''} onChange={(e) => setDraft({ ...draft, phone_number_id: e.target.value.replace(/\D/g, '') })} placeholder="1098765432109876" /></div>
          <div><Label>WhatsApp Business Account ID</Label><Input className="font-mono" value={merged.waba_id ?? ''} onChange={(e) => setDraft({ ...draft, waba_id: e.target.value.replace(/\D/g, '') })} placeholder="2233445566778899" /></div>
        </div>
        <div className="mt-5 rounded-2xl border hairline p-4">
          <div className="flex items-center gap-2 text-sm font-medium"><KeyRound className="size-4 text-accent-text" />The access token is a password</div>
          <p className="mt-2 text-sm text-ink-2">Create a permanent token for a system user with the permissions <span className="font-mono text-xs">whatsapp_business_messaging</span> and <span className="font-mono text-xs">whatsapp_business_management</span>, then paste it on Messaging API. It is stored on the server and never shown again in the browser.</p>
          <div className="mt-3 flex flex-wrap gap-2"><ExtLink to="systemUsers" /><Link to="/app/settings/messaging" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-medium text-accent-ink"><Plug className="size-4" />Open Messaging API</Link></div>
        </div>
        {(merged.phone_number_id || merged.waba_id) && <div className="mt-4 flex flex-wrap gap-2 text-xs text-muted">{merged.phone_number_id && <button onClick={() => copy(merged.phone_number_id!)} className="inline-flex items-center gap-1.5 hover:text-ink"><Copy className="size-3.5" />Copy phone number ID</button>}{merged.waba_id && <button onClick={() => copy(merged.waba_id!)} className="inline-flex items-center gap-1.5 hover:text-ink"><Copy className="size-3.5" />Copy account ID</button>}</div>}
        {nextBtn('ids')}
      </>)
      case 'templates': return (<>
        <p className="text-sm text-ink-2">Meta must approve every template before the app can send it outside the 24-hour window. Submit each one in WhatsApp Manager, then set its status here so you can see what is left. Approval usually takes a day or two, and it can take longer.</p>
        <div className="mt-4 flex flex-wrap gap-2"><ExtLink to="templates" /></div>
        <div className="mt-5 space-y-3">
          {TEMPLATES.map((t, i) => {
            const st = tplStatus[t.key] ?? 'not_submitted'
            return (
              <div key={t.key} className="rounded-2xl border hairline p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-muted">{i + 1}.</span><span className="font-mono text-sm">{t.metaName}</span><Badge tone={t.category === 'MARKETING' ? 'violet' : 'sky'}>{t.category.toLowerCase()}</Badge></div>
                    <div className="mt-1 text-xs text-muted">{t.when}</div>
                  </div>
                  <Select className="!w-44 !py-1.5" aria-label={`Status of ${t.metaName}`} value={st} onChange={(e) => void save({ templates: { ...tplStatus, [t.key]: e.target.value } })}
                    options={[{ value: 'not_submitted', label: 'Not submitted' }, { value: 'submitted', label: 'Submitted' }, { value: 'approved', label: 'Approved' }, { value: 'rejected', label: 'Rejected: fix and resubmit' }]} />
                </div>
                <div className="mt-3 rounded-xl bg-[rgb(var(--line)/0.04)] p-3 text-sm">{t.body}</div>
                <div className="mt-3 grid gap-2 text-xs text-muted sm:grid-cols-2">
                  <div>Fill in, in this order: {t.source.map((x, k) => <span key={k}>{k > 0 && ', '}<span className="text-ink-2">{`{{${k + 1}}}`} {x}</span></span>)}</div>
                  <div>Sample values for Meta: <span className="font-mono text-ink-2">{t.sample.join(' | ')}</span></div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button onClick={() => copy(t.body)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border hairline px-3 text-xs hover:text-ink"><Copy className="size-3.5" />Copy body</button>
                  <button onClick={() => copy(t.metaName)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border hairline px-3 text-xs hover:text-ink"><Copy className="size-3.5" />Copy name</button>
                </div>
              </div>
            )
          })}
        </div>
        <p className="mt-4 text-xs text-muted">Template names must be lower case with underscores, and each variable needs a sample value. Do not start or end the text with a variable. Check each template against Meta's current template guidelines before you submit it, because Meta can reject text that breaks them.</p>
        {nextBtn('templates')}
      </>)
      case 'live': return (<>
        <p className="text-sm text-ink-2">Check the setup in this order before you tell patients about the new number.</p>
        <ol className="mt-4 space-y-3 text-sm">
          {[
            [!!merged.phone_number_id && !!merged.waba_id, 'Phone number ID and account ID are entered in step 4.'],
            [!!merged.done?.number, 'The clinic number is registered and its display name approved.'],
            [TEMPLATES.every((t) => tplStatus[t.key] === 'approved'), `All ${TEMPLATES.length} templates are approved.`],
            [false, 'A test message reaches your own phone: use Send test on Messaging API.'],
          ].map(([ok, t], i) => (
            <li key={i} className="flex items-start gap-3"><span className={cn('mt-0.5 grid size-5 shrink-0 place-items-center rounded-full', ok ? 'bg-mint/20 text-mint' : 'bg-[rgb(var(--line)/0.08)] text-muted')}>{ok ? <Check className="size-3.5" /> : i + 1}</span><span className={ok ? '' : 'text-ink-2'}>{t as string}</span></li>
          ))}
        </ol>
        <div className="mt-5 flex flex-wrap gap-2">
          <Link to="/app/settings/messaging" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-medium text-accent-ink"><Send className="size-4" />Send a test on Messaging API</Link>
          <Link to="/app/settings/automations" className="inline-flex min-h-11 items-center gap-2 rounded-xl border hairline px-4 py-2.5 text-sm"><Smartphone className="size-4" />Turn on reminders</Link>
        </div>
        <div className="mt-6 rounded-2xl border hairline p-4 text-sm text-ink-2">
          <div className="flex items-center gap-2 font-medium text-ink"><ShieldCheck className="size-4 text-accent-text" />Before you go live</div>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted">
            <li>Patients who ask not to be messaged are marked do-not-disturb on their record, and the app honours that.</li>
            <li>Reminders and bills use the patient's own number. Check it is correct in their record.</li>
            <li>Read the <a className="text-accent-text hover:underline" href={LINKS.policy.url} target="_blank" rel="noopener noreferrer">WhatsApp Business policy</a> for clinics.</li>
          </ul>
        </div>
        {nextBtn()}
      </>)
    }
  })()

  const pct = Math.round((doneCount / STEPS.length) * 100)

  return (
    <div>
      <PageHeader title="WhatsApp Business" subtitle="Connect your clinic's own number, then get the message templates approved by Meta." />
      <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        <Card className="h-fit p-3">
          <div className="px-2 pb-3 pt-1">
            <div className="flex items-center justify-between text-xs text-muted"><span>{doneCount} of {STEPS.length} done</span><span className="num">{pct}%</span></div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[rgb(var(--line)/0.08)]"><div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${pct}%` }} /></div>
          </div>
          <ol className="space-y-0.5">
            {STEPS.map((x, i) => (
              <li key={x.id}>
                <button type="button" onClick={() => goto(i)} aria-current={i === step ? 'step' : undefined}
                  className={cn('flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left text-sm transition-colors', i === step ? 'bg-[rgb(var(--line)/0.08)] text-ink' : 'text-ink-2 hover:text-ink')}>
                  <span className={cn('grid size-6 shrink-0 place-items-center rounded-full text-[11px]', done[x.id] ? 'bg-mint/20 text-mint' : 'bg-[rgb(var(--line)/0.08)] text-muted')}>{done[x.id] ? <Check className="size-3.5" /> : i + 1}</span>
                  <span className="min-w-0 flex-1 truncate">{x.title}</span>
                </button>
              </li>
            ))}
          </ol>
          <div className="mt-3 border-t hairline pt-3">
            <div className="px-2 pb-1.5 text-xs text-muted">Quick links</div>
            <div className="space-y-0.5">
              {(['manager', 'templates', 'developers', 'businessSettings'] as const).map((k) => (
                <a key={k} href={LINKS[k].url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-ink-2 hover:text-ink"><Phone className="size-3.5 text-muted" />{LINKS[k].label}<ExternalLink className="ml-auto size-3 text-muted" /></a>
              ))}
              <Link to="/app/settings/messaging" className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-ink-2 hover:text-ink"><Plug className="size-3.5 text-muted" />Messaging API (token)</Link>
            </div>
          </div>
        </Card>
        <Card className="p-5">
          <div className="mb-1 text-xs text-muted">Step {step + 1} of {STEPS.length}</div>
          <CardHeader title={s.title} />
          <div className="mt-4">{body}</div>
        </Card>
      </div>
    </div>
  )
}
