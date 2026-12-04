/* Visiting consultants (endodontist, oral surgeon, orthodontist on call). Each case records the fee charged to the patient;
   the payout follows the consultant's terms (fixed fee per case or % of the fee) and is set by the database (migration 0029).
   Paying out creates a "Consultant fees" expense. Consultants see only their own cases. */
import { useMemo, useState } from 'react'
import { BadgeIndianRupee, CheckCircle2, Plus, Stethoscope } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import type { ConsultantCase, Patient } from '@/data/types'
import { useTenant } from '@/app/tenant'
import { useIndex, useList } from '@/lib/hooks'
import { cn, fmtDate, fullName, isoDate, money, sum } from '@/lib/utils'
import { Avatar, Badge, Button, Card, EmptyState, PageHeader } from '@/components/ui/core'
import { Drawer, Tabs, useConfirm } from '@/components/ui/overlay'
import { Input, Label, Select, Textarea, TeethPicker } from '@/components/ui/form'
import { PatientPicker } from '@/components/PatientPicker'

const STATUS: Record<ConsultantCase['status'], { label: string; tone: 'sky' | 'cream' | 'mint' | 'neutral' }> = {
  open: { label: 'Booked', tone: 'sky' }, done: { label: 'Done · payout due', tone: 'cream' }, paid: { label: 'Paid', tone: 'mint' }, cancelled: { label: 'Cancelled', tone: 'neutral' },
}

