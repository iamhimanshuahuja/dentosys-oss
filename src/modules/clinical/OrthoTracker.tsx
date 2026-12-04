/* Ortho tracker: braces or aligner case with stage, monthly adjustment visits and per-visit billing (migration 0029). */
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { addDays, differenceInCalendarDays, differenceInCalendarMonths, format } from 'date-fns'
import { CalendarClock, Plus, ReceiptIndianRupee, Smile } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import type { OrthoCase, Patient } from '@/data/types'
import { useTenant } from '@/app/tenant'
import { useIndex, useList } from '@/lib/hooks'
import { cn, fmtDate, isoDate, money, sum } from '@/lib/utils'
import { Badge, Button, Card, EmptyState, Progress } from '@/components/ui/core'
import { Input, Label, Select, Textarea } from '@/components/ui/form'

const APPLIANCE: Record<OrthoCase['appliance'], string> = { metal: 'Metal braces', ceramic: 'Ceramic braces', self_ligating: 'Self-ligating braces', lingual: 'Lingual braces', aligners: 'Clear aligners', removable: 'Removable appliance', other: 'Other' }
const WORK = ['Wire change', 'Activation', 'Elastic change', 'Bracket rebond', 'Aligner set issued', 'Attachments placed', 'IPR', 'Debond', 'Retainer issued', 'Retainer check']
const STATUS: Record<OrthoCase['status'], { label: string; tone: 'accent' | 'sky' | 'mint' | 'neutral' }> = { active: { label: 'Active', tone: 'accent' }, retention: { label: 'Retention', tone: 'sky' }, completed: { label: 'Completed', tone: 'mint' }, stopped: { label: 'Stopped', tone: 'neutral' } }

