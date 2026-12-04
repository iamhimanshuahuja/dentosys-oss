import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { CheckCircle2, ClipboardList, Copy, FileText, Mail, MessageCircle, Plus, Printer, ReceiptIndianRupee, Scale, Send, Share2, Trash2 } from 'lucide-react'
import { PlanOptions } from './PlanOptions'
import { toast } from 'sonner'
import { db } from '@/data'
import type { Patient, PlanItem, TreatmentPlan } from '@/data/types'
import { useTenant } from '@/app/tenant'
import { useIndex, useList } from '@/lib/hooks'
import { cn, fmtDate, fullName, isoDate, money, sum, titleCaseName } from '@/lib/utils'
import { openWhatsApp, sendViaProvider } from '@/modules/print/share'
import { sendEstimatePdf } from '@/modules/print/sendPdf'
import { PLAN_STATUS } from '@/config/status'
import { Badge, Button, Card, EmptyState } from '@/components/ui/core'
import { Modal, Menu } from '@/components/ui/overlay'
import { Input, Label, Select } from '@/components/ui/form'

export function TreatmentPlans({ patient }: { patient: Patient }) {
  const nav = useNavigate()
  const { org, membership, can, cfg, clinics } = useTenant()
  const plans = useList('treatment_plans', { filters: [{ column: 'patient_id', op: 'eq', value: patient.id }], order: [{ column: 'created_at', ascending: false }] }).rows
  const items = useList('plan_items', { filters: [{ column: 'plan_id', op: 'in', value: plans.map((p) => p.id) }], order: [{ column: 'sort' }] }, { enabled: plans.length > 0 }).rows
  const treatments = useList('treatments', { filters: [{ column: 'is_active', op: 'eq', value: true }], order: [{ column: 'name' }] }).rows
  const T = useIndex(treatments)
  const [adding, setAdding] = useState<string | null>(null)
  const [draft, setDraft] = useState({ treatment_id: '', tooth: '', phase: '1', price: '' })
  const [estimate, setEstimate] = useState<TreatmentPlan | null>(null)
  const editable = can('clinical.edit')

  // the estimate as plain text, for WhatsApp / email / copy (estimates have no public link like invoices do)
  const estLines = estimate ? items.filter((i) => i.plan_id === estimate.id && i.status !== 'cancelled') : []
  const estTotal = estimate ? sum(estLines.map((i) => i.price * i.qty - i.discount)) - estimate.discount : 0
  const validity = String(cfg('treatment_plans', 'estimate_validity_days') ?? 30)
  const estimateMsg = estimate ? [
    `Hi ${titleCaseName(patient.first_name)}, here is your treatment estimate from ${org?.name ?? 'our clinic'}:`,
    '',
    `*${estimate.title}*`,
    ...estLines.map((i, k) => `${k + 1}. ${i.name}${i.tooth ? ` (tooth ${i.tooth})` : ''} — ${money(i.price * i.qty - i.discount)}`),
    ...(estimate.discount > 0 ? [`Discount: −${money(estimate.discount)}`] : []),
    `*Total: ${money(estTotal)}*`,
    '',
    `${String(cfg('treatment_plans', 'estimate_footer') ?? '')} Valid for ${validity} days.`.trim(),
    '',
    `Reply here to confirm or ask any question. — ${org?.name ?? ''}`,
  ].join('\n') : ''
  const shareMenu = estimate && (
    <Menu align="left" trigger={<Button icon={<MessageCircle className="size-4" />}>Share</Button>} items={[
      { label: 'Open WhatsApp with estimate', icon: <MessageCircle />, hidden: !can('comms.send'), onClick: () => openWhatsApp(patient.phone, estimateMsg) },
      { label: 'Send automatically (API)', icon: <Send />, hidden: !can('comms.send'), onClick: () => void sendViaProvider({ patient_id: patient.id, to: patient.phone, body: estimateMsg, kind: 'estimate' }) },
      { label: 'Send PDF on WhatsApp (API)', icon: <FileText />, hidden: !can('comms.send'), onClick: () => { const el = document.querySelector<HTMLElement>('[data-estimate-sheet]'); if (el) void sendEstimatePdf({ el, patient, title: estimate.title, caption: `Hi ${titleCaseName(patient.first_name)}, your treatment estimate from ${org?.name ?? 'our clinic'} (${money(estTotal)}) is attached. Valid for ${validity} days. Reply here to confirm or ask any question.` }) } },
      'divider',
      { label: 'Email estimate', icon: <Mail />, hidden: !patient.email, onClick: () => { window.location.href = `mailto:${patient.email}?subject=${encodeURIComponent(`Treatment estimate · ${org?.name ?? ''}`)}&body=${encodeURIComponent(estimateMsg.replace(/\*/g, ''))}` } },
      { label: 'Share via device…', icon: <Share2 />, hidden: typeof navigator.share !== 'function', onClick: () => void navigator.share({ title: 'Treatment estimate', text: estimateMsg }).catch(() => undefined) },
      { label: 'Copy message', icon: <Copy />, onClick: () => void navigator.clipboard.writeText(estimateMsg).then(() => toast.success('Estimate copied')) },
    ]} />
  )

  const createPlan = async () => {
    const p = await db.table('treatment_plans').insert({ org_id: org!.id, patient_id: patient.id, doctor_id: membership?.id, title: 'New treatment plan', status: 'draft', discount: 0 })
    setAdding(p.id)
  }
  const addItem = async (planId: string) => {
    const t = T[draft.treatment_id]; if (!t) return toast.error('Pick a treatment')
    await db.table('plan_items').insert({ org_id: org!.id, plan_id: planId, treatment_id: t.id, name: t.name, tooth: draft.tooth ? Number(draft.tooth) : null, phase: Number(draft.phase), qty: 1, price: draft.price ? Number(draft.price) : t.price, discount: 0, status: 'planned', sort: items.filter((i) => i.plan_id === planId).length })
    setDraft({ treatment_id: '', tooth: '', phase: draft.phase, price: '' })
  }
  const setPlan = (p: TreatmentPlan, patch: Partial<TreatmentPlan>) => db.table('treatment_plans').update(p.id, patch)
  // Options side by side: plans sharing option_group. "Compare options" starts implant vs bridge vs denture.
  const groups = [...new Set(plans.map((p) => p.option_group).filter(Boolean) as string[])]
  const OPTION_PRESETS = [{ label: 'Option A', title: 'Implant', match: /implant/i }, { label: 'Option B', title: 'Fixed bridge', match: /bridge|pfm crown|zirconia crown|crown/i }, { label: 'Option C', title: 'Removable denture', match: /denture/i }]
  const createOptions = async () => {
    const group = crypto.randomUUID()
    for (const o of OPTION_PRESETS) {
      const p = await db.table('treatment_plans').insert({ org_id: org!.id, patient_id: patient.id, doctor_id: membership?.id, title: o.title, status: 'proposed', discount: 0, option_group: group, option_label: o.label })
      const ok = (x: { name: string }) => o.match.test(x.name) && (o.title === 'Implant' || !/implant/i.test(x.name))
      const t = treatments.find((x) => ok(x) && (o.title !== 'Fixed bridge' || /bridge/i.test(x.name))) ?? treatments.find(ok)
      const bridgeFromCrowns = o.title === 'Fixed bridge' && t && !/bridge/i.test(t.name)
      if (t) await db.table('plan_items').insert({ org_id: org!.id, plan_id: p.id, treatment_id: t.id, name: bridgeFromCrowns ? `3-unit bridge (${t.name})` : t.name, tooth: null, phase: 1, qty: bridgeFromCrowns ? 3 : 1, price: t.price, discount: 0, status: 'planned', sort: 0 })
    }
    toast.success('Three options added. Add or change treatments in each, then let the patient choose.')
  }
  const addOption = async (plan: TreatmentPlan) => {
    const group = plan.option_group ?? plan.id
    const siblings = plans.filter((p) => (p.option_group ?? p.id) === group)
    if (!plan.option_group) await setPlan(plan, { option_group: group, option_label: 'Option A' })
    const p = await db.table('treatment_plans').insert({ org_id: org!.id, patient_id: patient.id, doctor_id: membership?.id, title: `${plan.title} (alternative)`, status: 'proposed', discount: 0, option_group: group, option_label: `Option ${String.fromCharCode(65 + siblings.length)}` })
    setAdding(p.id)
  }
  const setItem = (i: PlanItem, patch: Partial<PlanItem>) => db.table('plan_items').update(i.id, patch)

  if (!plans.length) return <Card><EmptyState icon={<ClipboardList />} title="No treatment plans yet" body="Build a phased plan with estimates the patient can approve, or compare options side by side." action={editable ? <div className="flex flex-wrap justify-center gap-2"><Button variant="primary" icon={<Plus className="size-4" />} onClick={() => void createPlan()}>Create plan</Button><Button icon={<Scale className="size-4" />} onClick={() => void createOptions()}>Compare options</Button></div> : undefined} /></Card>

  return (
    <div className="space-y-3">
      {editable && <div className="flex justify-end gap-2"><Button size="sm" variant="ghost" icon={<Scale className="size-4" />} onClick={() => void createOptions()}>Compare options</Button><Button size="sm" variant="primary" icon={<Plus className="size-4" />} onClick={() => void createPlan()}>New plan</Button></div>}
      {groups.map((g) => <PlanOptions key={g} patient={patient} group={g} plans={plans.filter((p) => p.option_group === g).sort((a, b) => String(a.option_label).localeCompare(String(b.option_label)))} items={items} />)}
      {plans.map((plan) => {
        const list = items.filter((i) => i.plan_id === plan.id)
        const total = sum(list.filter((i) => i.status !== 'cancelled').map((i) => i.price * i.qty - i.discount))
        const doneAmt = sum(list.filter((i) => i.status === 'completed').map((i) => i.price * i.qty - i.discount))
        const phases = [...new Set(list.map((i) => i.phase))].sort()
        return (
          <Card key={plan.id} className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                {editable ? <input defaultValue={plan.title} onBlur={(e) => e.target.value !== plan.title && void setPlan(plan, { title: e.target.value })} className="w-full bg-transparent text-lg font-medium outline-none" />
                  : <div className="text-lg font-medium">{plan.title}</div>}
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">{plan.option_label && <Badge tone="violet" className="!normal-case">{plan.option_label}</Badge>}<Badge tone={PLAN_STATUS[plan.status].tone}>{PLAN_STATUS[plan.status].label}</Badge>{plan.created_at && `Created ${fmtDate(plan.created_at)}`}{plan.accepted_on && ` · Accepted ${fmtDate(plan.accepted_on)}`}</div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="ghost" icon={<FileText className="size-4" />} onClick={() => setEstimate(plan)}>Estimate</Button>
                {editable && plan.status === 'draft' && <Button size="sm" onClick={() => void setPlan(plan, { status: 'proposed' })}>Propose to patient</Button>}
                {editable && plan.status === 'proposed' && <Button size="sm" variant="primary" icon={<CheckCircle2 className="size-4" />} onClick={() => void setPlan(plan, { status: 'accepted', accepted_on: isoDate() })}>Patient accepted</Button>}
                {can('billing.manage') && list.some((i) => i.status === 'completed') && <Button size="sm" icon={<ReceiptIndianRupee className="size-4" />} onClick={() => nav(`/app/billing/new?patient=${patient.id}&plan=${plan.id}`)}>Bill completed</Button>}
                {editable && <Menu trigger={<Button size="sm" variant="ghost">•••</Button>} items={[
                  ...(['in_progress', 'completed', 'declined'] as const).map((s) => ({ label: `Mark ${PLAN_STATUS[s].label.toLowerCase()}`, onClick: () => void setPlan(plan, { status: s }) })),
                  'divider', { label: 'Add another option', icon: <Scale />, onClick: () => void addOption(plan) },
                  'divider', { label: 'Delete plan', danger: true, icon: <Trash2 />, onClick: () => void db.table('treatment_plans').remove(plan.id) },
                ]} />}
              </div>
            </div>

            <div className="mt-4 space-y-4">
              {phases.map((ph) => (
                <div key={ph}>
                  <div className="label mb-1.5">Phase {ph}</div>
                  <div className="divide-y divide-[rgb(var(--line)/0.07)] rounded-2xl border hairline">
                    <AnimatePresence initial={false}>
                      {list.filter((i) => i.phase === ph).map((i) => (
                        <motion.div layout key={i.id} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="flex items-center gap-3 px-3.5 py-2.5 text-sm">
                          <button disabled={!editable} onClick={() => void setItem(i, { status: i.status === 'completed' ? 'planned' : 'completed' })}
                            className={cn('grid size-5 shrink-0 place-items-center rounded-full border transition', i.status === 'completed' ? 'border-transparent bg-mint text-[#0b2a1f]' : 'hairline')}>{i.status === 'completed' && <CheckCircle2 className="size-3.5" />}</button>
                          <div className={cn('min-w-0 flex-1', i.status === 'completed' && 'text-muted line-through decoration-[rgb(var(--line)/0.3)]')}>{i.name}{i.tooth && <span className="ml-2 rounded-md bg-[rgb(var(--line)/0.07)] px-1.5 text-[11px] num">#{i.tooth}</span>}</div>
                          <Badge tone={i.status === 'completed' ? 'mint' : i.status === 'scheduled' ? 'sky' : i.status === 'in_progress' ? 'accent' : 'neutral'}>{i.status.replace('_', ' ')}</Badge>
                          <span className="w-24 text-right num">{money(i.price * i.qty - i.discount)}</span>
                          {editable && <button onClick={() => void db.table('plan_items').remove(i.id)} className="text-muted hover:text-rose"><Trash2 className="size-3.5" /></button>}
                        </motion.div>
                      ))}
                    </AnimatePresence>
                  </div>
                </div>
              ))}
              {editable && (adding === plan.id ? (
                <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="grid items-end gap-2 rounded-2xl bg-[rgb(var(--line)/0.04)] p-3 sm:grid-cols-[2fr_0.7fr_0.7fr_1fr_auto]">
                  <div><Label>Treatment</Label><Select value={draft.treatment_id} onChange={(e) => setDraft({ ...draft, treatment_id: e.target.value, price: String(T[e.target.value]?.price ?? '') })} options={treatments.map((t) => ({ value: t.id, label: `${t.name} · ${money(t.price)}` }))} placeholder="Choose…" /></div>
                  <div><Label>Tooth</Label><Input value={draft.tooth} onChange={(e) => setDraft({ ...draft, tooth: e.target.value.replace(/\D/g, '') })} placeholder="36" /></div>
                  <div><Label>Phase</Label><Select value={draft.phase} onChange={(e) => setDraft({ ...draft, phase: e.target.value })} options={['1', '2', '3', '4'].map((v) => ({ value: v, label: v }))} /></div>
                  <div><Label>Price</Label><Input type="number" value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value })} /></div>
                  <div className="flex gap-1"><Button variant="primary" onClick={() => void addItem(plan.id)}>Add</Button><Button variant="ghost" onClick={() => setAdding(null)}>Done</Button></div>
                </motion.div>
              ) : <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => setAdding(plan.id)}>Add treatment</Button>)}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-end gap-x-6 gap-y-1 border-t hairline pt-3 text-sm">
              <span className="text-muted">Completed <span className="text-ink num">{money(doneAmt)}</span></span>
              {plan.discount > 0 && <span className="text-muted">Discount <span className="text-ink num">−{money(plan.discount)}</span></span>}
              <span>Plan total <span className="text-lg font-medium num">{money(total - plan.discount)}</span></span>
            </div>
          </Card>
        )
      })}
      <Modal open={!!estimate} onClose={() => setEstimate(null)} size="lg" title="Treatment estimate" footer={<div className="flex flex-wrap items-center justify-end gap-2">{shareMenu}<Button variant="primary" icon={<Printer className="size-4" />} onClick={() => window.print()}>Print / PDF</Button></div>}>
        {estimate && (
          <div data-estimate-sheet className="print-sheet rounded-2xl border hairline p-6">
            <div className="flex justify-between"><div><div className="text-lg font-semibold">{org?.name}</div><div className="text-xs text-muted">{clinics.find((c) => c.id === patient.clinic_id)?.address}</div></div><div className="text-right text-sm"><div className="font-medium">ESTIMATE</div><div className="text-muted">{fmtDate(new Date())}</div></div></div>
            <div className="mt-5 text-sm"><span className="text-muted">Patient:</span> {fullName(patient)} · {patient.code}</div>
            <div className="text-sm"><span className="text-muted">Plan:</span> {estimate.title}</div>
            <table className="mt-4 w-full text-sm"><thead><tr className="border-b hairline text-left text-muted"><th className="py-2">Phase</th><th>Treatment</th><th>Tooth</th><th className="text-right">Amount</th></tr></thead>
              <tbody>{items.filter((i) => i.plan_id === estimate.id && i.status !== 'cancelled').map((i) => <tr key={i.id} className="border-b hairline"><td className="py-2">{i.phase}</td><td>{i.name}</td><td>{i.tooth ?? '—'}</td><td className="text-right num">{money(i.price * i.qty - i.discount)}</td></tr>)}</tbody></table>
            <div className="mt-3 text-right text-lg font-medium num">Total {money(sum(items.filter((i) => i.plan_id === estimate.id && i.status !== 'cancelled').map((i) => i.price * i.qty - i.discount)) - estimate.discount)}</div>
            <p className="mt-6 text-xs text-muted">{String(cfg('treatment_plans', 'estimate_footer') ?? '')} Valid for {String(cfg('treatment_plans', 'estimate_validity_days') ?? 30)} days.</p>
            <div className="mt-10 flex justify-between text-xs text-muted"><span>Patient signature</span><span>Doctor signature</span></div>
          </div>
        )}
      </Modal>
    </div>
  )
}
