import { useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { AlertTriangle, ArrowLeft, CalendarPlus, Edit3, MessageCircle, Phone, Plus, ReceiptIndianRupee, Send, Star, Beaker, Calendar, FileText, Pill, NotebookPen, CreditCard, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { parseISO } from 'date-fns'
import { db } from '@/data'
import { useTenant } from '@/app/tenant'
import { useIndex, useList, useRow } from '@/lib/hooks'
import { age, cn, fmtDate, fmtDateTime, fullName, money, renderTemplate, sum } from '@/lib/utils'
import { APPT_STATUS, INVOICE_STATUS, LAB_STATUS, PAY_METHODS } from '@/config/status'
import { Avatar, Badge, Button, Card, CardHeader, EmptyState, Skeleton, Stat } from '@/components/ui/core'
import { Drawer, Tabs } from '@/components/ui/overlay'
import { FieldGrid, Select, Textarea, Toggle } from '@/components/ui/form'
import { labOrdersEntity } from '@/config/entities'
import { DentalChart } from '@/modules/clinical/DentalChart'
import { purposeLabel } from '@/components/PrivacyNotice'
import { TreatmentPlans } from '@/modules/clinical/TreatmentPlans'
import { PerioChartTab } from '@/modules/clinical/PerioChart'
import { OrthoTracker } from '@/modules/clinical/OrthoTracker'
import { ClinicalNotes } from '@/modules/clinical/ClinicalNotes'
import { Prescriptions } from '@/modules/clinical/Prescriptions'
import { Documents } from '@/modules/clinical/Documents'
import { AppointmentForm } from '@/modules/appointments/AppointmentForm'
import { PatientForm } from './PatientForm'
import { QuickLook } from './QuickLook'
import { FollowUps } from './FollowUps'
import type { Patient } from '@/data/types'
import { PassbookPanel } from '@/modules/billing/Passbook'
import { SettleModal } from '@/modules/billing/Settle'
import { fmtPhone } from '@/lib/phone'
import { MedicalAlertBanner } from '@/components/MedicalAlerts'

export default function PatientDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const { has, can, cfg } = useTenant()
  const { row: p, loading } = useRow('patients', id)
  const [editing, setEditing] = useState(false)
  const [booking, setBooking] = useState(false)
  const tab = params.get('tab') ?? 'overview'

  const tabs = [
    { value: 'overview', label: 'Overview', show: true },
    { value: 'quick', label: 'Quick look', show: can('clinical.view') },
    { value: 'chart', label: 'Dental chart', show: has('dental_chart') && can('clinical.view') },
    { value: 'perio', label: 'Perio chart', show: has('perio_chart') && can('clinical.view') },
    { value: 'ortho', label: 'Ortho', show: has('ortho') && can('clinical.view') },
    { value: 'plans', label: 'Treatment plans', show: has('treatment_plans') && can('clinical.view') },
    { value: 'notes', label: 'Notes', show: has('clinical_notes') && can('clinical.view') },
    { value: 'rx', label: 'Prescriptions', show: has('prescriptions') && can('clinical.view') },
    { value: 'billing', label: 'Billing', show: has('billing') && can('billing.view') },
    { value: 'passbook', label: 'Passbook', show: has('billing') && can('billing.view') && !!cfg('billing', 'passbook') },
    { value: 'files', label: 'Files & consents', show: has('documents') },
    { value: 'labs', label: 'Lab work', show: has('lab_orders') && can('labs.manage') },
    { value: 'followups', label: 'Follow-ups', show: has('messaging') },
    { value: 'messages', label: 'Messages', show: has('messaging') },
  ].filter((t) => t.show)

  if (loading) return <div className="space-y-3"><Skeleton className="h-36" /><Skeleton className="h-10 w-96" /><Skeleton className="h-80" /></div>
  if (!p) return <EmptyState title="Patient not found" action={<Button onClick={() => nav('/app/patients')}>Back to patients</Button>} />

  const wa = `https://wa.me/${p.phone.replace(/\D/g, '')}`

  return (
    <div>
      <button onClick={() => nav('/app/patients')} className="mb-3 flex items-center gap-1.5 text-sm text-muted hover:text-ink"><ArrowLeft className="size-4" />Patients</button>
      <Card className="mb-4 overflow-hidden p-0">
        <div className="bg-gradient-to-r from-tint-olive/50 to-transparent p-5 sm:p-6">
          <div className="flex flex-wrap items-start gap-4">
            <motion.div initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 18 }}><Avatar name={fullName(p)} size={64} /></motion.div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2"><h1 className="text-2xl font-medium tracking-tight">{fullName(p)}</h1>{p.is_vip && <Star className="size-5 fill-accent text-accent" />}</div>
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm text-ink-2">
                <span className="font-mono text-xs">{p.code}</span>
                <span>{[p.gender && p.gender[0].toUpperCase() + p.gender.slice(1), age(p.dob) != null && `${age(p.dob)} yrs`, p.blood_group].filter(Boolean).join(' · ')}</span>
                <a href={`tel:${p.phone}`} className="flex items-center gap-1 hover:text-ink"><Phone className="size-3.5" />{fmtPhone(p.phone)}</a>
                {p.email && <span>{p.email}</span>}
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {p.allergies?.map((a) => <Badge key={a} tone="rose"><AlertTriangle className="size-3" />Allergic: {a}</Badge>)}
                {p.medical_conditions?.map((c) => <Badge key={c} tone="clay">{c}</Badge>)}
                {p.tags?.map((t) => <Badge key={t} tone="violet">{t}</Badge>)}
                {p.source && <Badge>via {p.source}</Badge>}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <a href={wa} target="_blank" rel="noreferrer"><Button size="sm" icon={<MessageCircle className="size-4" />}>WhatsApp</Button></a>
              {can('patients.edit') && <Button size="sm" icon={<Edit3 className="size-4" />} onClick={() => setEditing(true)}>Edit</Button>}
              {can('billing.manage') && has('billing') && <Button size="sm" icon={<ReceiptIndianRupee className="size-4" />} onClick={() => nav(`/app/billing/new?patient=${p.id}`)}>Bill</Button>}
              {can('appointments.manage') && <Button size="sm" variant="primary" icon={<CalendarPlus className="size-4" />} onClick={() => setBooking(true)}>Book</Button>}
            </div>
          </div>
          <MedicalAlertBanner patient={p} className="mt-4" />
        </div>
      </Card>

      <Tabs id="pt" className="mb-4" value={tab} onChange={(v) => setParams({ tab: v })} items={tabs} />

      <motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}>
        {tab === 'overview' && <Overview p={p} go={(t) => setParams({ tab: t })} />}
        {tab === 'quick' && <QuickLook p={p} go={(t) => setParams({ tab: t })} />}
        {tab === 'chart' && <DentalChart patientId={p.id} />}
        {tab === 'perio' && <PerioChartTab patient={p} />}
        {tab === 'ortho' && <OrthoTracker patient={p} />}
        {tab === 'plans' && <TreatmentPlans patient={p} />}
        {tab === 'notes' && <ClinicalNotes patient={p} />}
        {tab === 'rx' && <Prescriptions patient={p} />}
        {tab === 'billing' && <PatientBilling p={p} />}
        {tab === 'passbook' && <PassbookPanel patient={p} />}
        {tab === 'files' && <Documents patient={p} />}
        {tab === 'labs' && <PatientLabs p={p} />}
        {tab === 'followups' && <FollowUps p={p} />}
        {tab === 'messages' && <PatientMessages p={p} />}
      </motion.div>

      <PatientForm open={editing} patient={p} onClose={() => setEditing(false)} />
      <AppointmentForm open={booking} draft={{ patient: p, clinic_id: p.clinic_id }} onClose={() => setBooking(false)} />
    </div>
  )
}

