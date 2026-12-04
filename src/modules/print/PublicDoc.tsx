/* Patient-facing link sent on WhatsApp: /d/:kind/:token  (no login). */
import { useEffect, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { Printer, Wallet } from 'lucide-react'
import { db } from '@/data'
import { Button } from '@/components/ui/core'
import { LogoMark } from '@/components/ui/Logo'
import type { Invoice } from '@/data/types'
import { upiLink, upiNote } from '@/lib/upi'
import { DocumentView, type DocBundle } from './Documents'
import { PaperStage, printWhenReady } from './PaperStage'
import { PayOnlineButton } from '@/components/PayOnline'

export default function PublicDoc() {
  const { kind, token } = useParams<{ kind: 'rx' | 'invoice'; token: string }>()
  const [b, setB] = useState<DocBundle | null>(null)
  const [q] = useSearchParams()
  const [state, setState] = useState<'loading' | 'ok' | 'missing'>('loading')
  useEffect(() => {
    void db.fn.call<DocBundle | null>('public_document', { kind, token }).then((r) => { setB(r); setState(r ? 'ok' : 'missing') }).catch(() => setState('missing'))
  }, [kind, token])
  useEffect(() => { if (b) document.title = `${b.kind === 'rx' ? 'Prescription' : (b.doc as Invoice).number} — ${b.org.name}` }, [b])

  const inv = b?.kind === 'invoice' ? (b.doc as Invoice) : null
  const upi = String(b?.billing?.upi_id ?? '')
  if (state === 'missing') return <div className="grid min-h-dvh place-items-center p-6 text-center"><div><LogoMark size={44} /><div className="mt-4 text-lg font-medium">This link is no longer valid</div><p className="mt-1 text-sm text-muted">Please ask the clinic to send it again.</p></div></div>
  return (
    <PaperStage toolbar={<>
      <div className="mr-auto truncate text-sm font-medium">{b?.org.name ?? ' '}</div>
      {inv && upi && inv.balance > 0 && inv.status !== 'void' && <a href={upiLink({ vpa: upi, name: b!.org.name, amount: inv.balance, note: upiNote(String(b?.billing?.upi_note ?? ''), { patient: b?.patient?.first_name, invoice: inv.number, clinic: b?.org.name }) })}><Button size="sm" icon={<Wallet className="size-4" />}>Pay ₹{inv.balance.toLocaleString('en-IN')} by UPI</Button></a>}
      {inv && b?.pay_online && inv.balance > 0 && ['issued', 'partial'].includes(inv.status) && !q.get('paid') && <PayOnlineButton token={token!} amount={inv.balance} />}
      <Button size="sm" variant="primary" icon={<Printer className="size-4" />} disabled={!b} onClick={() => void printWhenReady()}>Download PDF</Button>
    </>}>
      {q.get('paid') && <div className="no-print mx-auto mb-3 max-w-[210mm] rounded-2xl bg-mint/15 px-4 py-3 text-center text-sm text-ink">Thank you! Your payment is being confirmed. The bill updates in a minute.</div>}
      {b ? <DocumentView b={b} /> : <div className="a4"><div className="shimmer m-[14mm] h-[60mm] rounded" /></div>}
    </PaperStage>
  )
}
