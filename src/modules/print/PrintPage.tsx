/* Staff print view: /app/print/:kind/:id  — A4 sheet without the app chrome. */
import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Copy, MessageCircle, Printer, Send } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import { useTenant } from '@/app/tenant'
import { Button } from '@/components/ui/core'
import { Menu } from '@/components/ui/overlay'
import { fmtDate, money } from '@/lib/utils'
import { useList } from '@/lib/hooks'
import { couponStatus, offerText } from '@/modules/coupons/lib'
import type { Coupon, Invoice, Prescription } from '@/data/types'
import { DocumentView, type DocBundle } from './Documents'
import { PaperStage, printWhenReady } from './PaperStage'
import { docUrl, openWhatsApp, sendViaProvider } from './share'
import { rxCaption, sendRxPdf } from './sendPdf'

const giftText = (coupon?: Coupon | null) => coupon ? `\n\n🎁 ${offerText(coupon)}${coupon.kind === 'free_service' ? '' : ' on your next visit'} with code *${coupon.code}*${coupon.valid_to ? ` (valid till ${fmtDate(coupon.valid_to, 'd MMM')})` : ''}. ${coupon.title}` : ''

export function shareText(b: DocBundle, url: string, coupon?: Coupon | null) {
  const name = b.patient?.first_name ?? ''
  const gift = giftText(coupon)
  if (b.kind === 'rx') return `Hi ${name}, here is your prescription from ${b.doctor?.full_name ?? b.org.name}:\n${url}\n\nGet well soon 🙏 — ${b.org.name}${gift}`
  const inv = b.doc as Invoice
  return `Hi ${name}, here is your invoice ${inv.number} from ${b.org.name} for ${money(inv.total)}${inv.balance > 0 ? ` (balance ${money(inv.balance)})` : ''}:\n${url}\n\nThank you for choosing us 😊${gift}`
}

export default function PrintPage() {
  const { kind, id } = useParams<{ kind: 'rx' | 'invoice'; id: string }>()
  const [sp] = useSearchParams()
  const nav = useNavigate()
  const { org, can } = useTenant()
  const [b, setB] = useState<DocBundle | null>(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const row = (await db.table(kind === 'rx' ? 'prescriptions' : 'invoices').get(id!)) as Prescription | Invoice | null
        if (!row) throw new Error('Document not found')
        const bundle = await db.fn.call<DocBundle>('public_document', { kind, token: row.share_token ?? row.id })
        if (!alive) return
        if (!bundle) throw new Error('Document not found')
        setB(bundle)
        if (sp.get('print') === '1') void printWhenReady()
      } catch (e) { setErr((e as Error).message) }
    })()
    return () => { alive = false }
  }, [kind, id, sp])

  const { has } = useTenant()
  const coupons = useList('coupons', { filters: [{ column: 'attach_to_messages', op: 'eq', value: true }, { column: 'is_active', op: 'eq', value: true }] }, { enabled: has('coupons') }).rows
  const coupon = b?.patient ? coupons.find((c) => couponStatus(c).label === 'Live' && (!c.patient_ids?.length || c.patient_ids.includes(b.patient!.id))) ?? null : null
  const url = b ? docUrl(org, b.kind, (b.doc as Prescription).share_token ?? b.doc.id) : ''
  const title = b ? (b.kind === 'rx' ? `Prescription · ${b.patient?.first_name ?? ''}` : (b.doc as Invoice).number) : 'Loading…'
  useEffect(() => { const t = document.title; if (b) document.title = `${title} — ${b.org.name}`; return () => { document.title = t } }, [b, title])

  return (
    <PaperStage toolbar={<>
      <button onClick={() => (history.length > 1 ? nav(-1) : nav('/app'))} className="mr-auto flex items-center gap-1.5 text-sm text-muted hover:text-ink"><ArrowLeft className="size-4" />Back</button>
      {b && can('comms.send') && b.patient && (
        <Menu trigger={<Button size="sm" icon={<MessageCircle className="size-4" />}>WhatsApp</Button>} items={[
          { label: 'Open WhatsApp with message', icon: <MessageCircle />, onClick: () => openWhatsApp(b.patient!.phone, shareText(b, url, coupon)) },
          ...(b.kind === 'rx' ? [{ label: 'Send PDF on WhatsApp (API)', icon: <Send />, onClick: () => void sendRxPdf({ rxId: b.doc.id, patient: b.patient!, caption: rxCaption({ patient: b.patient!.first_name, from: b.doctor?.full_name, clinic: b.org.name, followUp: (b.doc as Prescription).follow_up_on ? fmtDate((b.doc as Prescription).follow_up_on) : null, extra: giftText(coupon) }) }) }] : []),
          { label: b.kind === 'rx' ? 'Send link instead (API)' : 'Send automatically (API)', icon: <Send />, onClick: () => void sendViaProvider({ patient_id: b.patient!.id, to: b.patient!.phone, body: shareText(b, url, coupon), kind: b.kind === 'rx' ? 'prescription' : 'invoice', link: url }) },
          'divider',
          { label: 'Copy patient link', icon: <Copy />, onClick: () => void navigator.clipboard.writeText(url).then(() => toast.success('Link copied')) },
        ]} />
      )}
      <Button size="sm" variant="primary" icon={<Printer className="size-4" />} disabled={!b} onClick={() => void printWhenReady()}>Print / Save PDF</Button>
    </>}>
      {err ? <div className="a4 grid place-items-center text-sm">{err}</div> : b ? <DocumentView b={b} /> : <div className="a4"><div className="shimmer m-[14mm] h-[60mm] rounded" /></div>}
    </PaperStage>
  )
}