export function OrthoTracker({ patient }: { patient: Patient }) {
  const nav = useNavigate()
  const { org, membership, members, can, clinicId } = useTenant()
  const M = useIndex(members)
  const cases = useList('ortho_cases', { filters: [{ column: 'patient_id', op: 'eq', value: patient.id }], order: [{ column: 'started_on', ascending: false }] }).rows
  const visits = useList('ortho_visits', { filters: [{ column: 'patient_id', op: 'eq', value: patient.id }], order: [{ column: 'visit_on', ascending: false }] }).rows
  const edit = can('clinical.edit')
  const [start, setStart] = useState<null | { appliance: OrthoCase['appliance']; started_on: string; est_months: string; total_stages: string; visit_fee: string; package_fee: string; notes: string }>(null)
  const [logFor, setLogFor] = useState<OrthoCase | null>(null)
  const [v, setV] = useState({ visit_on: isoDate(), stage: '', work: 'Wire change', notes: '', fee: '', next_on: '' })

  const createCase = async () => {
    if (!start) return
    await db.table('ortho_cases').insert({ org_id: org!.id, clinic_id: clinicId !== 'all' ? clinicId : patient.clinic_id, patient_id: patient.id, doctor_id: membership?.is_clinician ? membership.id : null, appliance: start.appliance,
      started_on: start.started_on, est_months: start.est_months ? Number(start.est_months) : null, total_stages: start.total_stages ? Number(start.total_stages) : null, current_stage: 0,
      visit_fee: Number(start.visit_fee || 0), package_fee: start.package_fee ? Number(start.package_fee) : null, status: 'active', notes: start.notes || null })
    toast.success('Ortho case started'); setStart(null)
  }
  const openLog = (c: OrthoCase) => {
    setLogFor(c)
    setV({ visit_on: isoDate(), stage: String((c.current_stage ?? 0) + (c.appliance === 'aligners' ? 1 : 0) || ''), work: c.appliance === 'aligners' ? 'Aligner set issued' : 'Wire change', notes: '', fee: String(c.visit_fee ?? 0), next_on: format(addDays(new Date(), c.appliance === 'aligners' ? 42 : 30), 'yyyy-MM-dd') })
  }
  const logVisit = async () => {
    if (!logFor) return
    const stage = v.stage ? Number(v.stage) : null
    await db.table('ortho_visits').insert({ org_id: org!.id, case_id: logFor.id, patient_id: patient.id, doctor_id: membership?.is_clinician ? membership.id : null, visit_on: v.visit_on, stage, work: v.work, notes: v.notes || null, fee: Number(v.fee || 0), next_on: v.next_on || null })
    if (stage && stage > (logFor.current_stage ?? 0)) await db.table('ortho_cases').update(logFor.id, { current_stage: stage })
    if (v.work === 'Debond') await db.table('ortho_cases').update(logFor.id, { status: 'retention' })
    toast.success('Visit saved'); setLogFor(null)
  }
  const bill = (visitId: string, fee: number, label: string) => nav(`/app/billing/new?patient=${patient.id}&item=${encodeURIComponent(label)}&amount=${fee}&ortho_visit=${visitId}`)

  if (!cases.length && !start) return <Card><EmptyState icon={<Smile />} title="No ortho case" body="Track braces or aligners: stage, monthly adjustment visits and a bill for each visit." action={edit ? <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setStart({ appliance: 'metal', started_on: isoDate(), est_months: '18', total_stages: '', visit_fee: '1500', package_fee: '', notes: '' })}>Start ortho case</Button> : undefined} /></Card>

  return (
    <div className="space-y-3">
      {start && (
        <Card className="space-y-3 p-5" data-ortho-start>
          <div className="font-medium">Start ortho case</div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div><Label>Appliance</Label><Select value={start.appliance} onChange={(e) => setStart({ ...start, appliance: e.target.value as OrthoCase['appliance'], total_stages: e.target.value === 'aligners' ? start.total_stages || '24' : start.total_stages })} options={Object.entries(APPLIANCE).map(([value, label]) => ({ value, label }))} /></div>
            <div><Label>Started on</Label><Input type="date" value={start.started_on} onChange={(e) => setStart({ ...start, started_on: e.target.value })} /></div>
            <div><Label>Expected months</Label><Input type="number" min={1} value={start.est_months} onChange={(e) => setStart({ ...start, est_months: e.target.value })} /></div>
            {start.appliance === 'aligners' && <div><Label>Total aligner sets</Label><Input type="number" min={1} value={start.total_stages} onChange={(e) => setStart({ ...start, total_stages: e.target.value })} /></div>}
            <div><Label>Fee per visit (₹)</Label><Input type="number" min={0} value={start.visit_fee} onChange={(e) => setStart({ ...start, visit_fee: e.target.value })} /></div>
            <div><Label help="Optional. Shown as the agreed total.">Package fee (₹)</Label><Input type="number" min={0} value={start.package_fee} onChange={(e) => setStart({ ...start, package_fee: e.target.value })} /></div>
          </div>
          <Textarea rows={2} value={start.notes} onChange={(e) => setStart({ ...start, notes: e.target.value })} placeholder="Diagnosis, e.g. Class II div 1, 6 mm overjet, extraction of 14 and 24" />
          <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setStart(null)}>Cancel</Button><Button variant="primary" onClick={() => void createCase()}>Start case</Button></div>
        </Card>
      )}
      {cases.map((c) => {
        const list = visits.filter((x) => x.case_id === c.id)
        const months = differenceInCalendarMonths(new Date(), new Date(c.started_on))
        const pct = c.appliance === 'aligners' && c.total_stages ? (c.current_stage / c.total_stages) * 100 : c.est_months ? (months / c.est_months) * 100 : 0
        const next = list[0]?.next_on ?? (list[0] ? format(addDays(new Date(list[0].visit_on), 30), 'yyyy-MM-dd') : null)
        const overdue = c.status === 'active' && next && differenceInCalendarDays(new Date(), new Date(next)) > 0
        const billed = sum(list.filter((x) => x.invoice_id).map((x) => x.fee)); const unbilled = list.filter((x) => !x.invoice_id && x.fee > 0)
        return (
          <Card key={c.id} className="p-5" data-ortho-case>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2"><span className="text-lg font-medium">{APPLIANCE[c.appliance]}</span><Badge tone={STATUS[c.status].tone}>{STATUS[c.status].label}</Badge></div>
                <div className="mt-0.5 text-xs text-muted">Started {fmtDate(c.started_on)} · month {months + 1}{c.est_months ? ` of ~${c.est_months}` : ''}{c.doctor_id && M[c.doctor_id] ? ` · ${M[c.doctor_id].full_name}` : ''}</div>
              </div>
              <div className="flex flex-wrap gap-2">
                {edit && c.status !== 'completed' && <Button size="sm" variant="primary" icon={<Plus className="size-4" />} onClick={() => openLog(c)}>Log visit</Button>}
                {edit && <Select className="!h-9 !w-auto !py-0 text-xs" value={c.status} onChange={(e) => void db.table('ortho_cases').update(c.id, { status: e.target.value as OrthoCase['status'] })} options={Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label }))} />}
              </div>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-4">
              <div className="sm:col-span-2"><div className="mb-1 flex justify-between text-xs text-muted"><span>{c.appliance === 'aligners' ? `Aligner ${c.current_stage} of ${c.total_stages ?? '?'}` : `Stage ${c.current_stage || '—'}`}</span><span>{Math.min(100, Math.round(pct))}%</span></div><Progress value={Math.min(100, pct)} /></div>
              <div className={cn('rounded-xl px-3 py-2', overdue ? 'bg-rose/12' : 'bg-[rgb(var(--line)/0.04)]')}><div className="flex items-center gap-1 text-[11px] text-muted"><CalendarClock className="size-3" />Next adjustment</div><div className={cn('text-sm font-medium', overdue && 'text-rose')}>{next ? fmtDate(next) : 'Not set'}{overdue ? ' · overdue' : ''}</div></div>
              <div className="rounded-xl bg-[rgb(var(--line)/0.04)] px-3 py-2"><div className="text-[11px] text-muted">Billed for visits</div><div className="text-sm font-medium num">{money(billed)}{c.package_fee ? <span className="text-xs font-normal text-muted"> of {money(c.package_fee)}</span> : null}</div></div>
            </div>
            {logFor?.id === c.id && (
              <div className="mt-4 grid gap-3 rounded-2xl bg-[rgb(var(--line)/0.04)] p-3 sm:grid-cols-3" data-ortho-log>
                <div><Label>Date</Label><Input type="date" value={v.visit_on} onChange={(e) => setV({ ...v, visit_on: e.target.value })} /></div>
                <div><Label>Work done</Label><Select value={v.work} onChange={(e) => setV({ ...v, work: e.target.value })} options={WORK.map((w) => ({ value: w, label: w }))} /></div>
                <div><Label>{c.appliance === 'aligners' ? 'Aligner set no.' : 'Stage / wire'}</Label><Input inputMode="numeric" value={v.stage} onChange={(e) => setV({ ...v, stage: e.target.value.replace(/\D/g, '') })} placeholder={c.appliance === 'aligners' ? '7' : '3'} /></div>
                <div><Label>Visit fee (₹)</Label><Input type="number" min={0} value={v.fee} onChange={(e) => setV({ ...v, fee: e.target.value })} /></div>
                <div><Label>Next visit</Label><Input type="date" value={v.next_on} onChange={(e) => setV({ ...v, next_on: e.target.value })} /></div>
                <div><Label>Notes</Label><Input value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} placeholder="0.018 NiTi upper, power chain" /></div>
                <div className="flex justify-end gap-2 sm:col-span-3"><Button variant="ghost" onClick={() => setLogFor(null)}>Cancel</Button><Button variant="primary" onClick={() => void logVisit()}>Save visit</Button></div>
              </div>
            )}
            <div className="mt-4 divide-y divide-[rgb(var(--line)/0.07)] rounded-2xl border hairline">
              {list.length === 0 && <div className="px-3.5 py-3 text-sm text-muted">No visits yet.</div>}
              {list.map((x) => (
                <div key={x.id} className="flex items-center gap-3 px-3.5 py-2.5 text-sm">
                  <span className="hidden w-24 shrink-0 text-muted num sm:block">{fmtDate(x.visit_on, 'd MMM yy')}</span>
                  <span className="min-w-0 flex-1"><span className="block text-xs text-muted num sm:hidden">{fmtDate(x.visit_on, 'd MMM yy')}</span>{x.work}{x.stage ? <span className="text-muted"> · {c.appliance === 'aligners' ? 'set' : 'stage'} {x.stage}</span> : null}{x.notes && <span className="text-muted"> · {x.notes}</span>}</span>
                  <span className="num">{money(x.fee)}</span>
                  {x.invoice_id ? <button type="button" onClick={() => nav(`/app/billing/${x.invoice_id}`)}><Badge tone="mint" className="!normal-case">Billed</Badge></button>
                    : x.fee > 0 && can('billing.manage') ? <Button size="sm" variant="ghost" icon={<ReceiptIndianRupee className="size-3.5" />} onClick={() => bill(x.id, x.fee, `Ortho adjustment visit · ${fmtDate(x.visit_on, 'd MMM yyyy')}${x.stage ? ` (${c.appliance === 'aligners' ? 'aligner set' : 'stage'} ${x.stage})` : ''}`)}>Bill</Button>
                    : x.fee > 0 ? <Badge tone="cream" className="!normal-case">To bill</Badge> : null}
                </div>
              ))}
            </div>
            {unbilled.length > 0 && <div className="mt-2 text-right text-xs text-muted">{unbilled.length} visit{unbilled.length > 1 ? 's' : ''} not billed yet · {money(sum(unbilled.map((x) => x.fee)))}</div>}
          </Card>
        )
      })}
      {edit && !start && cases.every((c) => c.status !== 'active') && <div className="flex justify-end"><Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => setStart({ appliance: 'metal', started_on: isoDate(), est_months: '18', total_stages: '', visit_fee: '1500', package_fee: '', notes: '' })}>Start another case</Button></div>}
    </div>
  )
}
