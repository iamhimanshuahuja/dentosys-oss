/* Patient portal pages: Home, Visits, Invoices, Prescriptions, Treatment plan. Data is loaded once by the shell (Portal.tsx). */
import { Link, useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { CalendarPlus, ClipboardList, Eye, FileText, Phone, Pill, Printer, ReceiptIndianRupee, Users, Wallet, X } from 'lucide-react'
import { parseISO } from 'date-fns'
import type { Appointment, Clinic, Invoice, Membership, Organization, Patient, PatientDocument, PlanItem, Prescription, TreatmentPlan } from '@/data/types'
import { useState } from 'react'
import { toast } from 'sonner'
import { db } from '@/data'
import { useTenant } from '@/app/tenant'
import { useList } from '@/lib/hooks'
import { PrivacyNoticeBody } from '@/components/PrivacyNotice'
import { Modal } from '@/components/ui/overlay'
import { DocThumb, DocView } from '@/components/DocFile'
import { fmtDate, fmtDateTime, money } from '@/lib/utils'
import { upiLink, upiNote } from '@/lib/upi'
import { APPT_STATUS, INVOICE_STATUS } from '@/config/status'
import { Badge, Button, Card, CardHeader, EmptyState, Stagger, type BadgeTone } from '@/components/ui/core'

export interface PortalCtx {
  patient: Patient
  patients: Patient[]
  org: Organization | null
  clinic: Clinic | null
  appts: Appointment[]
  upcoming: Appointment[]
  past: Appointment[]
  invoices: Invoice[]
  rx: Prescription[]
  due: number
  types: Record<string, { name: string; color?: string }>
  M: Record<string, Membership>
  canBook: boolean
  showInvoices: boolean
  showRx: boolean
  allowCancel: boolean
  upi: string
  upiTpl: string
  onCancel: (id: string) => void
  /** booking page with the patient's name and mobile already filled in */
  bookUrl: string
  plans: TreatmentPlan[]
  planItems: PlanItem[]
  /** X-rays and reports, only when the clinic turns on Show X-rays & documents */
  docs: PatientDocument[]
  showDocs: boolean
}

const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening' }
export const docPath = (kind: 'rx' | 'invoice', id: string, print = false) => `/portal/doc/${kind}/${id}${print ? '?print=1' : ''}`

function PageTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mb-5"><h1 className="text-2xl font-medium tracking-tight sm:text-3xl">{title}</h1>{subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}</motion.div>
}

function VisitRow({ a, d }: { a: Appointment; d: PortalCtx }) {
  const future = parseISO(a.starts_at) > new Date() && !['cancelled', 'no_show', 'completed'].includes(a.status)
  return (
    <div className="flex items-center gap-3 rounded-xl px-2 py-2">
      <span className="h-8 w-1 shrink-0 rounded-full" style={{ background: d.types[a.type_id ?? '']?.color }} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm">{d.types[a.type_id ?? '']?.name ?? 'Visit'}{d.M[a.doctor_id]?.full_name ? ` · ${d.M[a.doctor_id].full_name}` : ''}</div>
        <div className="text-xs text-muted">{fmtDateTime(a.starts_at)}</div>
      </div>
      <Badge tone={APPT_STATUS[a.status].tone}>{APPT_STATUS[a.status].label}</Badge>
      {future && d.allowCancel && <Button size="sm" variant="ghost" aria-label="Cancel appointment" icon={<X className="size-4" />} onClick={() => d.onCancel(a.id)} />}
    </div>
  )
}

