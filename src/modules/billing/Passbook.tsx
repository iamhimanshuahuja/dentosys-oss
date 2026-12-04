/* Passbook: one patient's running account (bills, payments, advances, refunds). Used on the patient record and under Billing.
   Staff only: shown only when the clinic has switched the passbook on (Settings → Billing). */
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BookOpen, CheckCircle2 } from 'lucide-react'
import { useTenant } from '@/app/tenant'
import { useList } from '@/lib/hooks'
import { fmtDate, money } from '@/lib/utils'
import { Badge, Button, Card, CardHeader, EmptyState } from '@/components/ui/core'
import type { Patient } from '@/data/types'
import { buildPassbook, passbookTotals, type PassbookRow } from './ledger'
import { SettleModal } from './Settle'

const TONE: Record<PassbookRow['kind'], 'neutral' | 'sky' | 'mint' | 'rose'> = { bill: 'neutral', payment: 'mint', advance: 'sky', refund: 'rose' }
const LABEL: Record<PassbookRow['kind'], string> = { bill: 'Bill', payment: 'Payment', advance: 'Advance', refund: 'Refund' }

export function PassbookPanel({ patient }: { patient: Patient }) {
  const nav = useNavigate()
  const { can } = useTenant()
  const [settle, setSettle] = useState(false)
  const invoices = useList('invoices', { filters: [{ column: 'patient_id', op: 'eq', value: patient.id }], order: [{ column: 'issued_on', ascending: true }] }, { enabled: !!patient.id }).rows
  const payments = useList('payments', { filters: [{ column: 'patient_id', op: 'eq', value: patient.id }], order: [{ column: 'received_on', ascending: true }] }, { enabled: !!patient.id }).rows
  const rows = useMemo(() => buildPassbook(invoices, payments), [invoices, payments])
  const t = passbookTotals(rows)
  const owes = t.balance > 0.004

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Card tint="olive" className="p-4"><div className="text-xs text-ink-2">Billed</div><div className="mt-1 text-xl font-medium num">{money(t.billed)}</div></Card>
        <Card tint="blue" className="p-4"><div className="text-xs text-ink-2">Received</div><div className="mt-1 text-xl font-medium num">{money(t.credits)}</div></Card>
        <Card tint={owes ? 'clay' : 'olive'} className="flex items-end justify-between gap-3 p-4">
          <div><div className="text-xs text-ink-2">{owes ? 'Still due' : t.balance < -0.004 ? 'Credit on account' : 'Settled'}</div><div className="mt-1 text-xl font-medium num">{money(Math.abs(t.balance))}</div></div>
          {owes && can('billing.manage') && <Button size="sm" variant="primary" onClick={() => setSettle(true)}>Clear dues</Button>}
        </Card>
      </div>

      <Card className="overflow-hidden">
        <CardHeader title="Passbook" subtitle="Oldest first. Balance = what the patient still owes." action={can('billing.manage') && !owes ? undefined : undefined} />
        {rows.length === 0 ? <EmptyState icon={<BookOpen />} title="No bills or payments yet" /> : (
          <div className="mt-2 overflow-x-auto px-2 pb-2">
            <table className="w-full min-w-[560px] text-sm">
              <thead><tr className="border-b hairline text-left text-xs text-muted">
                <th className="px-3 py-2.5 font-medium">Date</th><th className="px-3 font-medium">Details</th><th className="px-3 font-medium">Type</th>
                <th className="px-3 text-right font-medium">Debit</th><th className="px-3 text-right font-medium">Credit</th><th className="px-3 text-right font-medium">Balance</th>
              </tr></thead>
              <tbody className="divide-y divide-[rgb(var(--line)/0.07)]">
                {rows.map((r) => (
                  <tr key={r.id} className={r.invoice_id ? 'cursor-pointer hover:bg-[rgb(var(--line)/0.035)]' : ''} onClick={() => r.invoice_id && r.kind === 'bill' && nav(`/app/billing/${r.invoice_id}`)}>
                    <td className="whitespace-nowrap px-3 py-2.5 text-ink-2">{fmtDate(r.at)}</td>
                    <td className="px-3 py-2.5">{r.title}</td>
                    <td className="px-3"><Badge tone={TONE[r.kind]}>{LABEL[r.kind]}</Badge></td>
                    <td className="px-3 text-right num">{r.debit ? money(r.debit) : ''}</td>
                    <td className="px-3 text-right num text-mint">{r.credit ? money(r.credit) : ''}</td>
                    <td className={`px-3 text-right num font-medium ${r.balance > 0.004 ? 'text-clay' : ''}`}>{money(Math.abs(r.balance))}{r.balance < -0.004 ? ' cr' : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > 0 && !owes && <div className="flex items-center gap-2 border-t hairline px-5 py-3 text-sm text-mint"><CheckCircle2 className="size-4" />All bills are paid.</div>}
      </Card>

      {settle && <SettleModal patient={patient} onClose={() => setSettle(false)} />}
    </div>
  )
}
