/* HQ → Leads: website enquiries + manually added leads, pipeline stages, follow-ups,
   one-click "Start trial" that provisions a ready clinic and an owner invite. */
import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { CalendarClock, Copy, ExternalLink, MessageCircle, Megaphone, Phone, Plus, Rocket, Search, Settings2 } from 'lucide-react'
import { MessagingConfigForm } from '@/modules/comms/MessagingSettings'
import { toast } from 'sonner'
import { db } from '@/data'
import type { Lead, PlanKey } from '@/data/types'
import { useList } from '@/lib/hooks'
import { fmtDate } from '@/lib/utils'
import { planByKey } from '@/config/plans'
import { createTrialOrg, inviteLink } from '@/lib/bootstrapOrg'
import { openWhatsApp } from '@/modules/print/share'
import { Badge, Button, Card, EmptyState, PageHeader } from '@/components/ui/core'
import { Drawer, Modal, Tabs } from '@/components/ui/overlay'
import { Input, Label, Select, Textarea, PhoneInput } from '@/components/ui/form'
import { fmtPhone } from '@/lib/phone'

type Status = Lead['status']
const STAGES: { key: Status; label: string; tone: 'accent' | 'sky' | 'violet' | 'clay' | 'mint' | 'rose' }[] = [
  { key: 'new', label: 'New', tone: 'accent' }, { key: 'contacted', label: 'Contacted', tone: 'sky' }, { key: 'demo', label: 'Demo', tone: 'violet' },
  { key: 'trial', label: 'On trial', tone: 'clay' }, { key: 'won', label: 'Won', tone: 'mint' }, { key: 'lost', label: 'Lost', tone: 'rose' },
]
const ST = Object.fromEntries(STAGES.map((s) => [s.key, s])) as Record<Status, (typeof STAGES)[number]>

