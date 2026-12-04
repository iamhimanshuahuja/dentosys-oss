/* Collect money against open bills. Scope = one invoice ("add payment to this invoice") or the patient's whole balance
   ("clear dues"). Payments are spread across open invoices oldest first; anything above what is owed is kept as an advance. */
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { db } from '@/data'
import type { Invoice, Patient, PayMethod } from '@/data/types'
import { useTenant } from '@/app/tenant'
import { fmtDate, fullName, isoDate, money } from '@/lib/utils'
import { PAY_METHODS } from '@/config/status'
import { Badge, Button } from '@/components/ui/core'
import { Modal } from '@/components/ui/overlay'
import { Input, Label, Select } from '@/components/ui/form'
import { recalcInvoice } from './lib'

/** Splits an amount across invoices (oldest first). Pure, so the preview and the save use the same numbers. */
export function allocate<T extends Pick<Invoice, 'id' | 'balance' | 'issued_on' | 'number'>>(invoices: T[], amount: number) {
  let left = Math.max(0, amount)
  const rows = [...invoices].sort((a, b) => a.issued_on.localeCompare(b.issued_on) || a.number.localeCompare(b.number)).map((i): { invoice: T; pay: number } => {
    const pay = Math.min(left, Number(i.balance))
    left -= pay
    return { invoice: i, pay: Math.round(pay * 100) / 100 }
  })
  const due = invoices.reduce((s, i) => s + Number(i.balance), 0)
  return { rows: rows.filter((r) => r.pay > 0), advance: Math.round(Math.max(0, amount - due) * 100) / 100, due }
}

export function SettleModal({ patient, invoiceId, onClose }: { patient: Patient; invoiceId?: string; onClose: () => void }) {
  const { org, membership, cfg } = useTenant()
  const methods = cfg<string[]>('billing', 'methods') ?? ['cash', 'upi', 'card']
  const [open, setOpen] = useState<Invoice[] | null>(null)
  const [amount, setAmount] = useState(0)
  const [touched, setTouched] = useState(false)
  const [method, setMethod] = useState<PayMethod>((methods[0] as PayMethod) ?? 'cash')
  const [reference, setReference] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    void db.table('invoices').list({
      filters: [{ column: 'patient_id', op: 'eq', value: patient.id }, { column: 'status', op: 'in', value: ['issued', 'partial'] }, { column: 'balance', op: 'gt', value: 0 }],
      order: [{ column: 'issued_on', ascending: true }],
    }).then(({ rows }) => {
      const scoped = invoiceId ? rows.filter((r) => r.id === invoiceId) : rows
      setOpen(scoped)
      if (!touched) setAmount(Math.round(scoped.reduce((s, i) => s + Number(i.balance), 0) * 100) / 100)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patient.id, invoiceId])

  const plan = useMemo(() => (open ? allocate(open, amount) : null), [open, amount])
  const single = invoiceId ? open?.[0] : undefined
  const title = single ? `Add payment to ${single.number}` : 'Clear dues'

  const save = async () => {
    if (!plan || !open) return
    if (!(amount > 0)) return toast.error('Enter an amount')
    setSaving(true)
    const done: string[] = []
    try {
      for (const r of plan.rows) {
        await db.table('payments').insert({ org_id: org!.id, clinic_id: r.invoice.clinic_id, patient_id: patient.id, invoice_id: r.invoice.id, amount: r.pay, method, kind: 'payment',
          reference, received_on: isoDate(), received_by: membership?.id })
        await recalcInvoice(r.invoice.id)
        done.push(r.invoice.number)
      }
      if (plan.advance > 0) {
        await db.table('payments').insert({ org_id: org!.id, clinic_id: patient.clinic_id, patient_id: patient.id, invoice_id: null, amount: plan.advance, method, kind: 'advance',
          reference, received_on: isoDate(), received_by: membership?.id, notes: 'Extra paid on clearing dues' })
      }
      toast.success(plan.advance > 0 ? `Dues cleared. ${money(plan.advance)} kept as advance.` : 'Payment recorded')
      onClose()
    } catch (e) {
      toast.error(`${(e as Error).message}${done.length ? ` (already recorded: ${done.join(', ')}. Check the passbook before retrying.)` : ''}`)
    } finally { setSaving(false) }
  }

  const due = plan?.due ?? 0
  return (
    <Modal open onClose={onClose} size="md" title={title} subtitle={`${fullName(patient)} · ${money(due)} due${open && open.length > 1 ? ` on ${open.length} bills` : ''}`}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} disabled={!plan || due <= 0} onClick={() => void save()}>Record {money(amount)}</Button></>}>
      {open === null ? <div className="shimmer h-40 rounded-2xl" /> : open.length === 0 ? <div className="py-6 text-center text-sm text-muted">No open bills. Nothing is due.</div> : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div><Label required>Amount received</Label><Input type="number" min={0} value={amount} autoFocus onChange={(e) => { setTouched(true); setAmount(Number(e.target.value) || 0) }} /></div>
            <div><Label>Method</Label><Select value={method} onChange={(e) => setMethod(e.target.value as PayMethod)} options={methods.map((m) => ({ value: m, label: PAY_METHODS[m] ?? m }))} /></div>
            <div className="sm:col-span-2"><Label>Reference / UTR</Label><Input value={reference} onChange={(e) => setReference(e.target.value)} /></div>
          </div>
          {plan && plan.rows.length > 0 && (
            <div className="rounded-2xl border hairline">
              <div className="border-b hairline px-4 py-2 text-xs text-muted">Applied oldest first</div>
              <div className="divide-y divide-[rgb(var(--line)/0.07)]">
                {plan.rows.map((r) => (
                  <div key={r.invoice.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                    <div className="min-w-0 flex-1"><div className="font-mono text-xs">{r.invoice.number}</div><div className="text-xs text-muted">{fmtDate(r.invoice.issued_on)} · owes {money(r.invoice.balance)}</div></div>
                    {r.pay >= Number(r.invoice.balance) ? <Badge tone="mint">clears it</Badge> : <Badge tone="sky">part</Badge>}
                    <div className="w-24 text-right num font-medium">{money(r.pay)}</div>
                  </div>
                ))}
              </div>
              {plan.advance > 0 && <div className="flex justify-between border-t hairline px-4 py-2.5 text-sm"><span className="text-muted">Kept as advance</span><span className="num font-medium text-mint">{money(plan.advance)}</span></div>}
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
