import { Link } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { Copy, Download, MessageCircle, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { useTenant } from '@/app/tenant'
import { Button } from '@/components/ui/core'
import { Modal } from '@/components/ui/overlay'
import { Input, Label } from '@/components/ui/form'
import { useQR } from '@/components/QRCode'
import { upiLink, upiNote } from '@/lib/upi'
import { money } from '@/lib/utils'
import { openWhatsApp } from '@/modules/print/share'

/** UPI QR for any amount. The UPI ID comes from Settings → Features → Invoices & payments. */
export function UpiQrModal({ open, onClose, amount: initial = 0, invoiceNo = '', phone, patientName }: { open: boolean; onClose: () => void; amount?: number; invoiceNo?: string; phone?: string | null; patientName?: string }) {
  const { org, cfg, can } = useTenant()
  const vpa = String(cfg('billing', 'upi_id') ?? '')
  const [amount, setAmount] = useState(initial)
  const tpl = String(cfg('billing', 'upi_note') ?? '')
  const defaultNote = upiNote(tpl, { patient: patientName, invoice: invoiceNo, clinic: org?.name })
  const [memo, setMemo] = useState(defaultNote)
  useEffect(() => { if (open) { setAmount(initial); setMemo(defaultNote) } }, [open, initial, defaultNote])
  const link = vpa ? upiLink({ vpa, name: org?.name, amount, note: memo }) : ''
  const png = useQR(link || 'upi://pay', 640)
  return (
    <Modal open={open} onClose={onClose} size="sm" title="UPI payment QR" subtitle={vpa ? `Paid straight to ${vpa}` : undefined}>
      {!vpa ? (
        <div className="space-y-3 text-sm text-ink-2">
          <p>Add your clinic's UPI ID first, and every invoice will carry a scan-to-pay QR with the exact amount.</p>
          {can('settings.manage') && <Link to="/app/settings/features#billing"><Button variant="primary" icon={<Wallet className="size-4" />}>Add UPI ID in Settings</Button></Link>}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div><Label>Amount (₹)</Label><Input type="number" min={0} value={amount || ''} onChange={(e) => setAmount(Number(e.target.value) || 0)} autoFocus /></div>
            <div><Label>Note</Label><Input value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="Payment for …" maxLength={50} /></div>
          </div>
          <div className="grid place-items-center rounded-2xl bg-white p-4 text-[#111]">
            {png && <img src={png} alt="UPI QR code" className="size-56" />}
            <div className="mt-2 text-lg font-semibold">{amount > 0 ? `Pay ${money(amount)}` : 'Scan to pay'}</div>
            <div className="text-xs text-black/60">{org?.name} · {vpa}</div>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href={png} download={`upi-${amount || 'qr'}.png`}><Button size="sm" icon={<Download className="size-4" />}>Download</Button></a>
            <Button size="sm" icon={<Copy className="size-4" />} onClick={() => void navigator.clipboard.writeText(link).then(() => toast.success('UPI link copied'))}>Copy link</Button>
            {phone && <Button size="sm" variant="primary" icon={<MessageCircle className="size-4" />} onClick={() => openWhatsApp(phone, `Hi ${patientName ?? ''}, please pay ${money(amount)} to ${org?.name} via UPI.\nUPI ID: ${vpa}\nOr tap: ${link}`)}>Send on WhatsApp</Button>}
          </div>
        </div>
      )}
    </Modal>
  )
}