export default function HQLeads() {
  const { rows } = useList('leads', { order: [{ column: 'created_at', ascending: false }] }, { scope: 'none' })
  const orgs = useList('organizations', {}, { scope: 'none' }).rows
  const [tab, setTab] = useState<'all' | Status>('all')
  const [q, setQ] = useState('')
  const [edit, setEdit] = useState<Partial<Lead> | null>(null)
  const [trial, setTrial] = useState<Lead | null>(null)
  const [sel, setSel] = useState<string[]>([])
  const [compose, setCompose] = useState(false)
  const [sender, setSender] = useState(false)
  const today = new Date().toISOString().slice(0, 10)
  const due = rows.filter((l) => l.follow_up_on && l.follow_up_on <= today && !['won', 'lost'].includes(l.status))
  const list = useMemo(() => rows.filter((l) => (tab === 'all' || l.status === tab) && (!q || `${l.name} ${l.clinic_name} ${l.city} ${l.phone} ${l.email}`.toLowerCase().includes(q.toLowerCase()))), [rows, tab, q])
  const orgOf = (l: Lead) => orgs.find((o) => o.id === l.org_id)

  const setStatus = async (l: Lead, status: Status) => { await db.table('leads').update(l.id, { status }); toast.success(`${l.name} → ${ST[status].label}`) }

  return (
    <div>
      <PageHeader title="Leads" subtitle="Website enquiries and your own prospects. Start a trial in one click." actions={<><Button icon={<Settings2 className="size-4" />} onClick={() => setSender(true)}>WhatsApp sender</Button><Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEdit({ status: 'new', plan: 'growth', source: 'manual' })}>Add lead</Button></>} />
      <div className="mb-3 grid grid-cols-3 gap-3 sm:grid-cols-6">
        {STAGES.map((s) => <Card key={s.key} hover className="cursor-pointer p-3.5" onClick={() => setTab(s.key)}><div className="text-xs text-muted">{s.label}</div><div className="mt-1 text-2xl font-medium num">{rows.filter((l) => l.status === s.key).length}</div></Card>)}
      </div>
      {due.length > 0 && <Card className="mb-3 flex items-center gap-3 p-4 text-sm"><CalendarClock className="size-5 text-clay" /><span className="flex-1"><b>{due.length}</b> follow-up{due.length > 1 ? 's' : ''} due: {due.slice(0, 3).map((l) => l.name).join(', ')}{due.length > 3 ? '…' : ''}</span></Card>}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Tabs id="lead-tabs" size="sm" value={tab} onChange={setTab} items={[{ value: 'all', label: 'All', count: rows.length }, ...STAGES.map((s) => ({ value: s.key, label: s.label }))]} />
        <label className="ml-1 flex items-center gap-2 text-sm text-ink-2"><input type="checkbox" className="size-4 accent-[rgb(var(--accent))]" checked={list.length > 0 && list.every((l) => sel.includes(l.id))} onChange={(e) => setSel(e.target.checked ? [...new Set([...sel, ...list.map((l) => l.id)])] : sel.filter((id) => !list.some((l) => l.id === id)))} />Select all</label>
        {sel.length > 0 && <Button size="sm" variant="primary" icon={<Megaphone className="size-4" />} onClick={() => setCompose(true)}>Message {sel.length}</Button>}
        <div className="relative ml-auto w-full sm:w-64"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" /><Input className="!pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search leads" /></div>
      </div>
      {list.length === 0 ? <Card><EmptyState icon={<Rocket />} title="No leads here" body="Website enquiries land here automatically." /></Card> : (
        <Card className="divide-y divide-[rgb(var(--line)/0.07)] overflow-hidden">
          {list.map((l, i) => {
            const o = orgOf(l)
            return (
              <motion.div key={l.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(i, 12) * 0.02 }} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                <input type="checkbox" aria-label={`Select ${l.name}`} className="size-4 accent-[rgb(var(--accent))]" checked={sel.includes(l.id)} onChange={(e) => setSel(e.target.checked ? [...sel, l.id] : sel.filter((x) => x !== l.id))} />
                <button className="min-w-[12rem] flex-1 text-left" onClick={() => setEdit(l)}>
                  <div className="flex flex-wrap items-center gap-2 font-medium">{l.name}{l.clinic_name && <span className="text-sm font-normal text-ink-2">· {l.clinic_name}</span>}</div>
                  <div className="text-xs text-muted">{[l.city, fmtPhone(l.phone), l.email].filter(Boolean).join(' · ')} · {fmtDate(l.created_at, 'd MMM')}{l.source && ` · ${l.source}`}{l.follow_up_on && <span className={l.follow_up_on <= today ? ' text-clay' : ''}> · follow up {fmtDate(l.follow_up_on, 'd MMM')}</span>}</div>
                  {o && <div className="mt-0.5 text-xs text-accent-text">Trial: {o.name} · {o.status}{o.trial_ends_at && ` until ${fmtDate(o.trial_ends_at, 'd MMM')}`}</div>}
                </button>
                <Badge tone="violet">{planByKey[l.plan ?? 'growth']?.name ?? l.plan}</Badge>
                <Select aria-label={`Status for ${l.name}`} className="!w-32 !py-1.5" value={l.status} onChange={(e) => void setStatus(l, e.target.value as Status)} options={STAGES.map((s) => ({ value: s.key, label: s.label }))} />
                <Button size="sm" variant="ghost" icon={<MessageCircle className="size-4" />} onClick={() => openWhatsApp(l.phone, `Hi ${l.name.split(' ')[0]}, this is Himanshu from DentoSys 👋 Thanks for your interest in DentoSys for ${l.clinic_name ?? 'your clinic'}. When is a good time for a quick 15-minute demo?`)} aria-label="WhatsApp" />
                {!l.org_id ? <Button size="sm" variant="primary" icon={<Rocket className="size-4" />} onClick={() => setTrial(l)}>Start trial</Button>
                  : <Button size="sm" icon={<Copy className="size-4" />} onClick={() => void navigator.clipboard.writeText(inviteLink(o ?? { name: l.clinic_name ?? '' }, { email: l.email ?? '', name: l.name, phone: l.phone })).then(() => toast.success('Owner invite link copied'))}>Invite link</Button>}
              </motion.div>
            )
          })}
        </Card>
      )}
      <LeadDrawer lead={edit} onClose={() => setEdit(null)} onTrial={(l) => { setEdit(null); setTrial(l) }} />
      <TrialModal lead={trial} onClose={() => setTrial(null)} />
      {compose && <ComposeModal leads={rows.filter((l) => sel.includes(l.id))} onClose={(sent) => { setCompose(false); if (sent) setSel([]) }} />}
      <Modal open={sender} onClose={() => setSender(false)} size="xl" title="WhatsApp sender for leads" subtitle="DentoSys HQ's own number (e.g. your WAHA server). Separate from every clinic's sender. Only super admins can see it.">
        <MessagingConfigForm hq />
      </Modal>
    </div>
  )
}