function InvoiceRow({ i, d }: { i: Invoice; d: PortalCtx }) {
  const nav = useNavigate()
  const owing = i.status !== 'void' && i.balance > 0
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl px-2 py-2.5">
      <ReceiptIndianRupee className="size-4 shrink-0 text-muted" />
      <div className="min-w-[7rem] flex-1">
        <div className="font-mono text-sm">{i.number}</div>
        <div className="text-xs text-muted">{fmtDate(i.issued_on)}{owing ? ` · ${money(i.balance)} due` : ''}</div>
      </div>
      <Badge tone={INVOICE_STATUS[i.status].tone}>{INVOICE_STATUS[i.status].label}</Badge>
      <span className="w-20 text-right text-sm num">{money(i.total)}</span>
      <div className="flex gap-1.5">
        {owing && d.upi && <a href={upiLink({ vpa: d.upi, name: d.org?.name ?? '', amount: i.balance, note: upiNote(d.upiTpl, { patient: d.patient.first_name, invoice: i.number, clinic: d.org?.name }) })}><Button size="sm" variant="primary" icon={<Wallet className="size-4" />}>Pay</Button></a>}
        <Button size="sm" icon={<Eye className="size-4" />} onClick={() => nav(docPath('invoice', i.id))}>View</Button>
        <Button size="sm" aria-label={`Print or save ${i.number}`} icon={<Printer className="size-4" />} onClick={() => nav(docPath('invoice', i.id, true))}><span className="hidden sm:inline">Print / PDF</span></Button>
      </div>
    </div>
  )
}

function RxCard({ p }: { p: Prescription }) {
  const nav = useNavigate()
  return (
    <div className="flex flex-col rounded-2xl border hairline p-3.5">
      <div className="flex items-center gap-2 text-sm font-medium"><Pill className="size-4 shrink-0 text-accent-text" />{p.diagnosis ?? 'Prescription'}</div>
      <div className="text-xs text-muted">{fmtDate(p.created_at)}</div>
      <ul className="mt-2 flex-1 space-y-0.5 text-sm text-ink-2">{p.items.map((it, k) => <li key={k}>• {it.name} — {it.frequency} × {it.duration}</li>)}</ul>
      <div className="mt-3 flex gap-2">
        <Button size="sm" icon={<Eye className="size-4" />} onClick={() => nav(docPath('rx', p.id))}>View</Button>
        <Button size="sm" icon={<Printer className="size-4" />} onClick={() => nav(docPath('rx', p.id, true))}>Print / Save PDF</Button>
      </div>
    </div>
  )
}

const NoVisits = () => <EmptyState className="py-8" icon={<CalendarPlus className="size-6" />} title="No visits yet" body="Your appointments will show up here." />
const NoInvoices = () => <EmptyState className="py-8" icon={<ReceiptIndianRupee className="size-6" />} title="No invoices yet" body="Bills from your visits appear here." />
const NoRx = () => <EmptyState className="py-8" icon={<FileText className="size-6" />} title="No prescriptions yet" body="Medicines and advice from your doctor appear here after a visit." />

