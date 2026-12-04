/* Billing desk: today's finished visits that have no bill yet. A doctor presses "Complete" in the queue and the
   visit lands here for whoever collects payments (billing.manage), so nobody depends on a toast to remember. */
import { endOfDay, format, startOfDay } from 'date-fns'
import { useNavigate } from 'react-router-dom'
import { ReceiptIndianRupee } from 'lucide-react'
import { useTenant } from '@/app/tenant'
import { useIndex, useList } from '@/lib/hooks'
import { fmtTime, fullName } from '@/lib/utils'
import { Avatar, Button, Card } from '@/components/ui/core'

export function useReadyToBill(enabled = true) {
  const now = new Date()
  const appts = useList('appointments', { filters: [{ column: 'status', op: 'eq', value: 'completed' },
    { column: 'starts_at', op: 'gte', value: startOfDay(now).toISOString() }, { column: 'starts_at', op: 'lte', value: endOfDay(now).toISOString() }], order: [{ column: 'starts_at' }] }, { scope: 'clinic', enabled }).rows
  const ids = [...new Set(appts.map((a) => a.patient_id))]
  // a visit counts as billed once its patient has any bill dated today (drafts included, void excluded)
  const bills = useList('invoices', { filters: [{ column: 'patient_id', op: 'in', value: ids }, { column: 'issued_on', op: 'eq', value: format(now, 'yyyy-MM-dd') }] }, { enabled: enabled && ids.length > 0 }).rows
  const billed = new Set(bills.filter((b) => b.status !== 'void').map((b) => b.patient_id))
  const seen = new Set<string>()
  return appts.filter((a) => !billed.has(a.patient_id) && !seen.has(a.patient_id) && seen.add(a.patient_id))
}

export function ReadyToBill() {
  const nav = useNavigate()
  const { can, members } = useTenant()
  const list = useReadyToBill(can('billing.manage'))
  const ids = list.map((a) => a.patient_id)
  const P = useIndex(useList('patients', { filters: [{ column: 'id', op: 'in', value: ids }] }, { enabled: ids.length > 0 }).rows)
  const M = useIndex(members)
  if (!can('billing.manage') || list.length === 0) return null
  return (
    <Card tint="olive" className="mb-3 p-4">
      <div className="flex items-center gap-2 text-sm font-medium"><ReceiptIndianRupee className="size-4" />{list.length} finished visit{list.length === 1 ? '' : 's'} waiting for a bill</div>
      <p className="mb-2 text-xs text-muted">Sent here when the doctor completes the visit in the queue.</p>
      <div className="divide-y divide-[rgb(var(--line)/0.07)]">{list.map((a) => (
        <div key={a.id} className="flex items-center gap-3 py-2 text-sm">
          <Avatar name={fullName(P[a.patient_id])} size={30} />
          <span className="min-w-0 flex-1"><span className="block truncate">{fullName(P[a.patient_id]) || '…'}</span><span className="block truncate text-xs text-muted">{fmtTime(a.starts_at)} · {M[a.doctor_id]?.full_name ?? ''}</span></span>
          <Button size="sm" variant="primary" className="shrink-0" onClick={() => nav(`/app/billing/new?patient=${a.patient_id}&appointment=${a.id}`)}>Bill</Button>
        </div>
      ))}</div>
    </Card>
  )
}