function LeadDrawer({ lead, onClose, onTrial }: { lead: Partial<Lead> | null; onClose: () => void; onTrial: (l: Lead) => void }) {
  const [f, setF] = useState<Partial<Lead>>({})
  const [key, setKey] = useState<string | undefined>()
  if (lead && key !== (lead.id ?? 'new')) { setKey(lead.id ?? 'new'); setF(lead) }
  const save = async () => {
    if (!f.name || !f.phone) return toast.error('Name and phone are required')
    const { id, created_at: _c, updated_at: _u, ...rest } = f as Lead
    if (id) await db.table('leads').update(id, rest); else await db.table('leads').insert({ ...rest, status: rest.status ?? 'new' })
    toast.success('Lead saved'); onClose()
  }
  return (
    <Drawer open={!!lead} onClose={onClose} title={lead?.id ? lead.name ?? 'Lead' : 'New lead'} subtitle={lead?.id ? `Received ${fmtDate(lead.created_at)}${lead.source ? ` · ${lead.source}` : ''}` : undefined}
      footer={<>{lead?.id && !lead.org_id && <Button className="mr-auto" icon={<Rocket className="size-4" />} onClick={() => onTrial(f as Lead)}>Start trial</Button>}<Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={() => void save()}>Save</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div><Label required>Name</Label><Input value={f.name ?? ''} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div><Label>Clinic</Label><Input value={f.clinic_name ?? ''} onChange={(e) => setF({ ...f, clinic_name: e.target.value })} /></div>
        <div><Label required>Phone</Label><div className="flex gap-2"><PhoneInput className="flex-1" value={f.phone ?? ''} onChange={(v) => setF({ ...f, phone: v })} />{f.phone && <a href={`tel:${f.phone}`}><Button icon={<Phone className="size-4" />} aria-label="Call" /></a>}</div></div>
        <div><Label>Email</Label><Input type="email" value={f.email ?? ''} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
        <div><Label>City</Label><Input value={f.city ?? ''} onChange={(e) => setF({ ...f, city: e.target.value })} /></div>
        <div><Label>Interested in</Label><Select value={f.plan ?? 'growth'} onChange={(e) => setF({ ...f, plan: e.target.value as PlanKey })} options={(['starter', 'growth', 'enterprise'] as const).map((p) => ({ value: p, label: planByKey[p].name }))} /></div>
        <div><Label>Stage</Label><Select value={f.status ?? 'new'} onChange={(e) => setF({ ...f, status: e.target.value as Status })} options={STAGES.map((s) => ({ value: s.key, label: s.label }))} /></div>
        <div><Label>Next follow-up</Label><Input type="date" value={f.follow_up_on ?? ''} onChange={(e) => setF({ ...f, follow_up_on: e.target.value || null })} /></div>
        {f.message && <div className="sm:col-span-2"><Label>Their message</Label><div className="rounded-xl bg-[rgb(var(--line)/0.04)] p-3 text-sm text-ink-2">{f.message}</div></div>}
        {lead?.id && <LeadHistory leadId={lead.id} />}
        <div className="sm:col-span-2"><Label>Notes</Label><Textarea rows={4} value={f.notes ?? ''} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="Call notes, objections, chairs, current software…" /></div>
      </div>
    </Drawer>
  )
}

function TrialModal({ lead, onClose }: { lead: Lead | null; onClose: () => void }) {
  const [f, setF] = useState({ clinic_name: '', owner_name: '', email: '', phone: '', city: '', plan: 'growth' as PlanKey, days: 14 })
  const [key, setKey] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<null | { link: string; name: string }>(null)
  if (lead && key !== lead.id) { setKey(lead.id); setDone(null); setF({ clinic_name: lead.clinic_name ?? '', owner_name: lead.name, email: lead.email ?? '', phone: lead.phone, city: lead.city ?? '', plan: lead.plan ?? 'growth', days: 14 }) }
  const go = async () => {
    if (!f.clinic_name || !f.email) return toast.error('Clinic name and owner email are required')
    setBusy(true)
    try {
      const org = await createTrialOrg({ ...f, lead: lead! })
      setDone({ name: org.name, link: inviteLink(org, { email: f.email, name: f.owner_name, phone: f.phone }) })
      toast.success(`${org.name} is ready — ${f.days}-day trial`)
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Modal open={!!lead} onClose={onClose} title={done ? 'Trial ready' : 'Start a trial'} subtitle={done ? done.name : 'Creates the clinic with branches, roles, price list, medicines and an owner invite.'}
      footer={done ? <Button variant="primary" onClick={onClose}>Done</Button> : <><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} icon={<Rocket className="size-4" />} onClick={() => void go()}>Create trial clinic</Button></>}>
      {done ? (
        <div className="space-y-3 text-sm">
          <p className="text-ink-2">Send this link to the owner. They set a password and land straight in their clinic as Owner.</p>
          <div className="field break-all font-mono text-xs">{done.link}</div>
          <div className="flex flex-wrap gap-2">
            <Button icon={<Copy className="size-4" />} onClick={() => void navigator.clipboard.writeText(done.link).then(() => toast.success('Copied'))}>Copy link</Button>
            <Button variant="primary" icon={<MessageCircle className="size-4" />} onClick={() => openWhatsApp(f.phone, `Hi ${f.owner_name.split(' ')[0]} 👋 Your DentoSys clinic “${done.name}” is ready with a ${f.days}-day free trial.\n\nSet your password here (use ${f.email}):\n${done.link}\n\nI'll call you to help set it up.`)}>Send on WhatsApp</Button>
            <a href="/hq/clinics"><Button variant="ghost" icon={<ExternalLink className="size-4" />}>Organisations</Button></a>
          </div>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><Label required>Clinic name</Label><Input value={f.clinic_name} onChange={(e) => setF({ ...f, clinic_name: e.target.value })} /></div>
          <div><Label>Owner name</Label><Input value={f.owner_name} onChange={(e) => setF({ ...f, owner_name: e.target.value })} /></div>
          <div><Label required>Owner email</Label><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
          <div><Label>Mobile</Label><PhoneInput value={f.phone} onChange={(v) => setF({ ...f, phone: v })} /></div>
          <div><Label>City</Label><Input value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></div>
          <div><Label>Plan</Label><Select value={f.plan} onChange={(e) => setF({ ...f, plan: e.target.value as PlanKey })} options={(['starter', 'growth', 'enterprise'] as const).map((p) => ({ value: p, label: planByKey[p].name }))} /></div>
          <div><Label>Trial length</Label><Select value={String(f.days)} onChange={(e) => setF({ ...f, days: Number(e.target.value) })} options={[7, 14, 21, 30, 45, 60].map((d) => ({ value: String(d), label: `${d} days` }))} /></div>
        </div>
      )}
    </Modal>
  )
}

const firstName = (n: string) => n.replace(/^\s*(dr|mr|mrs|ms|prof)\.?\s+/i, '').split(' ')[0] || 'there'

const LEAD_TEMPLATES: { label: string; body: string }[] = [
  { label: 'Book a demo', body: 'Hi {{name}}, this is Himanshu from DentoSys 👋 Thanks for your interest in DentoSys for {{clinic}}. Can I show you a quick 15-minute demo this week? Reply with a time that suits you.' },
  { label: 'Free trial', body: 'Hi {{name}}, you can try DentoSys free for 14 days at {{clinic}}: appointments, WhatsApp reminders, billing with UPI, prescriptions and AI patient briefs. Start here: https://dentosys.in/app/onboarding' },
  { label: 'Follow-up', body: 'Hi {{name}}, just checking in. Did you get a chance to look at DentoSys for {{clinic}}? Happy to help you set it up. — Himanshu' },
  { label: 'Trial ending', body: 'Hi {{name}}, your DentoSys trial for {{clinic}} ends soon. Reply here and I will help you pick a plan and move your data over. — Himanshu' },
]

function ComposeModal({ leads, onClose }: { leads: Lead[]; onClose: (sent: boolean) => void }) {
  const [body, setBody] = useState(LEAD_TEMPLATES[0].body)
  const [busy, setBusy] = useState(false)
  const first = leads[0]
  const preview = first ? body.replace(/\{\{name\}\}/g, firstName(first.name)).replace(/\{\{clinic\}\}/g, first.clinic_name || 'your clinic').replace(/\{\{city\}\}/g, first.city ?? '') : body
  const noPhone = leads.filter((l) => !l.phone).length
  const send = async () => {
    if (leads.length > 100) return toast.error('Send to at most 100 leads at a time')
    setBusy(true)
    try {
      const r = await db.fn.call<{ sent: number; queued: number; failed: number; skipped: number }>('hq_send_lead_messages', { p_lead_ids: leads.map((l) => l.id), p_body: body })
      if (r.sent) toast.success(`Sent to ${r.sent} lead${r.sent === 1 ? '' : 's'}${r.skipped ? ` · ${r.skipped} without a number` : ''}`)
      if (r.queued) toast.error(`${r.queued} not sent: set up the WhatsApp sender first (Leads → WhatsApp sender).`)
      if (r.failed) toast.error(`${r.failed} failed. Open a lead to see the reason.`)
      onClose(r.sent > 0)
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={() => onClose(false)} size="lg" title={`Message ${leads.length} lead${leads.length === 1 ? '' : 's'}`} subtitle="Sent one by one from the HQ WhatsApp sender. New leads move to Contacted."
      footer={<><Button variant="ghost" onClick={() => onClose(false)}>Cancel</Button><Button variant="primary" icon={<Megaphone className="size-4" />} loading={busy} onClick={() => void send()}>Send</Button></>}>
      <div className="space-y-3.5">
        <div className="flex flex-wrap gap-1.5">{LEAD_TEMPLATES.map((t) => <button key={t.label} onClick={() => setBody(t.body)} className={`rounded-full border px-3 py-1.5 text-xs ${body === t.body ? 'border-transparent bg-accent text-accent-ink' : 'hairline text-ink-2'}`}>{t.label}</button>)}</div>
        <div><Label help="{{name}} {{clinic}} {{city}}">Message</Label><Textarea rows={5} value={body} onChange={(e) => setBody(e.target.value)} /></div>
        <div className="rounded-2xl bg-[rgb(var(--line)/0.05)] p-3 text-sm"><div className="label mb-1">Preview{first ? ` for ${first.name}` : ''}</div><p className="whitespace-pre-line text-ink-2">{preview}</p></div>
        {noPhone > 0 && <p className="text-xs text-clay">{noPhone} selected lead{noPhone === 1 ? ' has' : 's have'} no mobile number and will be skipped.</p>}
      </div>
    </Modal>
  )
}

function LeadHistory({ leadId }: { leadId: string }) {
  const rows = useList('lead_messages', { filters: [{ column: 'lead_id', op: 'eq', value: leadId }], order: [{ column: 'created_at', ascending: false }], limit: 20 }, { scope: 'none' }).rows
  if (!rows.length) return null
  return (
    <div className="sm:col-span-2">
      <Label>Messages sent</Label>
      <div className="space-y-2">
        {rows.map((m) => (
          <div key={m.id} className="rounded-xl bg-[rgb(var(--line)/0.04)] p-3 text-sm">
            <div className="mb-1 flex items-center gap-2 text-xs text-muted">{fmtDate(m.created_at, 'd MMM, h:mm a')}<Badge tone={m.status === 'failed' ? 'rose' : m.status === 'queued' ? 'neutral' : 'mint'}>{m.status}</Badge></div>
            <p className="whitespace-pre-line text-ink-2">{m.body}</p>
            {m.error && <p className="mt-1 text-xs text-rose">{m.error}</p>}
          </div>
        ))}
      </div>
    </div>
  )
}
