/* Treatment plan options side by side (e.g. implant vs bridge vs denture). Plans that share option_group are
   alternatives; the patient signs one (choose_plan_option) and the others are marked declined. Migration 0029. */
import { useState } from 'react'
import { CheckCircle2, PenLine, Scale } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import type { Patient, PlanItem, TreatmentPlan } from '@/data/types'
import { useTenant } from '@/app/tenant'
import { cn, fmtDate, fullName, money, sum } from '@/lib/utils'
import { Badge, Button, Card } from '@/components/ui/core'
import { Modal } from '@/components/ui/overlay'
import { Input, Label } from '@/components/ui/form'
import { SignaturePad } from '@/components/SignaturePad'

const lineTotal = (i: PlanItem) => i.price * i.qty - i.discount

export function PlanOptions({ patient, group, plans, items }: { patient: Patient; group: string; plans: TreatmentPlan[]; items: PlanItem[] }) {
  const { can } = useTenant()
  const [signing, setSigning] = useState<TreatmentPlan | null>(null)
  const [sig, setSig] = useState<string | null>(null)
  const [by, setBy] = useState('')
  const [busy, setBusy] = useState(false)
  const chosen = plans.find((p) => p.chosen_at)
  const choose = async () => {
    if (!signing) return
    if (!sig) return toast.error('Ask the patient to sign first')
    setBusy(true)
    try {
      await db.fn.call('choose_plan_option', { p_plan: signing.id, p_signature: sig, p_signed_by: by || fullName(patient) })
      toast.success(`${signing.option_label ?? signing.title} chosen and signed`); setSigning(null); setSig(null)
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Card className="p-5" data-plan-options={group}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Scale className="size-4 text-accent" /><div className="font-medium">Treatment options</div>
        <span className="text-xs text-muted">{plans.length} options · {chosen ? `patient chose ${chosen.option_label ?? chosen.title} on ${fmtDate(chosen.chosen_at!)}` : 'waiting for the patient to choose'}</span>
      </div>
      <div className="-mx-5 flex snap-x snap-mandatory gap-3 overflow-x-auto px-5 pb-1 md:mx-0 md:grid md:overflow-visible md:px-0" style={{ gridTemplateColumns: `repeat(${plans.length}, minmax(0, 1fr))` }}>
        {plans.map((p) => {
          const list = items.filter((i) => i.plan_id === p.id && i.status !== 'cancelled')
          const total = sum(list.map(lineTotal)) - p.discount
          const visits = new Set(list.map((i) => i.phase)).size
          const isChosen = !!p.chosen_at
          return (
            <div key={p.id} className={cn('flex w-[78vw] max-w-[320px] shrink-0 snap-start flex-col rounded-2xl border p-4 md:w-auto md:max-w-none', isChosen ? 'border-accent/70 bg-accent/8' : p.status === 'declined' ? 'hairline opacity-60' : 'hairline')}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0"><div className="label">{p.option_label ?? 'Option'}</div><div className="truncate font-medium">{p.title}</div></div>
                {isChosen ? <Badge tone="accent" className="!normal-case"><CheckCircle2 className="size-3" />Chosen</Badge> : p.status === 'declined' ? <Badge tone="rose" className="!normal-case">Not chosen</Badge> : null}
              </div>
              <ul className="mt-3 flex-1 space-y-1.5 text-sm">
                {list.length === 0 && <li className="text-xs text-muted">Add treatments to this option below.</li>}
                {list.map((i) => <li key={i.id} className="flex justify-between gap-2"><span className="min-w-0 truncate text-ink-2">{i.name}{i.tooth ? ` · ${i.tooth}` : ''}</span><span className="shrink-0 num">{money(lineTotal(i))}</span></li>)}
              </ul>
              <div className="mt-3 border-t hairline pt-3">
                <div className="flex items-baseline justify-between"><span className="text-xs text-muted">{visits ? `${visits} phase${visits > 1 ? 's' : ''}` : ''}</span><span className="text-lg font-medium num">{money(total)}</span></div>
                {p.notes && <p className="mt-1 text-xs text-muted">{p.notes}</p>}
                {isChosen && p.chosen_signature ? (
                  <div className="mt-3 rounded-xl bg-white p-2"><img src={p.chosen_signature} alt="Patient signature" className="mx-auto h-12 object-contain" /><div className="text-center text-[10px] text-neutral-500">{p.chosen_by ?? fullName(patient)} · {fmtDate(p.chosen_at!)}</div></div>
                ) : can('clinical.edit') && p.status !== 'declined' && !chosen && list.length > 0 && (
                  <Button className="mt-3 w-full" variant="primary" icon={<PenLine className="size-4" />} onClick={() => { setSigning(p); setSig(null); setBy(fullName(patient)) }}>Patient chooses this</Button>
                )}
              </div>
            </div>
          )
        })}
      </div>
      <Modal open={!!signing} onClose={() => setSigning(null)} title={`Choose ${signing?.option_label ?? 'option'}`} subtitle={signing ? `${signing.title} · ${money(sum(items.filter((i) => i.plan_id === signing.id && i.status !== 'cancelled').map(lineTotal)) - signing.discount)}` : ''}
        footer={<><Button variant="ghost" onClick={() => setSigning(null)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => void choose()}>Save signed choice</Button></>}>
        <div className="space-y-3">
          <p className="text-sm text-ink-2">I have been explained the options, their cost, number of visits and risks, and I choose <b>{signing?.option_label ?? signing?.title}</b>. The other options are declined.</p>
          <div><Label>Signed by</Label><Input value={by} onChange={(e) => setBy(e.target.value)} placeholder="Patient or guardian name" /></div>
          <div><Label>Patient signature</Label><SignaturePad live value={sig} onChange={setSig} hint="The patient signs here with a finger or stylus." /></div>
        </div>
      </Modal>
    </Card>
  )
}