/* ── Home ───────────────────────────────────────────────────────────────── */
export function PortalHome({ d }: { d: PortalCtx }) {
  const nav = useNavigate()
  const next = d.upcoming[0]
  const multi = d.patients.length > 1
  const first = d.patient.first_name
  return (
    <>
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mb-5">
        <div className="text-sm text-muted">{d.org?.name}{d.clinic ? ` · ${d.clinic.name}` : ''}</div>
        <h1 className="mt-1 text-3xl font-medium tracking-tight"><span className="accent-underline">{greeting()}, {first}</span></h1>
      </motion.div>

      <Stagger className="grid gap-3 sm:grid-cols-3">
        <Card tint="olive" className="p-5 sm:col-span-2">
          <div className="text-xs text-ink-2">Next visit{multi ? ` for ${first}` : ''}</div>
          {next ? <>
            <div className="mt-1 text-2xl font-medium">{fmtDate(next.starts_at, 'EEE d MMM')} · {fmtDate(next.starts_at, 'h:mm a')}</div>
            <div className="text-sm text-ink-2">{d.types[next.type_id ?? '']?.name ?? 'Visit'} with {d.M[next.doctor_id]?.full_name} · {d.clinic?.name}</div>
            <div className="mt-4 flex gap-2">
              {d.clinic?.address && <a target="_blank" rel="noreferrer" href={`https://maps.google.com/?q=${encodeURIComponent(d.clinic.address)}`}><Button size="sm">Directions</Button></a>}
              {d.allowCancel && <Button size="sm" variant="ghost" icon={<X className="size-4" />} onClick={() => d.onCancel(next.id)}>Cancel</Button>}
            </div>
          </> : <div className="mt-2 text-sm text-ink-2">Nothing booked yet. Pick a time that suits you.</div>}
        </Card>
        <Card tint={d.due > 0 ? 'clay' : 'blue'} className="p-5">
          <div className="text-xs text-ink-2">Balance due{multi ? ` for ${first}` : ''}</div>
          <div className="mt-1 text-2xl font-medium num">{money(d.due)}</div>
          {d.due > 0 && d.upi
            ? <a href={upiLink({ vpa: d.upi, name: d.org?.name ?? '', amount: d.due, note: upiNote(d.upiTpl, { patient: d.patient.first_name, clinic: d.org?.name }) })}><Button size="sm" variant="primary" className="mt-3">Pay via UPI</Button></a>
            : d.due === 0 && <div className="mt-2 text-sm text-ink-2">All settled. Thank you!</div>}
        </Card>
      </Stagger>

      {d.canBook && <Button variant="primary" size="lg" className="mt-4 w-full justify-center sm:w-auto" icon={<CalendarPlus className="size-5" />} onClick={() => nav(d.bookUrl)}>Book an appointment</Button>}

      {d.plans.length > 0 && (
        <Link to="/portal/plan" className="mt-4 flex items-center gap-3 rounded-2xl border hairline p-4 text-sm transition hover:bg-[rgb(var(--line)/0.04)]">
          <ClipboardList className="size-5 shrink-0 text-accent-text" />
          <span className="min-w-0 flex-1"><span className="block font-medium">Your treatment plan</span><span className="block truncate text-xs text-muted">{d.plans[0].title} · estimate {money(planTotal(d.plans[0], d.planItems))}</span></span>
          <span className="text-xs text-muted">View</span>
        </Link>
      )}

      {multi && (
        <div className="mt-4 flex items-start gap-3 rounded-2xl border hairline p-4 text-sm text-ink-2">
          <Users className="mt-0.5 size-4 shrink-0 text-accent-text" />
          <div className="flex-1">
            Someone else in your family isn't here yet? Ask the clinic to add them with your phone number, and they'll appear in the profile list.
            {d.clinic?.phone && <a className="mt-2 flex items-center gap-1.5 font-medium text-ink" href={`tel:${d.clinic.phone}`}><Phone className="size-3.5" />Call {d.clinic.name}</a>}
          </div>
        </div>
      )}

      <div className="mt-6 grid gap-3 lg:grid-cols-2">
        <Card className="pb-3">
          <CardHeader title="Recent visits" action={<Link to="/portal/visits" className="-my-2 inline-flex min-h-9 items-center px-1 text-xs text-muted hover:text-ink">View all</Link>} />
          <div className="mt-2 space-y-1 px-3">{[...d.upcoming, ...d.past].slice(0, 4).map((a) => <VisitRow key={a.id} a={a} d={d} />)}
            {d.appts.length === 0 && <NoVisits />}</div>
        </Card>
        {d.showInvoices && (
          <Card className="pb-3">
            <CardHeader title="Latest invoices" action={<Link to="/portal/invoices" className="-my-2 inline-flex min-h-9 items-center px-1 text-xs text-muted hover:text-ink">View all</Link>} />
            <div className="mt-2 space-y-1 px-3">{d.invoices.slice(0, 3).map((i) => <InvoiceRow key={i.id} i={i} d={d} />)}{d.invoices.length === 0 && <NoInvoices />}</div>
          </Card>
        )}
        {d.showRx && (
          <Card className="pb-3 lg:col-span-2">
            <CardHeader title="Latest prescriptions" action={<Link to="/portal/prescriptions" className="-my-2 inline-flex min-h-9 items-center px-1 text-xs text-muted hover:text-ink">View all</Link>} />
            <div className="mt-2 grid gap-2 px-4 sm:grid-cols-2">{d.rx.slice(0, 2).map((p) => <RxCard key={p.id} p={p} />)}{d.rx.length === 0 && <div className="sm:col-span-2"><NoRx /></div>}</div>
          </Card>
        )}
      </div>
    </>
  )
}

