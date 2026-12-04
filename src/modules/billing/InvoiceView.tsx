import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ArrowLeft, Ban, Copy, CreditCard, Edit3, MessageCircle, Printer, QrCode, RotateCcw, Send, Trash2, FileText } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import type { Payment, PayMethod } from '@/data/types'
import { useTenant } from '@/app/tenant'
import { useList, useRow } from '@/lib/hooks'
import { fmtDate, fullName, isoDate, money } from '@/lib/utils'
import { INVOICE_STATUS, PAY_METHODS } from '@/config/status'
import { Badge, Button, Card, Skeleton } from '@/components/ui/core'
import { Menu, Modal, useConfirm } from '@/components/ui/overlay'
import { UpiQrModal } from '@/components/UpiQrModal'
import { QRImage } from '@/components/QRCode'
import { upiLink, upiNote } from '@/lib/upi'
import { docUrl, openWhatsApp, sendViaProvider } from '@/modules/print/share'
import { sendInvoicePdf } from '@/modules/print/sendPdf'
import { getPayLink } from '@/lib/payLink'
import { Input, Label, Select } from '@/components/ui/form'
import { LogoMark } from '@/components/ui/Logo'
import { amountInWords, recalcInvoice } from './lib'
import { fmtPhone } from '@/lib/phone'
import { DeleteRecordModal, EditPaymentModal } from './Corrections'

