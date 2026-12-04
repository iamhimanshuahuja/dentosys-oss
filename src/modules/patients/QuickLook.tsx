/* Patient "Quick look": everything the doctor needs before the patient sits in the chair.
   Top: an AI brief (cached per patient, spends one from the clinic's daily allowance when generated).
   Below: instant, always-free cards straight from the records. */
import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { AlertTriangle, Beaker, CalendarClock, ClipboardList, HeartPulse, NotebookPen, Pill, RefreshCw, Sparkles, Stethoscope, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { parseISO } from 'date-fns'
import { useTenant } from '@/app/tenant'
import { useIndex, useList } from '@/lib/hooks'
import { aiPatientBrief, quotaLabel, useAiQuota } from '@/lib/ai'
import { ago, cn, fmtDate, fmtDateTime, money, sum } from '@/lib/utils'
import { APPT_STATUS, LAB_STATUS, PLAN_STATUS } from '@/config/status'
import { Badge, Button, Card, Skeleton } from '@/components/ui/core'
import type { AiBrief, Patient, PlanItem } from '@/data/types'
import { DeclarationModal } from '@/components/declaration/DeclarationModal'
import { useDeclarationTemplate, useLatestDeclaration } from '@/components/declaration/useDeclaration'
import { isFlagged } from '@/config/declaration'

const PENDING = ['planned', 'scheduled', 'in_progress']
const PAST_VISIT = ['completed', 'checked_in', 'in_progress']

export function QuickLook({ p, go }: { p: Patient; go: (tab: string) => void }) {
  const { members, has, can, cfg } = useTenant()
  const M = useIndex(members)
  const byPatient = { filters: [{ column: 'patient_id', op: 'eq' as const, value: p.id }] }
  const billing = has('billing') && can('billing.view')
  const appts = useList('appointments', { ...byPatient, order: [{ column: 'starts_at', ascending: false }] }).rows
  const notes = useList('clinical_notes', { ...byPatient, order: [{ column: 'created_at', ascending: false }] }).rows
  const rxs = useList('prescriptions', { ...byPatient, order: [{ column: 'created_at', ascending: false }] }).rows
  const plans = useList('treatment_plans', { ...byPatient, order: [{ column: 'created_at', ascending: false }] }).rows
  const planIds = plans.map((x) => x.id)
  const items = useList('plan_items', { filters: [{ column: 'plan_id', op: 'in', value: planIds }], order: [{ column: 'phase', ascending: true }, { column: 'sort', ascending: true }] }, { enabled: planIds.length > 0 }).rows
  const invoices = useList('invoices', byPatient, { enabled: billing }).rows
  const labs = useList('lab_orders', byPatient, { enabled: has('lab_orders') }).rows
  const types = useIndex(useList('appointment_types').rows)
  const P = useIndex(plans)

  const now = new Date()
  const lastVisit = appts.find((a) => PAST_VISIT.includes(a.status) && parseISO(a.starts_at) <= now)
  const visitNote = lastVisit && notes.find((n) => n.appointment_id === lastVisit.id || n.created_at?.slice(0, 10) === lastVisit.starts_at.slice(0, 10))
  const next = [...appts].reverse().find((a) => parseISO(a.starts_at) > now && a.status !== 'cancelled')
  const lastRx = rxs.find((r) => r.status !== 'cancelled')
  const livePlanItems = items.filter((i) => P[i.plan_id] && P[i.plan_id].status !== 'declined')
  const pending = livePlanItems.filter((i) => PENDING.includes(i.status))
  const done = livePlanItems.filter((i) => i.status === 'completed').sort((a, b) => ((b.updated_at ?? '') > (a.updated_at ?? '') ? 1 : -1))
  const lastProcedure = notes.find((n) => n.kind === 'procedure')
  const due = sum(invoices.filter((i) => i.status !== 'void').map((i) => i.balance))
  const openLabs = labs.filter((l) => !['fitted'].includes(l.status))
  const alerts = [...(p.allergies ?? []).map((a) => `Allergic: ${a}`), ...(p.medical_conditions ?? []), ...(p.medications ? [`On: ${p.medications}`] : [])]
  const tooth = (i: Pick<PlanItem, 'tooth'>) => (i.tooth ? ` · ${i.tooth}` : '')

  // newest change in the records, to flag an outdated AI brief
  const latestChange = useMemo(() => {
    const nowIso = new Date().toISOString()
    return [...appts, ...notes, ...rxs, ...plans, ...items, ...invoices].reduce((m, r) => {
      const t = r.updated_at ?? r.created_at ?? ''; return t > m && t <= nowIso ? t : m
    }, p.updated_at ?? '')
  }, [appts, notes, rxs, plans, items, invoices, p.updated_at])

  const showAi = has('ai') && cfg<boolean>('ai', 'patient_brief') !== false && can('clinical.view')

  return (
    <div className="space-y-3">
      {showAi && <AiBriefCard patientId={p.id} latestChange={latestChange} />}
      {has('consents') && <DeclarationCard p={p} />}

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <Tile icon={<AlertTriangle />} title="Medical alerts" tint={alerts.length ? 'clay' : 'plain'}>
          {alerts.length ? <div className="flex flex-wrap gap-1.5">{alerts.map((a) => <Badge key={a} tone={a.startsWith('Allergic') ? 'rose' : 'clay'}>{a}</Badge>)}</div>
            : <Muted>No allergies, conditions or regular medicines recorded.</Muted>}
        </Tile>

        <Tile icon={<Stethoscope />} title="Last visit" onClick={() => go('notes')}>
          {lastVisit ? (
            <>
              <div className="text-sm font-medium">{fmtDate(lastVisit.starts_at, 'd MMM yyyy')} <span className="font-normal text-muted">· {ago(lastVisit.starts_at)}</span></div>
              <div className="text-xs text-muted">{types[lastVisit.type_id ?? '']?.name ?? 'Visit'} with {M[lastVisit.doctor_id]?.full_name ?? '—'}</div>
              {visitNote && <p className="mt-2 line-clamp-3 text-sm text-ink-2">{[visitNote.assessment, visitNote.plan, visitNote.body].filter(Boolean).join(' — ')}</p>}
            </>
          ) : <Muted>No visits yet.</Muted>}
        </Tile>

        <Tile icon={<ClipboardList />} title="Treatment done" onClick={() => go('plans')}>
          {done.length || lastProcedure ? (
            <ul className="space-y-1 text-sm">
              {done.slice(0, 4).map((i) => <li key={i.id} className="flex justify-between gap-3"><span className="truncate">{i.name}{tooth(i)}</span><span className="shrink-0 text-xs text-muted">{fmtDate(i.updated_at, 'd MMM')}</span></li>)}
              {!done.length && lastProcedure && <li className="line-clamp-3">{lastProcedure.body ?? lastProcedure.assessment} <span className="text-xs text-muted">· {fmtDate(lastProcedure.created_at, 'd MMM')}</span></li>}
              {done.length > 4 && <li className="text-xs text-muted">+{done.length - 4} more</li>}
            </ul>
          ) : <Muted>Nothing marked done yet.</Muted>}
        </Tile>

        <Tile icon={<Pill />} title="Last prescription" onClick={() => go('rx')}>
          {lastRx ? (
            <>
              <div className="text-xs text-muted">{fmtDate(lastRx.created_at)}{lastRx.diagnosis ? ` · ${lastRx.diagnosis}` : ''}</div>
              <ul className="mt-1.5 space-y-1 text-sm">
                {lastRx.items.slice(0, 5).map((m, i) => <li key={i}><span className="font-medium">{m.name}</span> <span className="text-muted">{[m.dose, m.frequency, m.duration].filter(Boolean).join(' · ')}</span></li>)}
              </ul>
              {lastRx.follow_up_on && <Badge className="mt-2" tone={lastRx.follow_up_on <= new Date().toISOString().slice(0, 10) ? 'clay' : 'sky'}>Follow-up {fmtDate(lastRx.follow_up_on, 'd MMM')}</Badge>}
            </>
          ) : <Muted>No prescriptions yet.</Muted>}
        </Tile>

        <Tile icon={<NotebookPen />} title="Next in plan" tint={pending.length ? 'accent' : 'plain'} onClick={() => go('plans')}>
          {pending.length ? (
            <ul className="space-y-1 text-sm">
              {pending.slice(0, 5).map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-3">
                  <span className="truncate"><span className="text-muted">P{i.phase}</span> {i.name}{tooth(i)}</span>
                  {billing ? <span className="num shrink-0 text-xs text-muted">{money(i.price * i.qty - i.discount)}</span> : <Badge tone={PLAN_STATUS[P[i.plan_id]?.status]?.tone}>{PLAN_STATUS[P[i.plan_id]?.status]?.label}</Badge>}
                </li>
              ))}
              {pending.length > 5 && <li className="text-xs text-muted">+{pending.length - 5} more</li>}
            </ul>
          ) : <Muted>No pending treatment.</Muted>}
        </Tile>

        <Tile icon={<CalendarClock />} title="Coming up" onClick={() => go('overview')}>
          {next ? <div className="text-sm"><span className="font-medium">{fmtDate(next.starts_at, 'EEE d MMM, h:mm a')}</span><div className="text-xs text-muted">{types[next.type_id ?? '']?.name ?? 'Visit'} · {M[next.doctor_id]?.full_name} · <span>{APPT_STATUS[next.status].label}</span></div></div>
            : <Muted>Nothing booked.</Muted>}
          {openLabs.length > 0 && (
            <div className="mt-2.5 space-y-1">
              {openLabs.slice(0, 2).map((l) => <div key={l.id} className="flex items-center gap-2 text-xs"><Beaker className="size-3.5 text-muted" />{l.work_type} · {l.lab_name}<Badge tone={LAB_STATUS[l.status].tone}>{LAB_STATUS[l.status].label}</Badge></div>)}
            </div>
          )}
          {billing && due > 0 && <div className="mt-2.5 flex items-center gap-2 text-sm text-clay"><Wallet className="size-4" />{money(due)} outstanding</div>}
        </Tile>
      </div>
    </div>
  )
}