/* Patient-level message opt-outs. Both off by default; the database enforces them for every message (app.dispatch). */
function MessagePrefs({ p }: { p: Patient }) {
  const { can, has, org, membership, cfg } = useTenant()
  const privacy = has('privacy')
  const log = useList('privacy_consents', { filters: [{ column: 'patient_id', op: 'eq', value: p.id }], order: [{ column: 'at', ascending: false }], limit: 6 }, { enabled: privacy }).rows
  // With the DPDP log on, a change is recorded as consent given or withdrawn, and the database applies it to the patient (app.apply_consent).
  const save = async (patch: Partial<Patient>) => {
    try {
      if (privacy) {
        const [k, v] = Object.entries(patch)[0] as ['dnd_all' | 'dnd_promo', boolean]
        await db.table('privacy_consents').insert({ org_id: org!.id, patient_id: p.id, action: v ? 'withdrawn' : 'given', purposes: [k === 'dnd_all' ? 'reminders' : 'offers'], channel: 'clinic', notice_version: String(cfg('privacy', 'notice_version') ?? '1'), recorded_by_name: membership?.full_name ?? 'Staff' } as never)
      } else await db.table('patients').update(p.id, patch)
      toast.success('Message preferences saved')
    }
    catch (e) { toast.error((e as Error).message) }
  }
  const rows: { key: 'dnd_all' | 'dnd_promo'; title: string; help: string }[] = [
    { key: 'dnd_all', title: 'Do not disturb: all messages', help: 'No WhatsApp or SMS of any kind: reminders, follow-ups, prescriptions, bills, campaigns.' },
    { key: 'dnd_promo', title: 'Do not disturb: promotional only', help: 'No campaigns, offers or review requests. Reminders, follow-ups and bills still go out.' },
  ]
  return (
    <Card className="space-y-4 p-5">
      <div className="label">Messages</div>
      {rows.map((r) => (
        <div key={r.key} className="flex items-start justify-between gap-4">
          <div className="min-w-0"><div className="text-sm font-medium">{r.title}</div><div className="text-xs text-muted">{r.help}</div></div>
          <Toggle label={r.title} checked={!!p[r.key]} disabled={!can('patients.edit')} onChange={(v) => void save({ [r.key]: v })} />
        </div>
      ))}
      {privacy && (
        <div className="border-t hairline pt-3" data-consent-log>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-ink-2"><ShieldCheck className="size-3.5 text-accent-text" />Consent log (DPDP)</div>
          {log.length === 0 ? <div className="text-xs text-muted">No consent recorded yet. Patients registered from now on agree at registration.</div> : (
            <ul className="space-y-1.5">
              {log.map((c) => (
                <li key={c.id} className="flex items-start gap-2 text-xs">
                  <Badge tone={c.action === 'given' ? 'mint' : 'rose'} className="!normal-case shrink-0">{c.action}</Badge>
                  <span className="min-w-0 flex-1 text-ink-2">{c.purposes.map(purposeLabel).join(', ')}<span className="block text-muted">{fmtDateTime(c.at)} · {c.channel === 'portal' ? 'patient portal' : c.channel === 'online' ? 'online form' : 'at the clinic'}{c.recorded_by_name ? ` · ${c.recorded_by_name}` : ''}{c.notice_version ? ` · notice v${c.notice_version}` : ''}</span></span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  )
}

function Overview({ p, go }: { p: Patient; go: (tab: string) => void }) {
  const { members, has, can } = useTenant()
  const M = useIndex(members)
  const appts = useList('appointments', { filters: [{ column: 'patient_id', op: 'eq', value: p.id }], order: [{ column: 'starts_at', ascending: false }] }).rows
  const invoices = useList('invoices', { filters: [{ column: 'patient_id', op: 'eq', value: p.id }] }, { enabled: has('billing') }).rows
  const rx = useList('prescriptions', { filters: [{ column: 'patient_id', op: 'eq', value: p.id }] }).rows
  const notes = useList('clinical_notes', { filters: [{ column: 'patient_id', op: 'eq', value: p.id }] }).rows
  const payments = useList('payments', { filters: [{ column: 'patient_id', op: 'eq', value: p.id }] }, { enabled: has('billing') }).rows
  const types = useIndex(useList('appointment_types').rows)
  const upcoming = appts.filter((a) => parseISO(a.starts_at) > new Date() && !['cancelled'].includes(a.status)).reverse()
  const billed = sum(invoices.filter((i) => i.status !== 'void').map((i) => i.total))
  const paid = sum(payments.filter((x) => x.kind !== 'refund').map((x) => x.amount))
  const advance = sum(payments.filter((x) => x.kind === 'advance').map((x) => x.amount))
  const balance = sum(invoices.map((i) => i.balance))

  const timeline = useMemo(() => [
    ...appts.map((a) => ({ at: a.starts_at, icon: <Calendar className="size-3.5" />, title: `${types[a.type_id ?? '']?.name ?? 'Visit'} with ${M[a.doctor_id]?.full_name ?? ''}`, meta: APPT_STATUS[a.status].label, tone: APPT_STATUS[a.status].tone, tab: 'overview' })),
    ...invoices.map((i) => ({ at: i.created_at ?? i.issued_on, icon: <FileText className="size-3.5" />, title: `Invoice ${i.number} · ${money(i.total)}`, meta: INVOICE_STATUS[i.status].label, tone: INVOICE_STATUS[i.status].tone, tab: 'billing' })),
    ...payments.map((x) => ({ at: x.created_at ?? x.received_on, icon: <CreditCard className="size-3.5" />, title: `${x.kind === 'advance' ? 'Advance' : x.kind === 'refund' ? 'Refund' : 'Payment'} ${money(x.amount)} via ${PAY_METHODS[x.method]}`, meta: 'received', tone: 'mint' as const, tab: 'billing' })),
    ...rx.map((r) => ({ at: r.created_at!, icon: <Pill className="size-3.5" />, title: `Prescription: ${r.diagnosis ?? ''}`, meta: `${r.items.length} meds`, tone: 'violet' as const, tab: 'rx' })),
    ...notes.map((n) => ({ at: n.created_at!, icon: <NotebookPen className="size-3.5" />, title: n.assessment ?? n.body?.slice(0, 80) ?? 'Clinical note', meta: n.kind, tone: 'sky' as const, tab: 'notes' })),
  ].filter((x) => x.at).sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 25), [appts, invoices, payments, rx, notes, types, M])

  return (
    <div className="grid gap-3 xl:grid-cols-[1fr_1.4fr]">
      <div className="space-y-3">
        {has('billing') && can('billing.view') && (
          <Card tint={balance > 0 ? 'clay' : 'plain'} className="grid grid-cols-2 gap-4 p-5">
            <Stat label="Total billed" value={money(billed)} /><Stat label="Paid" value={money(paid)} />
            <Stat label="Outstanding" value={<span className={cn(balance > 0 && 'text-clay')}>{money(balance)}</span>} /><Stat label="Advance on file" value={money(advance)} />
          </Card>
        )}
        <Card className="pb-4">
          <CardHeader title="Upcoming" subtitle={`${upcoming.length} scheduled`} />
          <div className="space-y-2 px-5 pt-3">
            {upcoming.length === 0 && <div className="text-sm text-muted">Nothing booked.</div>}
            {upcoming.map((a) => (
              <div key={a.id} className="flex items-center gap-3 rounded-xl border hairline p-3">
                <div className="grid w-12 shrink-0 place-items-center rounded-xl bg-accent/15 py-1 text-accent-text"><div className="text-[11px] uppercase">{fmtDate(a.starts_at, 'MMM')}</div><div className="text-lg font-semibold leading-none num">{fmtDate(a.starts_at, 'd')}</div></div>
                <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{types[a.type_id ?? '']?.name ?? 'Visit'}</div><div className="text-xs text-muted">{fmtDate(a.starts_at, 'EEE, h:mm a')} · {M[a.doctor_id]?.full_name}</div></div>
                <Badge tone={APPT_STATUS[a.status].tone}>{APPT_STATUS[a.status].label}</Badge>
              </div>
            ))}
          </div>
        </Card>
        <MessagePrefs p={p} />
        <Card className="space-y-3 p-5 text-sm">
          <div className="label">Details</div>
          {[['Date of birth', fmtDate(p.dob)], ['City', p.city], ['Address', p.address], ['Medications', p.medications], ['Emergency contact', p.emergency_contact?.name ? `${p.emergency_contact.name} · ${p.emergency_contact.phone ?? ''}` : null], ['Registered', fmtDate(p.created_at)], ['Notes', p.notes]].filter(([, v]) => v && v !== '—').map(([k, v]) => (
            <div key={k} className="flex justify-between gap-6"><span className="text-muted">{k}</span><span className="text-right">{v}</span></div>
          ))}
        </Card>
      </div>
      <Card className="pb-4">
        <CardHeader title="Timeline" subtitle="Every visit, bill, payment, prescription and note" />
        <div className="relative mt-3 px-5">
          <div className="absolute bottom-2 left-[35px] top-2 w-px bg-line" />
          {timeline.map((t, i) => (
            <motion.button key={i} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: Math.min(i, 12) * 0.025 }} onClick={() => go(t.tab)}
              className="relative flex w-full items-start gap-3 rounded-xl px-1 py-2 text-left hover:bg-[rgb(var(--line)/0.03)]">
              <span className="relative z-10 grid size-7 shrink-0 place-items-center rounded-full border hairline bg-surface text-muted">{t.icon}</span>
              <div className="min-w-0 flex-1"><div className="truncate text-sm">{t.title}</div><div className="text-[11px] text-muted">{fmtDateTime(t.at)}</div></div>
              <Badge tone={t.tone}>{t.meta}</Badge>
            </motion.button>
          ))}
          {timeline.length === 0 && <div className="py-6 text-sm text-muted">No history yet.</div>}
        </div>
      </Card>
    </div>
  )
}

function PatientBilling({ p }: { p: Patient }) {
  const nav = useNavigate()
  const { can } = useTenant()
  const invoices = useList('invoices', { filters: [{ column: 'patient_id', op: 'eq', value: p.id }], order: [{ column: 'issued_on', ascending: false }] }).rows
  const payments = useList('payments', { filters: [{ column: 'patient_id', op: 'eq', value: p.id }], order: [{ column: 'received_on', ascending: false }] }).rows
  const [settle, setSettle] = useState(false)
  const owed = invoices.filter((i) => i.status === 'issued' || i.status === 'partial').reduce((s, i) => s + Number(i.balance), 0)
  return (
    <div className="grid gap-3 lg:grid-cols-[1.4fr_1fr]">
      <Card className="pb-3">
        <CardHeader title="Invoices" action={<div className="flex gap-2">{can('billing.manage') && owed > 0.004 && <Button size="sm" onClick={() => setSettle(true)}>Clear dues</Button>}{can('billing.manage') && <Button size="sm" variant="primary" onClick={() => nav(`/app/billing/new?patient=${p.id}`)}>New invoice</Button>}</div>} />
        <div className="mt-2 divide-y divide-[rgb(var(--line)/0.07)] px-2">
          {invoices.map((i) => (
            <button key={i.id} onClick={() => nav(`/app/billing/${i.id}`)} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left hover:bg-[rgb(var(--line)/0.04)]">
              <div className="min-w-0 flex-1"><div className="text-sm font-medium">{i.number}</div><div className="text-xs text-muted">{fmtDate(i.issued_on)}</div></div>
              <Badge tone={INVOICE_STATUS[i.status].tone}>{INVOICE_STATUS[i.status].label}</Badge>
              <div className="w-24 text-right"><div className="text-sm num">{money(i.total)}</div>{i.balance > 0 && <div className="text-[11px] text-clay num">due {money(i.balance)}</div>}</div>
            </button>
          ))}
          {invoices.length === 0 && <div className="p-6 text-center text-sm text-muted">No invoices</div>}
        </div>
      </Card>
      <Card className="pb-3">
        <CardHeader title="Payments" />
        <div className="mt-2 space-y-1 px-5">
          {payments.map((x) => <div key={x.id} className="flex items-center justify-between border-b hairline py-2.5 text-sm last:border-0"><div><div>{PAY_METHODS[x.method]} {x.kind !== 'payment' && <Badge tone={x.kind === 'refund' ? 'rose' : 'sky'}>{x.kind}</Badge>}</div><div className="text-xs text-muted">{fmtDate(x.received_on)}{x.reference && ` · ${x.reference}`}</div></div><div className={cn('num', x.kind === 'refund' ? 'text-rose' : 'text-mint')}>{x.kind === 'refund' ? '−' : '+'}{money(x.amount)}</div></div>)}
          {payments.length === 0 && <div className="py-6 text-center text-sm text-muted">No payments</div>}
        </div>
      </Card>
      {settle && <SettleModal patient={p} onClose={() => setSettle(false)} />}
    </div>
  )
}

function PatientLabs({ p }: { p: Patient }) {
  const rows = useList('lab_orders', { filters: [{ column: 'patient_id', op: 'eq', value: p.id }], order: [{ column: 'sent_on', ascending: false }] }).rows
  const nav = useNavigate()
  const { org, can, has } = useTenant()
  const [open, setOpen] = useState(false)
  const [values, setValues] = useState<Record<string, unknown>>({})
  const [saving, setSaving] = useState(false)
  // Same fields as Lab work → New lab order, without the patient picker (it is this patient).
  const fields = useMemo(() => labOrdersEntity.fields.filter((f) => f.key !== 'patient_id'), [])
  const openNew = () => {
    const base = Object.fromEntries(fields.map((f) => [f.key, f.default ?? (f.type === 'tags' || f.type === 'multiselect' || f.type === 'teeth' ? [] : f.type === 'toggle' ? false : null)]))
    setValues({ ...base, ...(labOrdersEntity.defaults?.({ clinicId: p.clinic_id, orgId: org?.id ?? '', userId: undefined }) ?? {}), clinic_id: p.clinic_id })
    setOpen(true)
  }
  const save = async () => {
    const missing = fields.filter((f) => f.required && (values[f.key] == null || values[f.key] === '') && (!f.showIf || f.showIf(values)))
    if (missing.length) return toast.error(`Please fill ${missing.map((m) => m.label).join(', ')}`)
    setSaving(true)
    try {
      let payload: Record<string, unknown> = Object.fromEntries(fields.map((f) => [f.key, values[f.key]]))
      if (labOrdersEntity.beforeSave) payload = labOrdersEntity.beforeSave({ ...values, ...payload, patient_id: p.id })
      await db.table('lab_orders').insert({ org_id: org!.id, ...payload, patient_id: p.id } as never)
      toast.success('Lab order added'); setOpen(false)
    } catch (e) { toast.error((e as Error).message) } finally { setSaving(false) }
  }
  return (
    <Card className="pb-3">
      <CardHeader title="Lab work" action={<div className="flex gap-2">
        {can('labs.manage') && has('lab_orders') && <Button size="sm" variant="primary" icon={<Plus className="size-4" />} onClick={openNew}>Add lab work</Button>}
        <Button size="sm" onClick={() => nav('/app/labs')}>All lab orders</Button>
      </div>} />
      <div className="mt-2 space-y-2 px-5">
        {rows.map((l) => <div key={l.id} className="flex items-center gap-3 rounded-xl border hairline p-3">{l.shade_photo ? <a href={l.shade_photo} target="_blank" rel="noreferrer"><img src={l.shade_photo} alt="Shade" className="size-10 rounded-lg object-cover" /></a> : <Beaker className="size-4 text-muted" />}<div className="min-w-0 flex-1 text-sm"><div>{l.work_type} {l.teeth?.length ? `· #${l.teeth.join(', ')}` : ''} {l.shade && `· ${l.shade}`}</div><div className="text-xs text-muted">{l.lab_name} · sent {fmtDate(l.sent_on)}{l.due_on && ` · due ${fmtDate(l.due_on)}`}{l.trial_1_on && ` · trial ${fmtDate(l.trial_1_on, 'd MMM')}`}{l.trial_2_on && `, ${fmtDate(l.trial_2_on, 'd MMM')}`}</div>{l.status === 'remake' && l.remake_reason && <div className="text-xs text-rose">Remake: {l.remake_reason}</div>}</div><Badge tone={LAB_STATUS[l.status].tone}>{LAB_STATUS[l.status].label}</Badge></div>)}
        {rows.length === 0 && <div className="py-6 text-center text-sm text-muted">No lab work</div>}
      </div>
      <Drawer open={open} onClose={() => setOpen(false)} title="New lab order" subtitle={`${fullName(p)} · ${p.code}`}
        footer={<><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" loading={saving} onClick={() => void save()}>Save</Button></>}>
        <FieldGrid fields={fields} values={values} onChange={(k, v) => setValues((s) => ({ ...s, [k]: v }))} />
      </Drawer>
    </Card>
  )
}

function PatientMessages({ p }: { p: Patient }) {
  const { org, clinics, can } = useTenant()
  const logs = useList('message_logs', { filters: [{ column: 'patient_id', op: 'eq', value: p.id }], order: [{ column: 'sent_at', ascending: false }] }).rows
  const templates = useList('message_templates', { filters: [{ column: 'is_active', op: 'eq', value: true }] }).rows
  const [channel, setChannel] = useState<'whatsapp' | 'sms' | 'email'>('whatsapp')
  const [body, setBody] = useState('')
  const clinic = clinics.find((c) => c.id === p.clinic_id)
  const vars = { patient_name: p.first_name, clinic_name: org?.name, clinic_phone: clinic?.phone, booking_link: `${location.origin}/book/${org?.slug}`, review_link: 'https://g.page/r/review' }
  const send = async () => {
    if (!body.trim()) return
    await db.fn.call('send_message', { patient_id: p.id, channel, to: channel === 'email' ? p.email : p.phone, body }); setBody(''); toast.success('Message sent')
  }
  return (
    <div className="grid gap-3 lg:grid-cols-[1fr_1.2fr]">
      {can('comms.send') && (
        <Card className="space-y-3 p-5">
          <div className="font-medium">Send a message</div>
          <div className="grid grid-cols-2 gap-2">
            <Select value={channel} onChange={(e) => setChannel(e.target.value as typeof channel)} options={[{ value: 'whatsapp', label: 'WhatsApp' }, { value: 'sms', label: 'SMS' }, { value: 'email', label: 'Email' }]} />
            <Select value="" onChange={(e) => { const t = templates.find((x) => x.id === e.target.value); if (t) { setBody(renderTemplate(t.body, vars as never)); setChannel(t.channel) } }} options={templates.map((t) => ({ value: t.id, label: t.name }))} placeholder="Use template…" />
          </div>
          <Textarea rows={5} value={body} onChange={(e) => setBody(e.target.value)} placeholder={`Message to ${p.first_name}…`} />
          <div className="flex justify-end"><Button variant="primary" icon={<Send className="size-4" />} onClick={() => void send()}>Send</Button></div>
        </Card>
      )}
      <Card className="pb-3">
        <CardHeader title="History" subtitle={`${logs.length} messages`} />
        <div className="mt-2 space-y-2 px-5">
          {logs.map((m) => (
            <motion.div key={m.id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="ml-auto max-w-[90%] rounded-2xl rounded-br-md bg-accent/12 px-3.5 py-2.5 text-sm">
              <div className="whitespace-pre-line">{m.body}</div>
              <div className="mt-1 flex justify-end gap-2 text-[11px] text-muted"><span className="capitalize">{m.channel}</span><span>{fmtDateTime(m.sent_at)}</span><span className={m.status === 'failed' ? 'text-rose' : m.status === 'read' ? 'text-sky' : ''}>{m.status === 'read' ? '✓✓ read' : m.status === 'delivered' ? '✓✓' : m.status === 'failed' ? 'failed' : '✓'}</span></div>
            </motion.div>
          ))}
          {logs.length === 0 && <div className="py-6 text-center text-sm text-muted">No messages yet</div>}
        </div>
      </Card>
    </div>
  )
}