/* ── Visits ─────────────────────────────────────────────────────────────── */
export function PortalVisits({ d }: { d: PortalCtx }) {
  const nav = useNavigate()
  return (
    <>
      <PageTitle title="Visits" subtitle={`${d.patient.first_name}'s appointments`} />
      {d.canBook && <Button variant="primary" className="mb-4" icon={<CalendarPlus className="size-4" />} onClick={() => nav(d.bookUrl)}>Book an appointment</Button>}
      {d.upcoming.length > 0 && <Card className="mb-3 pb-3"><CardHeader title="Upcoming" /><div className="mt-2 space-y-1 px-3">{d.upcoming.map((a) => <VisitRow key={a.id} a={a} d={d} />)}</div></Card>}
      <Card className="pb-3"><CardHeader title="History" /><div className="mt-2 space-y-1 px-3">{d.past.map((a) => <VisitRow key={a.id} a={a} d={d} />)}{d.past.length === 0 && <NoVisits />}</div></Card>
    </>
  )
}

/* ── Invoices ───────────────────────────────────────────────────────────── */
export function PortalInvoices({ d }: { d: PortalCtx }) {
  return (
    <>
      <PageTitle title="Invoices" subtitle="View, print or save any bill as a PDF." />
      {d.due > 0 && <div className="mb-3 flex items-center justify-between gap-3 rounded-2xl border hairline p-4 text-sm"><span className="text-ink-2">Outstanding balance</span><span className="text-lg font-medium num">{money(d.due)}</span></div>}
      <Card className="pb-3"><div className="mt-2 space-y-1 px-3 pt-2">{d.invoices.map((i) => <InvoiceRow key={i.id} i={i} d={d} />)}{d.invoices.length === 0 && <NoInvoices />}</div></Card>
    </>
  )
}

/* ── Prescriptions ──────────────────────────────────────────────────────── */
export function PortalPrescriptions({ d }: { d: PortalCtx }) {
  return (
    <>
      <PageTitle title="Prescriptions" subtitle="View, print or save any prescription as a PDF." />
      <div className="grid gap-3 sm:grid-cols-2">{d.rx.map((p) => <RxCard key={p.id} p={p} />)}</div>
      {d.rx.length === 0 && <Card><NoRx /></Card>}
    </>
  )
}

/* ── Treatment plan ─────────────────────────────────────────────────────── */
const PLAN_LABEL: Record<string, { label: string; tone: BadgeTone }> = {
  proposed: { label: 'Proposed', tone: 'cream' }, accepted: { label: 'Accepted', tone: 'sky' }, in_progress: { label: 'In progress', tone: 'sky' },
  completed: { label: 'Completed', tone: 'accent' }, declined: { label: 'Declined', tone: 'neutral' },
}
const ITEM_LABEL: Record<string, string> = { planned: 'Planned', scheduled: 'Booked', in_progress: 'In progress', completed: 'Done', cancelled: 'Dropped' }
const itemAmount = (i: PlanItem) => Math.max(0, Number(i.price) * Number(i.qty || 1) - Number(i.discount || 0))
export const planTotal = (p: TreatmentPlan, items: PlanItem[]) =>
  Math.max(0, items.filter((i) => i.plan_id === p.id && i.status !== 'cancelled').reduce((t, i) => t + itemAmount(i), 0) - Number(p.discount || 0))