export default function InvoiceView() {
  const { id } = useParams()
  const nav = useNavigate()
  const confirm = useConfirm()
  const { org, clinics, can, cfg, has, membership, members } = useTenant()
  const { row: inv } = useRow('invoices', id)
  const { row: patient } = useRow('patients', inv?.patient_id)
  const items = useList('invoice_items', { filters: [{ column: 'invoice_id', op: 'eq', value: id }] }).rows
  const payments = useList('payments', { filters: [{ column: 'invoice_id', op: 'eq', value: id }], order: [{ column: 'received_on' }] }).rows
  const [payOpen, setPayOpen] = useState<null | 'payment' | 'refund'>(null)
  const [pay, setPay] = useState({ amount: 0, method: 'upi' as PayMethod, reference: '' })
  const [qr, setQr] = useState(false)
  const [editPay, setEditPay] = useState<Payment | null>(null)
  const [delTarget, setDelTarget] = useState<'invoice' | Payment | null>(null)

  if (!inv) return <Skeleton className="h-[70vh]" />
  const clinic = clinics.find((c) => c.id === inv.clinic_id)
  const doctor = members.find((m) => m.id === inv.doctor_id)
  const upi = String(cfg('billing', 'upi_id') ?? '')
  const payLink = upi ? upiLink({ vpa: upi, name: org?.name, amount: inv.balance, note: upiNote(String(cfg('billing', 'upi_note') ?? ''), { patient: patient?.first_name, invoice: inv.number, clinic: org?.name }) }) : ''
  const shareUrl = docUrl(org, 'invoice', inv.share_token ?? inv.id)
  const shareMsg = `Hi ${patient?.first_name ?? ''}, here is your invoice ${inv.number} from ${org?.name} for ${money(inv.total)}${inv.balance > 0 ? ` (balance ${money(inv.balance)})` : ''}:\n${shareUrl}\n\nThank you for choosing us 😊`

  // Online payment link (Razorpay / Cashfree / Stripe): made by the server, reused while the balance is the same
  const payOnline = has('online_payments') && inv.balance > 0 && ['issued', 'partial'].includes(inv.status)
  const sendPayLink = async (how: 'open' | 'api' | 'copy') => {
    const id = toast.loading('Making the payment link…')
    try {
      const url = await getPayLink({ invoice_id: inv.id }); toast.dismiss(id)
      const body = `Hi ${patient?.first_name ?? ''}, please pay ${money(inv.balance)} for invoice ${inv.number} from ${org?.name ?? ''} online (UPI, card or net banking):\n${url}\n\nThank you!`
      if (how === 'copy') { await navigator.clipboard.writeText(url); toast.success('Payment link copied') }
      else if (how === 'open') openWhatsApp(patient!.phone, body)
      else await sendViaProvider({ patient_id: patient!.id, to: patient!.phone, body, kind: 'invoice', link: url })
    } catch (e) { toast.error((e as Error).message, { id }) }
  }

  const record = async () => {
    if (pay.amount <= 0) return toast.error('Enter an amount')
    await db.table('payments').insert({ org_id: org!.id, clinic_id: inv.clinic_id, patient_id: inv.patient_id, invoice_id: inv.id, amount: pay.amount, method: pay.method, kind: payOpen!, reference: pay.reference, received_on: isoDate(), received_by: membership?.id })
    await recalcInvoice(inv.id); setPayOpen(null); toast.success(payOpen === 'refund' ? 'Refund recorded' : 'Payment recorded')
  }
  const voidIt = async () => {
    if (!(await confirm({ title: `Void ${inv.number}?`, body: 'The invoice stays on record but no longer counts toward dues or revenue.', confirm: 'Void invoice', danger: true }))) return
    await db.table('invoices').update(inv.id, { status: 'void', balance: 0 }); await recalcInvoice(inv.id); toast.success('Invoice voided')
  }
  return (
    <div className="mx-auto max-w-4xl">
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <button onClick={() => nav('/app/billing')} className="mr-auto flex items-center gap-1.5 text-sm text-muted hover:text-ink"><ArrowLeft className="size-4" />Billing</button>
        {can('billing.manage') && inv.status !== 'void' && inv.balance > 0 && <Button variant="primary" size="sm" icon={<CreditCard className="size-4" />} onClick={() => { setPay({ amount: inv.balance, method: 'upi', reference: '' }); setPayOpen('payment') }}>Record payment</Button>}
        {upi && inv.balance > 0 && inv.status !== 'void' && <Button size="sm" icon={<QrCode className="size-4" />} onClick={() => setQr(true)}>UPI QR</Button>}
        {can('comms.send') && patient && <Menu trigger={<Button size="sm" icon={<MessageCircle className="size-4" />}>WhatsApp</Button>} items={[
          { label: 'Open WhatsApp with invoice link', icon: <MessageCircle />, onClick: () => openWhatsApp(patient.phone, shareMsg) },
          { label: 'Send automatically (API)', icon: <Send />, onClick: () => void sendViaProvider({ patient_id: patient.id, to: patient.phone, body: shareMsg, kind: 'invoice', link: shareUrl }) },
          { label: 'Send PDF on WhatsApp (API)', icon: <FileText />, onClick: () => void sendInvoicePdf({ invoiceId: inv.id, patient, caption: `Hi ${patient.first_name ?? ''}, your invoice ${inv.number} from ${org?.name ?? ''} for ${money(inv.total)}${inv.balance > 0 ? ` (balance ${money(inv.balance)})` : ''} is attached. Thank you!` }) },
          { label: 'Send payment link (API)', icon: <CreditCard />, onClick: () => void sendPayLink('api'), hidden: !payOnline },
          { label: 'Open WhatsApp with payment link', icon: <CreditCard />, onClick: () => void sendPayLink('open'), hidden: !payOnline },
          'divider',
          { label: 'Copy payment link', icon: <Copy />, onClick: () => void sendPayLink('copy'), hidden: !payOnline },
          { label: 'Copy patient link', icon: <Copy />, onClick: () => void navigator.clipboard.writeText(shareUrl).then(() => toast.success('Link copied')) },
        ]} />}
        <Button size="sm" icon={<Printer className="size-4" />} onClick={() => nav(`/app/print/invoice/${inv.id}?print=1`)}>Print A4</Button>
        {can('billing.manage') && inv.status !== 'void' && (inv.paid === 0 || can('billing.correct')) && <Button size="sm" variant="ghost" icon={<Edit3 className="size-4" />} onClick={() => nav(`/app/billing/${inv.id}/edit`)}>Edit</Button>}
        {can('billing.refund') && inv.paid > 0 && <Button size="sm" variant="ghost" icon={<RotateCcw className="size-4" />} onClick={() => { setPay({ amount: inv.paid, method: 'upi', reference: '' }); setPayOpen('refund') }}>Refund</Button>}
        {can('billing.refund') && inv.status !== 'void' && <Button size="sm" variant="ghost" className="text-rose" icon={<Ban className="size-4" />} onClick={() => void voidIt()}>Void</Button>}
        {can('billing.correct') && <Button size="sm" variant="ghost" className="text-rose" icon={<Trash2 className="size-4" />} onClick={() => setDelTarget('invoice')}>Delete</Button>}
      </div>

      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
        <Card className="print-sheet p-6 sm:p-10">
          {inv.status === 'paid' && <motion.div initial={{ scale: 2, opacity: 0, rotate: -20 }} animate={{ scale: 1, opacity: 1, rotate: -12 }} transition={{ type: 'spring', delay: 0.3 }} className="absolute right-12 top-44 rounded-xl border-4 border-mint px-4 py-1 text-2xl font-bold tracking-widest text-mint opacity-80">PAID</motion.div>}
          {inv.status === 'void' && <div className="absolute right-12 top-44 -rotate-12 rounded-xl border-4 border-rose px-4 py-1 text-2xl font-bold tracking-widest text-rose opacity-80">VOID</div>}
          <div className="flex flex-wrap items-start justify-between gap-6">
            <div className="flex items-start gap-3"><LogoMark size={44} /><div><div className="text-xl font-semibold">{org?.name}</div><div className="max-w-xs text-xs text-muted">{clinic?.address}<br />{fmtPhone(clinic?.phone)} · {clinic?.email}{org?.settings.gstin && <><br />GSTIN {org.settings.gstin}</>}</div></div></div>
            <div className="text-right"><div className="text-xs text-muted">{cfg('billing', 'tax_enabled') ? 'Tax invoice' : 'Invoice'}</div><div className="mt-1 font-mono text-lg">{inv.number}</div><Badge tone={INVOICE_STATUS[inv.status].tone} className="mt-1">{INVOICE_STATUS[inv.status].label}</Badge></div>
          </div>
          <div className="mt-8 grid gap-6 text-sm sm:grid-cols-3">
            <div><div className="label mb-1">Billed to</div><div className="font-medium">{fullName(patient)}</div><div className="text-muted">{patient?.code}<br />{fmtPhone(patient?.phone)}</div></div>
            <div><div className="label mb-1">Dates</div><div>Issued {fmtDate(inv.issued_on)}</div>{inv.due_on && <div className="text-muted">Due {fmtDate(inv.due_on)}</div>}</div>
            {doctor && <div><div className="label mb-1">Doctor</div><div>{doctor.full_name}</div><div className="text-muted">{doctor.title}</div></div>}
          </div>
          <table className="mt-8 w-full text-sm">
            <thead><tr className="border-b hairline text-left text-xs text-muted"><th className="py-2.5">#</th><th>Treatment</th><th>Tooth</th><th className="text-right">Qty</th><th className="text-right">Rate</th><th className="text-right">Disc.</th>{cfg('billing', 'tax_enabled') ? <th className="text-right">GST</th> : null}<th className="text-right">Amount</th></tr></thead>
            <tbody>{items.map((it, i) => <tr key={it.id} className="border-b hairline"><td className="py-3 text-muted">{i + 1}</td><td>{it.description}</td><td className="text-muted">{it.tooth ?? '—'}</td><td className="text-right num">{it.qty}</td><td className="text-right num">{money(it.unit_price)}</td><td className="text-right num">{it.discount ? money(it.discount) : '—'}</td>{cfg('billing', 'tax_enabled') ? <td className="text-right num">{it.tax_rate}%</td> : null}<td className="text-right num">{money(it.amount)}</td></tr>)}</tbody>
          </table>
          <div className="mt-6 flex flex-wrap justify-between gap-6">
            <div className="max-w-sm text-xs text-muted">
              <div className="italic">Rupees {amountInWords(inv.total)} only</div>
              {inv.notes && <div className="mt-2 text-ink-2">{inv.notes}</div>}
              {payLink && inv.balance > 0 && inv.status !== 'void' && <a href={payLink} className="mt-3 flex w-fit items-center gap-3 rounded-2xl border hairline p-2.5 pr-4"><QRImage value={payLink} size={84} /><span><span className="block text-sm font-medium text-ink">Scan to pay {money(inv.balance)}</span><span className="text-accent-text">{upi}</span></span></a>}
            </div>
            <div className="w-64 space-y-1.5 text-sm">
              <div className="flex justify-between"><span className="text-muted">Subtotal</span><span className="num">{money(inv.subtotal)}</span></div>
              {inv.discount > 0 && <div className="flex justify-between"><span className="text-muted">Discount</span><span className="num">−{money(inv.discount)}</span></div>}
              {inv.tax > 0 && <div className="flex justify-between"><span className="text-muted">GST</span><span className="num">{money(inv.tax)}</span></div>}
              <div className="flex justify-between border-t hairline pt-2 text-base font-medium"><span>Total</span><span className="num">{money(inv.total)}</span></div>
              <div className="flex justify-between text-mint"><span>Paid</span><span className="num">{money(inv.paid)}</span></div>
              <div className="flex justify-between text-lg font-semibold"><span>Balance</span><span className="num">{money(inv.balance)}</span></div>
            </div>
          </div>
          {payments.length > 0 && (
            <div className="mt-8"><div className="label mb-2">Payments</div>
              {payments.map((p) => <div key={p.id} className="flex justify-between border-b hairline py-2 text-sm last:border-0"><span>{fmtDate(p.received_on)} · {PAY_METHODS[p.method]} {p.reference && <span className="text-muted">· {p.reference}</span>} {p.kind === 'refund' && <Badge tone="rose">refund</Badge>}</span><span className="flex items-center gap-2"><span className="num">{p.kind === 'refund' ? '−' : ''}{money(p.amount)}</span>{can('billing.correct') && <><button onClick={() => setEditPay(p)} aria-label="Edit payment" className="p-1 text-muted hover:text-ink"><Edit3 className="size-3.5" /></button><button onClick={() => setDelTarget(p)} aria-label="Delete payment" className="p-1 text-muted hover:text-rose"><Trash2 className="size-3.5" /></button></>}</span></div>)}
            </div>
          )}
          <div className="mt-10 text-center text-xs text-muted">{String(cfg('billing', 'invoice_footer') ?? '')}</div>
        </Card>
      </motion.div>

      <UpiQrModal open={qr} onClose={() => setQr(false)} amount={inv.balance} invoiceNo={inv.number} phone={patient?.phone} patientName={patient?.first_name} />
      {editPay && <EditPaymentModal key={editPay.id} payment={editPay} onClose={() => setEditPay(null)} />}
      {delTarget && <DeleteRecordModal key={delTarget === 'invoice' ? inv.id : delTarget.id}
        title={delTarget === 'invoice' ? `Delete invoice ${inv.number}?` : 'Delete this payment?'}
        body={delTarget === 'invoice'
          ? `The invoice and its ${payments.length} payment(s) (${money(inv.paid)}) leave the billing views and the patient's dues. Nothing is erased: the audit log keeps a full copy and who deleted it.`
          : `${money(delTarget.amount)} is taken off this invoice, so its balance goes back up. Nothing is erased: the audit log keeps a copy.`}
        onClose={() => setDelTarget(null)}
        onConfirm={async (reason) => {
          if (delTarget === 'invoice') { await db.fn.call('soft_delete_invoice', { p_invoice_id: inv.id, p_reason: reason }); toast.success('Invoice deleted'); nav('/app/billing', { replace: true }) }
          else { await db.fn.call('soft_delete_payment', { p_payment_id: delTarget.id, p_reason: reason }); toast.success('Payment deleted') }
        }} />}
      <Modal open={!!payOpen} onClose={() => setPayOpen(null)} size="sm" title={payOpen === 'refund' ? 'Record refund' : 'Record payment'} subtitle={`${inv.number} · balance ${money(inv.balance)}`}
        footer={<><Button variant="ghost" onClick={() => setPayOpen(null)}>Cancel</Button><Button variant={payOpen === 'refund' ? 'danger' : 'primary'} onClick={() => void record()}>Save</Button></>}>
        <div className="space-y-3">
          <div><Label>Amount</Label><Input type="number" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: Number(e.target.value) || 0 })} autoFocus /></div>
          <div><Label>Method</Label><Select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value as PayMethod })} options={(cfg<string[]>('billing', 'methods') ?? ['cash', 'upi', 'card']).map((m) => ({ value: m, label: PAY_METHODS[m] }))} /></div>
          <div><Label>Reference / UTR</Label><Input value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} /></div>
        </div>
      </Modal>
    </div>
  )
}
