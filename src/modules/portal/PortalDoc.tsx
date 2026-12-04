/* Patient portal document view: /portal/doc/:kind/:id — the clinic's A4 invoice / prescription, printable and saveable as PDF. */
import { useEffect, useState } from 'react'
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Printer, Wallet } from 'lucide-react'
import { db } from '@/data'
import { useSession } from '@/app/session'
import { Button } from '@/components/ui/core'
import { upiLink, upiNote } from '@/lib/upi'
import type { Invoice, Prescription } from '@/data/types'
import { DocumentView, type DocBundle } from '@/modules/print/Documents'
import { PaperStage, printWhenReady } from '@/modules/print/PaperStage'
import { PayOnlineButton } from '@/components/PayOnline'

export default function PortalDoc() {
  const { kind, id } = useParams<{ kind: 'rx' | 'invoice'; id: string }>()
  const [sp] = useSearchParams()
  const nav = useNavigate()
  const { session, loading } = useSession()
  const [b, setB] = useState<DocBundle | null>(null)
  const [err, setErr] = useState('')
  const back = kind === 'rx' ? '/portal/prescriptions' : '/portal/invoices'

  useEffect(() => {
    if (!session) return
    let alive = true
    void (async () => {
      try {
        // RLS only returns the row if it belongs to one of this login's patient records
        const row = (await db.table(kind === 'rx' ? 'prescriptions' : 'invoices').get(id!)) as Prescription | Invoice | null
        if (!row) throw new Error('Document not found')
        const bundle = await db.fn.call<DocBundle>('public_document', { kind, token: row.share_token ?? row.id })
        if (!alive) return
        if (!bundle) throw new Error('Document not found')
        setB(bundle)
        if (sp.get('print') === '1') void printWhenReady()
      } catch (e) { if (alive) setErr((e as Error).message) }
    })()
    return () => { alive = false }
  }, [session, kind, id, sp])

  useEffect(() => {
    if (!b) return
    const t = document.title
    document.title = `${b.kind === 'rx' ? 'Prescription' : (b.doc as Invoice).number} — ${b.org.name}`
    return () => { document.title = t }
  }, [b])

  if (loading) return null
  if (!session) return <Navigate to="/app/login" replace />

  const inv = b?.kind === 'invoice' ? (b.doc as Invoice) : null
  const upi = String(b?.billing?.upi_id ?? '')
  return (
    <PaperStage toolbar={<>
      <button onClick={() => nav(back)} className="mr-auto flex items-center gap-1.5 text-sm text-muted hover:text-ink"><ArrowLeft className="size-4" />Back</button>
      {inv && upi && inv.balance > 0 && inv.status !== 'void' && <a href={upiLink({ vpa: upi, name: b!.org.name, amount: inv.balance, note: upiNote(String(b?.billing?.upi_note ?? ''), { patient: b?.patient?.first_name, invoice: inv.number, clinic: b?.org.name }) })}><Button size="sm" icon={<Wallet className="size-4" />}>Pay ₹{inv.balance.toLocaleString('en-IN')} by UPI</Button></a>}
      {inv?.share_token && b?.pay_online && inv.balance > 0 && ['issued', 'partial'].includes(inv.status) && <PayOnlineButton token={inv.share_token} amount={inv.balance} />}
      <Button size="sm" variant="primary" icon={<Printer className="size-4" />} disabled={!b} onClick={() => void printWhenReady()}>Print / Save PDF</Button>
    </>}>
      {err ? <div className="a4 grid place-items-center text-sm">{err}</div> : b ? <DocumentView b={b} /> : <div className="a4"><div className="shimmer m-[14mm] h-[60mm] rounded" /></div>}
    </PaperStage>
  )
}