export function PortalPlan({ d }: { d: PortalCtx }) {
  const nav = useNavigate()
  return (
    <>
      <PageTitle title="Treatment plan" subtitle="What your doctor has planned, and the estimate. Ask the clinic if anything is unclear." />
      {d.plans.length === 0 && <Card><EmptyState className="py-8" icon={<ClipboardList className="size-6" />} title="No treatment plan yet" body="When your doctor plans treatment, it shows up here with the estimate." /></Card>}
      <div className="space-y-3">
        {d.plans.map((p) => {
          const items = d.planItems.filter((i) => i.plan_id === p.id).sort((a, b) => a.phase - b.phase)
          const done = items.filter((i) => i.status === 'completed').length
          const live = items.filter((i) => i.status !== 'cancelled')
          return (
            <Card key={p.id} className="p-4 sm:p-5">
              <div className="flex flex-wrap items-start gap-2">
                <div className="min-w-0 flex-1"><div className="font-medium">{p.title}</div><div className="text-xs text-muted">{d.M[p.doctor_id ?? '']?.full_name ?? ''}{p.accepted_on ? ` · accepted ${fmtDate(p.accepted_on)}` : ` · ${fmtDate(p.created_at)}`}</div></div>
                <Badge tone={PLAN_LABEL[p.status]?.tone ?? 'neutral'}>{PLAN_LABEL[p.status]?.label ?? p.status}</Badge>
              </div>
              <div className="mt-3 divide-y divide-[rgb(var(--line)/0.07)]">
                {items.map((i) => (
                  <div key={i.id} className={`flex items-center gap-3 py-2 text-sm ${i.status === 'cancelled' ? 'text-muted line-through' : ''}`}>
                    <span className="min-w-0 flex-1"><span className="block truncate">{i.name}{i.tooth ? ` · tooth ${i.tooth}` : ''}</span><span className="block text-xs text-muted">{ITEM_LABEL[i.status] ?? i.status}{live.length > 1 && i.phase ? ` · step ${i.phase}` : ''}</span></span>
                    <span className="shrink-0 num">{money(itemAmount(i))}</span>
                  </div>
                ))}
              </div>
              <div className="mt-2 flex items-center gap-3 border-t hairline pt-3 text-sm">
                <span className="flex-1 text-muted">{done} of {live.length} done{Number(p.discount) > 0 ? ` · plan discount ${money(p.discount)}` : ''}</span>
                <span className="font-medium num">Estimate {money(planTotal(p, d.planItems))}</span>
              </div>
              {d.canBook && p.status !== 'completed' && p.status !== 'declined' && <Button size="sm" variant="primary" className="mt-3" icon={<CalendarPlus className="size-4" />} onClick={() => nav(d.bookUrl)}>Book the next visit</Button>}
            </Card>
          )
        })}
      </div>
    </>
  )
}