export default function Consultants() {
  const { org, members, membership, can, clinicId, clinics } = useTenant()
  const confirm = useConfirm()
  const cases = useList('consultant_cases', { order: [{ column: 'case_on', ascending: false }] }).rows
  const pays = useList('member_pay').rows
  const patients = useList('patients', { filters: [{ column: 'id', op: 'in', value: [...new Set(cases.map((c) => c.patient_id))] }] }, { enabled: cases.length > 0 }).rows
  const treatments = useList('treatments', { filters: [{ column: 'is_active', op: 'eq', value: true }], order: [{ column: 'name' }] }).rows
  const P = useIndex(patients)
  const M = useIndex(members)
  const PAY = Object.fromEntries(pays.map((p) => [p.member_id, p]))
  const payer = can('expenses.manage')
  const consultants = members.filter((m) => m.is_active && m.is_clinician).sort((a, b) => Number(!!b.is_visiting) - Number(!!a.is_visiting))
  const [tab, setTab] = useState<'due' | 'paid' | 'all'>('due')
  const [open, setOpen] = useState(false)
  const blank = { patient: null as Patient | null, consultant_id: consultants.find((m) => m.is_visiting)?.id ?? '', procedure: '', teeth: [] as number[], fee_charged: '', case_on: isoDate(), notes: '' }
  const [f, setF] = useState(blank)

  const shown = cases.filter((c) => tab === 'all' || (tab === 'paid' ? c.status === 'paid' : c.status === 'open' || c.status === 'done'))
  const due = cases.filter((c) => c.status === 'done')
  const byConsultant = useMemo(() => {
    const out: Record<string, { cases: number; due: number; paid: number }> = {}
    for (const c of cases) {
      const o = (out[c.consultant_id] ||= { cases: 0, due: 0, paid: 0 })
      if (c.status !== 'cancelled') o.cases++
      if (c.status === 'done') o.due += Number(c.payout)
      if (c.status === 'paid') o.paid += Number(c.payout)
    }
    return out
  }, [cases])
  const preview = (() => {
    const p = PAY[f.consultant_id]; if (!p) return null
    return p.payout_mode === 'per_case' ? Number(p.per_case_fee ?? 0) : Math.round(Number(f.fee_charged || 0) * Number(p.commission_pct ?? 0)) / 100
  })()

  const save = async () => {
    if (!f.patient || !f.consultant_id || !f.procedure.trim()) return toast.error('Choose the patient, the consultant and the procedure')
    await db.table('consultant_cases').insert({ org_id: org!.id, clinic_id: clinicId !== 'all' ? clinicId : f.patient.clinic_id, patient_id: f.patient.id, consultant_id: f.consultant_id, procedure: f.procedure.trim(), teeth: f.teeth,
      fee_charged: Number(f.fee_charged || 0), case_on: f.case_on, notes: f.notes || null, status: 'open', payout_mode: 'percent', payout_rate: 0, payout: 0 })
    toast.success('Case added'); setOpen(false); setF(blank)
  }
  const markDone = (c: ConsultantCase) => db.table('consultant_cases').update(c.id, { status: 'done' })
  const payOut = async (list: ConsultantCase[]) => {
    const m = M[list[0].consultant_id]; const amount = sum(list.map((c) => Number(c.payout)))
    if (!(await confirm({ title: `Pay ${money(amount)} to ${m?.full_name ?? 'consultant'}?`, body: `${list.length} case${list.length > 1 ? 's' : ''}. This records a "Consultant fees" expense.`, confirm: 'Record payout' }))) return
    const clinic = list[0].clinic_id ?? (clinicId !== 'all' ? clinicId : clinics[0]?.id)
    const exp = await db.table('expenses').insert({ org_id: org!.id, clinic_id: clinic!, category: 'Consultant fees', vendor: m?.full_name, member_id: list[0].consultant_id, amount, method: 'bank', spent_on: isoDate(), status: 'paid',
      description: `Consultant payout: ${list.map((c) => `${c.procedure} (${fmtDate(c.case_on, 'd MMM')})`).join(', ')}`.slice(0, 480) })
    for (const c of list) await db.table('consultant_cases').update(c.id, { status: 'paid', paid_on: isoDate(), expense_id: exp.id })
    toast.success(`Payout of ${money(amount)} recorded`)
  }

  return (
    <div>
      <PageHeader title="Visiting consultants" subtitle={`${cases.filter((c) => c.status !== 'cancelled').length} cases · ${money(sum(due.map((c) => Number(c.payout))))} payout due`}
        actions={(can('clinical.edit') || can('appointments.manage')) && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => { setF(blank); setOpen(true) }}>New case</Button>} />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-consultant-summary>
        {consultants.filter((m) => m.is_visiting || byConsultant[m.id]).map((m) => {
          const s = byConsultant[m.id] ?? { cases: 0, due: 0, paid: 0 }; const p = PAY[m.id]
          const mine = due.filter((c) => c.consultant_id === m.id)
          return (
            <Card key={m.id} className="p-4">
              <div className="flex items-center gap-3">
                <Avatar name={m.full_name} color={m.color} size={36} />
                <div className="min-w-0 flex-1"><div className="truncate font-medium">{m.full_name}</div><div className="truncate text-xs text-muted">{m.title || m.specialization || 'Consultant'}{p ? ` · ${p.payout_mode === 'per_case' ? `${money(Number(p.per_case_fee ?? 0))} per case` : `${p.commission_pct}% of fee`}` : ''}</div></div>
              </div>
              <div className="mt-3 flex items-end justify-between gap-2 text-sm">
                <div><div className="text-xs text-muted">{s.cases} case{s.cases === 1 ? '' : 's'} · paid {money(s.paid)}</div><div className="text-lg font-medium num">{money(s.due)} <span className="text-xs font-normal text-muted">due</span></div></div>
                {payer && mine.length > 0 && <Button size="sm" variant="primary" icon={<BadgeIndianRupee className="size-4" />} onClick={() => void payOut(mine)}>Pay out</Button>}
              </div>
            </Card>
          )
        })}
      </div>

      <Tabs id="cons-tab" size="sm" className="mb-3" value={tab} onChange={setTab} items={[{ value: 'due', label: 'Open & due' }, { value: 'paid', label: 'Paid' }, { value: 'all', label: 'All' }]} />
      {shown.length === 0 ? <Card><EmptyState icon={<Stethoscope />} title="No consultant cases" body="Record a case when an endodontist, oral surgeon or orthodontist on call treats a patient." /></Card> : (
        <Card className="divide-y divide-[rgb(var(--line)/0.07)] p-0">
          {shown.map((c) => {
            const pt = P[c.patient_id]; const m = M[c.consultant_id]
            return (
              <div key={c.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-medium">{c.procedure}</span>{c.teeth?.length > 0 && <Badge>#{c.teeth.join(', ')}</Badge>}<Badge tone={STATUS[c.status].tone} className="!normal-case">{STATUS[c.status].label}</Badge></div>
                  <div className="mt-0.5 truncate text-xs text-muted">{fmtDate(c.case_on)} · {pt ? fullName(pt) : 'Patient'} · {m?.full_name ?? '—'}</div>
                </div>
                <div className="flex items-center justify-between gap-4 sm:justify-end">
                  <div className="text-xs text-muted sm:text-right">Fee <span className="text-ink num">{money(c.fee_charged)}</span><div>Payout <span className="font-medium text-ink num">{money(c.payout)}</span> <span>({c.payout_mode === 'per_case' ? 'per case' : `${c.payout_rate}%`})</span></div></div>
                  <div className="flex gap-1.5">
                    {c.status === 'open' && (c.consultant_id === membership?.id || can('clinical.edit') || payer) && <Button size="sm" icon={<CheckCircle2 className="size-4" />} onClick={() => void markDone(c)}>Done</Button>}
                    {c.status === 'done' && payer && <Button size="sm" variant="primary" onClick={() => void payOut([c])}>Pay</Button>}
                  </div>
                </div>
              </div>
            )
          })}
        </Card>
      )}

      <Drawer open={open} onClose={() => setOpen(false)} title="New consultant case" width={560}
        footer={<><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" onClick={() => void save()}>Save case</Button></>}>
        <div className="space-y-4">
          <div><Label required>Patient</Label><PatientPicker value={f.patient} onChange={(p) => setF({ ...f, patient: p })} /></div>
          <div><Label required>Consultant</Label><Select value={f.consultant_id} onChange={(e) => setF({ ...f, consultant_id: e.target.value })} placeholder="Choose…" options={consultants.map((m) => ({ value: m.id, label: `${m.full_name}${m.is_visiting ? ' (visiting)' : ''}${m.title ? ` · ${m.title}` : ''}` }))} /></div>
          <div><Label required>Procedure</Label><Input list="cons-proc" value={f.procedure} onChange={(e) => setF({ ...f, procedure: e.target.value, fee_charged: f.fee_charged || String(treatments.find((t) => t.name === e.target.value)?.price ?? '') })} placeholder="e.g. Root canal treatment (molar)" />
            <datalist id="cons-proc">{treatments.map((t) => <option key={t.id} value={t.name} />)}</datalist></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><Label>Fee charged to patient (₹)</Label><Input type="number" min={0} value={f.fee_charged} onChange={(e) => setF({ ...f, fee_charged: e.target.value })} /></div>
            <div><Label>Date</Label><Input type="date" value={f.case_on} onChange={(e) => setF({ ...f, case_on: e.target.value })} /></div>
          </div>
          {preview != null && <div className={cn('rounded-xl px-3 py-2 text-sm', 'bg-accent/10 text-ink-2')}>Payout to consultant: <b className="text-ink num">{money(preview)}</b> ({PAY[f.consultant_id]?.payout_mode === 'per_case' ? 'fixed fee per case' : `${PAY[f.consultant_id]?.commission_pct}% of the fee`}). Clinic keeps <b className="num">{money(Math.max(0, Number(f.fee_charged || 0) - preview))}</b>.</div>}
          <div><Label>Teeth</Label><TeethPicker value={f.teeth} onChange={(t) => setF({ ...f, teeth: t })} /></div>
          <div><Label>Notes</Label><Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
        </div>
      </Drawer>
    </div>
  )
}