function DeclarationCard({ p }: { p: Patient }) {
  const { can } = useTenant()
  const tpl = useDeclarationTemplate()
  const { latest, history } = useLatestDeclaration(p.id)
  const [open, setOpen] = useState(false)
  const qs = tpl?.questions ?? []
  const ans = latest?.answers ?? {}
  const flagged = qs.filter((q) => isFlagged(ans[q.id]))
  const fine = qs.filter((q) => ans[q.id] && !isFlagged(ans[q.id]))
  const missing = qs.filter((q) => !ans[q.id])
  return (
    <Card tint={flagged.length ? 'clay' : 'plain'} className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="label flex items-center gap-1.5"><HeartPulse className="size-3.5" />Health declaration</div>
          <div className="mt-1 text-sm text-ink-2">{latest ? <>Filled {fmtDateTime(latest.signed_at)}{latest.filled_by ? ` · ${latest.filled_by}` : ''}{latest.source === 'booking' ? ' · by the patient online' : latest.source === 'checkin' ? ' · at check-in' : ''}{history.length > 1 && ` · ${history.length} versions`}</> : 'Not filled yet'}</div>
        </div>
        {can('documents.manage') && <Button size="sm" variant={latest ? 'secondary' : 'primary'} onClick={() => setOpen(true)}>{latest ? 'Update' : 'Fill now'}</Button>}
      </div>
      {latest && (
        <div className="mt-3 space-y-2">
          {flagged.map((q) => <div key={q.id} className="flex gap-2 text-sm"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-clay" /><span><span className="text-muted">{q.en}</span> <b className="font-medium">{ans[q.id]}</b></span></div>)}
          {flagged.length === 0 && <div className="text-sm text-mint">Nothing to flag: all answers are No.</div>}
          {fine.length > 0 && <div className="text-xs text-muted">No to: {fine.map((q) => q.en.replace(/^(Are you|Have you ever had|Have you had|Have you ever|Do you have)\s*/i, '').replace(/\?$/, '')).join(' · ')}</div>}
          {missing.length > 0 && <div className="text-xs text-muted">Not answered: {missing.length}</div>}
        </div>
      )}
      {open && <DeclarationModal open patientId={p.id} patientName={`${p.first_name} ${p.last_name ?? ''}`.trim()} onDone={() => setOpen(false)} onSkip={() => setOpen(false)} />}
    </Card>
  )
}

function Muted({ children }: { children: React.ReactNode }) { return <div className="text-sm text-muted">{children}</div> }

function Tile({ icon, title, children, tint = 'plain', onClick }: { icon: React.ReactElement; title: string; children: React.ReactNode; tint?: 'plain' | 'clay' | 'accent'; onClick?: () => void }) {
  return (
    <Card tint={tint} className={cn('p-4', onClick && 'cursor-pointer transition hover:-translate-y-0.5')} onClick={onClick}>
      <div className="label mb-2 flex items-center gap-1.5 [&>svg]:size-3.5">{icon}{title}</div>
      {children}
    </Card>
  )
}

function AiBriefCard({ patientId, latestChange }: { patientId: string; latestChange: string }) {
  const { row, loading } = useBrief(patientId)
  const { quota } = useAiQuota()
  const [busy, setBusy] = useState(false)
  const b = row?.summary as AiBrief | undefined
  const stale = !!row?.created_at && new Date(latestChange).getTime() > new Date(row.created_at).getTime() + 5000
  const out = quota?.left === 0

  const generate = async () => {
    setBusy(true)
    try { await aiPatientBrief(patientId); toast.success('AI brief ready') }
    catch (e) { toast.error((e as Error).message) }
    finally { setBusy(false) }
  }

  const action = (
    <div className="flex flex-wrap items-center gap-2">
      {quota && <span className={cn('text-xs', out ? 'text-clay' : 'text-muted')}>{quotaLabel(quota)}</span>}
      <Button size="sm" variant={b ? 'secondary' : 'primary'} loading={busy} disabled={out} onClick={generate} icon={b ? <RefreshCw className="size-4" /> : <Sparkles className="size-4" />}>{b ? 'Refresh' : 'Generate AI brief'}</Button>
    </div>
  )

  if (loading) return <Skeleton className="h-28" />
  return (
    <Card tint="blue" className="relative overflow-hidden p-5">
      <div className="pointer-events-none absolute -right-10 -top-10 size-40 rounded-full bg-accent/10 blur-2xl" />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="label flex items-center gap-1.5"><Sparkles className="size-3.5 text-accent" />AI brief</div>
          {b ? <h3 className="mt-1 text-lg font-medium leading-snug">{b.headline}</h3>
            : <p className="mt-1 max-w-xl text-sm text-ink-2">One-glance summary of this patient: what was done, what they were given, what's next and what to check today — written from their records.</p>}
          <p className="mt-1.5 text-[11px] text-muted">Administrative aid, not clinical advice. Verify details in the patient's record.</p>
        </div>
        {action}
      </div>
      {busy && !b && <div className="mt-4 space-y-2"><Skeleton className="h-4 w-3/4" /><Skeleton className="h-4 w-1/2" /><Skeleton className="h-4 w-2/3" /></div>}
      {b && (
        <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className={cn('mt-4 grid gap-x-6 gap-y-4 md:grid-cols-2', busy && 'opacity-50')}>
          {b.alerts.length > 0 && <div className="md:col-span-2 flex flex-wrap gap-1.5">{b.alerts.map((a) => <Badge key={a} tone="rose"><AlertTriangle className="size-3" />{a}</Badge>)}</div>}
          {b.today.length > 0 && <Block title="For today" accent items={b.today} />}
          {b.last_visit && <div><div className="label mb-1">Last visit</div><p className="text-sm">{b.last_visit}</p></div>}
          <Block title="Done so far" items={b.done_so_far} empty="Nothing recorded" />
          <Block title="Medicines" items={b.medicines} empty="None prescribed" />
          <Block title="Next in plan" items={b.next_in_plan} empty="No pending plan" />
          {b.money && <div><div className="label mb-1">Billing</div><p className="text-sm">{b.money}</p></div>}
        </motion.div>
      )}
      {row && (
        <div className="mt-4 flex flex-wrap items-center gap-2 text-[11px] text-muted">
          <span>Generated {ago(row.created_at)} by AI from the records — check before acting.</span>
          {stale && <span className="rounded-full bg-[rgb(var(--clay)/0.15)] px-2 py-0.5 text-clay">New records since this brief — refresh to update</span>}
        </div>
      )}
    </Card>
  )
}

function Block({ title, items, empty, accent }: { title: string; items: string[]; empty?: string; accent?: boolean }) {
  if (!items.length && !empty) return null
  return (
    <div className={cn(accent && 'rounded-2xl bg-accent/10 p-3')}>
      <div className={cn('label mb-1', accent && 'text-accent-text')}>{title}</div>
      {items.length ? <ul className="space-y-1 text-sm">{items.map((x, i) => <li key={i} className="flex gap-2"><span className="mt-2 size-1 shrink-0 rounded-full bg-current opacity-50" />{x}</li>)}</ul>
        : <div className="text-sm text-muted">{empty}</div>}
    </div>
  )
}

function useBrief(patientId: string) {
  const { rows, loading } = useList('ai_summaries', { filters: [{ column: 'patient_id', op: 'eq', value: patientId }], limit: 1 })
  return { row: rows[0], loading }
}
