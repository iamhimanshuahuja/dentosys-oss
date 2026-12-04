import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { db } from '@/data'
import type { Payment, PayMethod } from '@/data/types'
import { useTenant } from '@/app/tenant'
import { money, sum } from '@/lib/utils'
import { PAY_METHODS } from '@/config/status'
import { Button } from '@/components/ui/core'
import { Modal } from '@/components/ui/overlay'
import { Input, Label, Select, Textarea } from '@/components/ui/form'
import { recalcInvoice } from './lib'

/** Money a payment adds to its invoice (refunds subtract). */
const signed = (p: Pick<Payment, 'kind' | 'amount'>) => (p.kind === 'refund' ? -1 : 1) * Number(p.amount)

/** Owner edit of a recorded payment. Refuses a change that would overpay the invoice, then recalculates it. */
export function EditPaymentModal({ payment, onClose }: { payment: Payment; onClose: () => void }) {
  const { cfg } = useTenant()
  const [f, setF] = useState({ amount: payment.amount, method: payment.method as PayMethod, reference: payment.reference ?? '', received_on: payment.received_on })
  const [saving, setSaving] = useState(false)
  const methods = cfg<string[]>('billing', 'methods') ?? ['cash', 'upi', 'card']

  const save = async () => {
    if (!(Number(f.amount) > 0)) return toast.error('Enter an amount')
    setSaving(true)
    try {
      if (payment.invoice_id) {
        const inv = await db.table('invoices').get(payment.invoice_id)
        const { rows } = await db.table('payments').list({ filters: [{ column: 'invoice_id', op: 'eq', value: payment.invoice_id }] })
        const next = sum(rows.filter((p) => p.id !== payment.id).map(signed)) + signed({ kind: payment.kind, amount: Number(f.amount) })
        if (inv && next > inv.total) return toast.error(`That would overpay the invoice by ${money(next - inv.total)}`)
      }
      await db.table('payments').update(payment.id, { amount: Number(f.amount), method: f.method, reference: f.reference, received_on: f.received_on })
      if (payment.invoice_id) await recalcInvoice(payment.invoice_id)
      toast.success('Payment updated')
      onClose()
    } catch (e) { toast.error((e as Error).message) } finally { setSaving(false) }
  }

  return (
    <Modal open onClose={onClose} size="sm" title="Edit payment" subtitle={`${PAY_METHODS[payment.method]} · was ${money(payment.amount)}`}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} onClick={() => void save()}>Save</Button></>}>
      <div className="space-y-3">
        <div><Label>Amount</Label><Input type="number" value={f.amount} onChange={(e) => setF({ ...f, amount: Number(e.target.value) || 0 })} autoFocus /></div>
        <div><Label>Method</Label><Select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value as PayMethod })} options={methods.map((m) => ({ value: m, label: PAY_METHODS[m] }))} /></div>
        <div><Label>Date received</Label><Input type="date" value={f.received_on} onChange={(e) => setF({ ...f, received_on: e.target.value })} /></div>
        <div><Label>Reference / UTR</Label><Input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></div>
      </div>
    </Modal>
  )
}

/** Owner delete. Asks for a reason (stored and shown in the audit log), then runs the soft delete. Nothing is removed from the database. */
export function DeleteRecordModal({ title, body, onConfirm, onClose }: { title: string; body: ReactNode; onConfirm: (reason: string) => Promise<void>; onClose: () => void }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const go = async () => {
    if (!reason.trim()) return toast.error('Give a reason. It is kept in the audit log.')
    setBusy(true)
    try { await onConfirm(reason.trim()); onClose() } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} size="sm" title={title}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="danger" loading={busy} onClick={() => void go()}>Delete</Button></>}>
      <div className="space-y-3">
        <p className="text-sm text-ink-2">{body}</p>
        <div><Label required>Reason</Label><Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus placeholder="e.g. Entered against the wrong patient" /></div>
      </div>
    </Modal>
  )
}