/* ── Documents (X-rays, photos, reports) ────────────────────────────────── */
const KIND: Record<string, string> = { xray: 'X-ray', photo: 'Photo', consent: 'Consent', report: 'Report', other: 'File' }
export function PortalDocuments({ d }: { d: PortalCtx }) {
  const [view, setView] = useState<PatientDocument | null>(null)
  return (
    <>
      <PageTitle title="X-rays & documents" subtitle="Files your clinic has shared with you. Tap one to open it." />
      {d.docs.length === 0 && <Card><EmptyState className="py-8" icon={<FileText className="size-6" />} title="No documents yet" body="X-rays and reports from your visits appear here." /></Card>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {d.docs.map((doc) => (
          <button key={doc.id} type="button" onClick={() => setView(doc)} className="group relative aspect-square overflow-hidden rounded-2xl border hairline bg-[rgb(var(--line)/0.04)] text-left">
            <DocThumb name={doc.name} url={doc.url} />
            <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 p-2 text-[11px] text-white"><span className="block truncate">{doc.name}</span><span className="opacity-70">{KIND[doc.kind] ?? doc.kind} · {fmtDate(doc.created_at)}</span></span>
          </button>
        ))}
      </div>
      <Modal open={!!view} onClose={() => setView(null)} size="xl" title={view?.name} subtitle={view ? `${KIND[view.kind] ?? view.kind} · ${fmtDate(view.created_at)}` : undefined}>
        {view && <DocView name={view.name} url={view.url} />}
      </Modal>
    </>
  )
}

/* Privacy & consent (DPDP Act 2023): the notice, what the patient agreed to, withdraw a purpose, and requests to the clinic. */
export function PortalPrivacy({ d }: { d: PortalCtx }) {
  const { cfg } = useTenant()
  const pid = d.patient.id
  const log = useList('privacy_consents', { filters: [{ column: 'patient_id', op: 'eq', value: pid }], order: [{ column: 'at', ascending: false }] }).rows
  const reqs = useList('data_requests', { filters: [{ column: 'patient_id', op: 'eq', value: pid }], order: [{ column: 'created_at', ascending: false }] }).rows
  const [ask, setAsk] = useState<null | 'access' | 'correct' | 'erase' | 'grievance'>(null)
  const [details, setDetails] = useState('')
  const [busy, setBusy] = useState(false)
  const [showNotice, setShowNotice] = useState(false)
  const call = async (kind: string, extra: { p_details?: string | null; p_purposes?: string[] | null }) => {
    setBusy(true)
    try { await db.fn.call('portal_privacy_request', { p_kind: kind, p_details: extra.p_details ?? null, p_purposes: extra.p_purposes ?? null, p_patient: pid }); return true }
    catch (e) { toast.error((e as Error).message); return false } finally { setBusy(false) }
  }
  const withdraw = async (purpose: 'reminders' | 'offers') => {
    if (await call('withdraw', { p_purposes: [purpose] })) toast.success(purpose === 'offers' ? 'You will not get offers or greetings' : 'You will not get any messages from the clinic', { description: 'Tell the clinic if you change your mind.' })
  }
  const send = async () => {
    if (!ask) return
    if ((ask === 'correct' || ask === 'grievance') && !details.trim()) return toast.error(ask === 'correct' ? 'Tell us what to correct' : 'Tell us what went wrong')
    if (await call(ask, { p_details: details.trim() || null })) { toast.success('Request sent', { description: 'The clinic replies within 30 days.' }); setAsk(null); setDetails('') }
  }
  const ASK = { access: { title: 'Get a copy of my data', body: 'The clinic sends you the details, visits, bills and records it holds about you.' },
    correct: { title: 'Correct my details', body: 'Wrong date of birth, address, allergy or anything else? Tell us what to change.' },
    erase: { title: 'Delete my data', body: 'Your personal details are removed. Treatment and bill records the law asks the clinic to keep stay, without your name.' },
    grievance: { title: 'Raise a complaint', body: 'Not happy with how your data was handled? The grievance contact will reply.' } } as const
  const KIND_LABEL: Record<string, string> = { access: 'Copy of my data', correct: 'Correction', erase: 'Delete my data', withdraw: 'Withdraw consent', grievance: 'Complaint' }
  // the latest consent entry for a purpose wins; before any entry, the patient's message settings decide
  const latest = (k: 'reminders' | 'offers') => log.find((c) => c.purposes.includes(k))?.action
  const remindersOn = latest('reminders') ? latest('reminders') === 'given' : !d.patient.dnd_all
  const prefs = [
    { key: 'reminders' as const, label: 'Visit, prescription and bill messages', on: remindersOn },
    { key: 'offers' as const, label: 'Offers, check-up campaigns and greetings', on: remindersOn && (latest('offers') ? latest('offers') === 'given' : !d.patient.dnd_promo) },
  ]
  const pcfg = (key: string) => cfg('privacy', key) as string | number | undefined
  return (
    <Stagger className="space-y-4">
      <h1 className="text-2xl font-medium tracking-tight">Privacy &amp; consent</h1>
      <Card className="p-5" data-portal-consent>
        <div className="label mb-3">What you agreed to</div>
        <div className="flex items-start justify-between gap-3 border-b hairline pb-3 text-sm"><div><div className="font-medium">Treatment and records</div><div className="text-xs text-muted">Needed to treat you. Ask to delete your data below.</div></div><Badge tone="mint" className="!normal-case">Agreed</Badge></div>
        {prefs.map((p) => (
          <div key={p.key} className="flex items-center justify-between gap-3 border-b hairline py-3 text-sm last:border-0 last:pb-0">
            <div className="min-w-0"><div className="font-medium">{p.label}</div><div className="text-xs text-muted">{p.on ? 'You can stop these at any time.' : 'Stopped. Tell the clinic to turn them back on.'}</div></div>
            {p.on ? <Button size="sm" variant="ghost" loading={busy} onClick={() => void withdraw(p.key)}>Stop</Button> : <Badge className="!normal-case">Stopped</Badge>}
          </div>
        ))}
      </Card>
      <div className="grid gap-3 sm:grid-cols-2">
        {(Object.keys(ASK) as (keyof typeof ASK)[]).map((k) => (
          <button key={k} onClick={() => { setAsk(k); setDetails('') }} className="card p-4 text-left transition hover:bg-[rgb(var(--line)/0.04)]">
            <div className="font-medium">{ASK[k].title}</div><div className="mt-0.5 text-xs text-muted">{ASK[k].body}</div>
          </button>
        ))}
      </div>
      {reqs.length > 0 && (
        <Card className="p-5"><div className="label mb-2">Your requests</div>
          <ul className="divide-y divide-[rgb(var(--line)/0.07)] text-sm">{reqs.map((r) => (
            <li key={r.id} className="flex items-start justify-between gap-3 py-2.5"><div className="min-w-0"><div className="font-medium">{KIND_LABEL[r.kind]}</div><div className="text-xs text-muted">{fmtDate(r.created_at!)}{r.response ? ` · ${r.response}` : r.status === 'open' ? ` · reply by ${fmtDate(r.due_on)}` : ''}</div></div>
              <Badge tone={r.status === 'done' ? 'mint' : r.status === 'rejected' ? 'neutral' : 'cream'} className="!normal-case shrink-0">{r.status === 'in_progress' ? 'in progress' : r.status === 'rejected' ? 'declined' : r.status}</Badge></li>))}</ul>
        </Card>
      )}
      {log.length > 0 && <p className="text-xs text-muted">Consent history: {log.slice(0, 3).map((c) => `${c.action} (${c.purposes.join(', ')}) on ${fmtDate(c.at)}`).join(' · ')}</p>}
      <Card className="p-5">
        <button className="flex w-full items-center justify-between text-left font-medium" onClick={() => setShowNotice(!showNotice)}>Privacy notice<span className="text-sm text-accent-text">{showNotice ? 'Hide' : 'Read'}</span></button>
        {showNotice && <div className="mt-3"><PrivacyNoticeBody compact clinic={d.org?.name ?? 'The clinic'} phone={d.clinic?.phone} cfg={{ grievance_name: pcfg('grievance_name') as string, grievance_email: pcfg('grievance_email') as string, grievance_phone: pcfg('grievance_phone') as string, retention_years: Number(pcfg('retention_years') ?? 3), notice_version: pcfg('notice_version') as string, notice_extra: pcfg('notice_extra') as string }} /></div>}
      </Card>
      <Modal open={!!ask} onClose={() => setAsk(null)} title={ask ? ASK[ask].title : ''} subtitle={ask ? ASK[ask].body : ''}
        footer={<><Button variant="ghost" onClick={() => setAsk(null)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => void send()}>Send request</Button></>}>
        <div><label className="label mb-1.5 block">{ask === 'correct' ? 'What should we correct?' : ask === 'grievance' ? 'What went wrong?' : 'Anything to add (optional)'}</label>
          <textarea rows={4} value={details} onChange={(e) => setDetails(e.target.value)} className="field w-full" /></div>
      </Modal>
    </Stagger>
  )
}
