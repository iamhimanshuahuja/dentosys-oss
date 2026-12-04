/* Reports → Daily summary: what happened on a day (or over a week / month / custom range):
   money collected by mode, refunds, bills raised and still due, visits (walk-ins, completed, cancelled, no-show),
   new patients, prescriptions and expenses. Defaults to today. */
import { useMemo, useState } from 'react'
import { addDays, addMonths, addWeeks, endOfMonth, endOfWeek, format, parseISO, startOfDay, startOfMonth, startOfWeek } from 'date-fns'
import { ChevronLeft, ChevronRight, Download } from 'lucide-react'
import { useTenant } from '@/app/tenant'
import { useIndex, useList } from '@/lib/hooks'
import { downloadCsv, groupBy, money, sum } from '@/lib/utils'
import { Button, Card, CardHeader, EmptyState, Stagger, Stat } from '@/components/ui/core'
import { Tabs } from '@/components/ui/overlay'
import { HBar } from '@/components/ui/charts'
import { Input } from '@/components/ui/form'

type Mode = 'day' | 'week' | 'month' | 'custom'
const METHOD_LABEL: Record<string, string> = { cash: 'Cash', upi: 'UPI', card: 'Card', bank: 'Bank transfer', cheque: 'Cheque', wallet: 'Wallet', insurance: 'Insurance', online: 'Online link' }
const METHOD_COLOR: Record<string, string> = { cash: '#D2F26B', upi: '#8DB0E3', card: '#B9A3F7', bank: '#7FE3C3', cheque: '#E9D8A6', wallet: '#F59E86', insurance: '#A7D7F2', online: '#F4848C' }
const today = () => format(new Date(), 'yyyy-MM-dd')
const paidAt = (p: { created_at?: string | null; received_on: string }) => new Date(p.created_at ?? p.received_on)

export function DailySummary() {
  const { can, has, membership } = useTenant()
  const fin = can('reports.financial')
  // a doctor without the whole-clinic calendar sees their own day: their visits, their patients' prescriptions
  const mine = !can('appointments.view_all') && !!membership?.is_clinician
  const own = mine && membership ? [{ column: 'doctor_id', op: 'eq' as const, value: membership.id }] : []
  const [mode, setMode] = useState<Mode>('day')
  const [anchor, setAnchor] = useState(today())
  const [customFrom, setCustomFrom] = useState(today())
  const [customTo, setCustomTo] = useState(today())

  const range = useMemo(() => {
    const a = parseISO(anchor)
    if (mode === 'day') return { from: a, to: a }
    if (mode === 'week') return { from: startOfWeek(a, { weekStartsOn: 1 }), to: endOfWeek(a, { weekStartsOn: 1 }) }
    if (mode === 'month') return { from: startOfMonth(a), to: endOfMonth(a) }
    const f = parseISO(customFrom), t = parseISO(customTo)
    return f <= t ? { from: f, to: t } : { from: t, to: f }
  }, [mode, anchor, customFrom, customTo])

  const fromDay = format(range.from, 'yyyy-MM-dd')
  const toDay = format(range.to, 'yyyy-MM-dd')
  // Timestamps are compared as [start of first day, start of day after last day).
  const fromTs = startOfDay(range.from).toISOString()
  const toTs = addDays(startOfDay(range.to), 1).toISOString()
  const createdRange = [{ column: 'created_at', op: 'gte' as const, value: fromTs }, { column: 'created_at', op: 'lt' as const, value: toTs }]

  const payments = useList('payments', { filters: [{ column: 'received_on', op: 'gte', value: fromDay }, { column: 'received_on', op: 'lte', value: toDay }] }, { scope: 'clinic', enabled: fin }).rows
  const invoices = useList('invoices', { filters: [{ column: 'issued_on', op: 'gte', value: fromDay }, { column: 'issued_on', op: 'lte', value: toDay }] }, { scope: 'clinic' }).rows
  const appts = useList('appointments', { filters: [{ column: 'starts_at', op: 'gte', value: fromTs }, { column: 'starts_at', op: 'lt', value: toTs }, ...own] }, { scope: 'clinic' }).rows
  const newPatients = useList('patients', { filters: createdRange }, { scope: 'clinic' }).rows
  const rxs = useList('prescriptions', { filters: [...createdRange, ...own] }, { scope: 'clinic' }).rows
  const expenses = useList('expenses', { filters: [{ column: 'spent_on', op: 'gte', value: fromDay }, { column: 'spent_on', op: 'lte', value: toDay }] }, { scope: 'clinic', enabled: fin && has('expenses') }).rows

  const patientIds = useMemo(() => [...new Set(payments.map((p) => p.patient_id))], [payments])
  const names = useIndex(useList('patients', { filters: [{ column: 'id', op: 'in', value: patientIds }] }, { enabled: patientIds.length > 0 && fin }).rows)
  const invoiceNo = useIndex(invoices)

  // Money
  const received = payments.filter((p) => p.kind !== 'refund')
  const refunds = payments.filter((p) => p.kind === 'refund')
  const collected = sum(received.map((p) => p.amount))
  const refunded = sum(refunds.map((p) => p.amount))
  const byMethod = Object.entries(groupBy(received, (p) => p.method)).map(([k, l]) => ({ key: k, label: METHOD_LABEL[k] ?? k, value: sum(l.map((p) => p.amount)), count: l.length, color: METHOD_COLOR[k] ?? '#C8CFC9' })).sort((a, b) => b.value - a.value)
  const billable = invoices.filter((i) => i.status !== 'void' && i.status !== 'draft')
  const billed = sum(invoices.filter((i) => i.status !== 'void').map((i) => i.total))
  const due = sum(billable.map((i) => i.balance))
  const spent = sum(expenses.filter((e) => e.status !== 'rejected').map((e) => e.amount))
  const net = collected - refunded - spent

  // Visits
  const walkIns = appts.filter((a) => a.source === 'walk_in' && a.status !== 'cancelled').length
  const completed = appts.filter((a) => a.status === 'completed').length
  const cancelled = appts.filter((a) => a.status === 'cancelled').length
  const noShow = appts.filter((a) => a.status === 'no_show').length
  const pending = appts.filter((a) => a.status === 'requested').length
  const booked = appts.filter((a) => a.status !== 'cancelled').length

  const rangeLabel = mode === 'day' ? format(range.from, 'EEE, d MMM yyyy')
    : mode === 'custom' ? `${format(range.from, 'd MMM yyyy')} – ${format(range.to, 'd MMM yyyy')}`
    : mode === 'week' ? `${format(range.from, 'd MMM')} – ${format(range.to, 'd MMM yyyy')}`
    : format(range.from, 'MMMM yyyy')
  const step = (dir: 1 | -1) => {
    const a = parseISO(anchor)
    setAnchor(format(mode === 'day' ? addDays(a, dir) : mode === 'week' ? addWeeks(a, dir) : addMonths(a, dir), 'yyyy-MM-dd'))
  }
  const isToday = fromDay === today() && toDay === today()

  const exportCsv = () => downloadCsv(`dentosys-payments-${fromDay}-to-${toDay}`, received.map((p) => ({
    date: p.received_on, time: format(paidAt(p), 'HH:mm'), patient: names[p.patient_id]?.first_name ? `${names[p.patient_id].first_name} ${names[p.patient_id].last_name ?? ''}`.trim() : '',
    invoice: p.invoice_id ? invoiceNo[p.invoice_id]?.number ?? '' : '', method: METHOD_LABEL[p.method] ?? p.method, amount: p.amount,
  })))

  return (
    <div className="space-y-3">
      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-3">
          <Tabs id="daily-mode" size="sm" value={mode} onChange={(v) => setMode(v)} items={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }, { value: 'custom', label: 'Custom' }]} />
          {mode !== 'custom' ? (
            <div className="flex items-center gap-1.5">
              <Button size="sm" variant="ghost" aria-label="Previous" icon={<ChevronLeft className="size-4" />} onClick={() => step(-1)} />
              <Input type="date" value={anchor} onChange={(e) => e.target.value && setAnchor(e.target.value)} className="!w-auto" />
              <Button size="sm" variant="ghost" aria-label="Next" icon={<ChevronRight className="size-4" />} onClick={() => step(1)} />
              {!isToday && <Button size="sm" variant="ghost" onClick={() => setAnchor(today())}>Today</Button>}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              <Input type="date" value={customFrom} onChange={(e) => e.target.value && setCustomFrom(e.target.value)} className="!w-auto" aria-label="From" />
              <span className="text-muted">to</span>
              <Input type="date" value={customTo} onChange={(e) => e.target.value && setCustomTo(e.target.value)} className="!w-auto" aria-label="To" />
            </div>
          )}
          <div className="text-sm text-ink-2">{rangeLabel}</div>
          <div className="ml-auto">
            {fin && <Button size="sm" variant="ghost" icon={<Download className="size-4" />} onClick={exportCsv} disabled={!received.length}>Export payments</Button>}
          </div>
        </div>
      </Card>

      {fin && (
        <Stagger className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Card tint="blue" className="p-5"><Stat label="Collected" value={money(collected)} hint={`${received.length} payment${received.length === 1 ? '' : 's'}`} /></Card>
          <Card tint="olive" className="p-5"><Stat label="Net cash" value={money(net)} hint={`after ${money(refunded)} refunds & ${money(spent)} expenses`} /></Card>
          <Card className="p-5"><Stat label="Billed" value={money(billed)} hint={`${invoices.filter((i) => i.status !== 'void').length} bills raised`} /></Card>
          <Card tint="clay" className="p-5"><Stat label="Total due" value={money(due)} hint="unpaid on these bills" /></Card>
        </Stagger>
      )}

      <Stagger className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-5"><Stat label={mine ? 'My visits booked' : 'Visits booked'} value={booked} hint={pending ? `${pending} request${pending === 1 ? '' : 's'} waiting` : 'excl. cancelled'} /></Card>
        <Card className="p-5"><Stat label="Walk-ins" value={walkIns} hint="came in without booking" /></Card>
        <Card className="p-5"><Stat label="Completed" value={completed} hint={`${noShow} no-show`} /></Card>
        <Card className="p-5"><Stat label="Cancelled" value={cancelled} hint="appointments" /></Card>
        <Card className="p-5"><Stat label="New patients" value={newPatients.length} hint="registered" /></Card>
        <Card className="p-5"><Stat label={mine ? 'My prescriptions' : 'Prescriptions'} value={rxs.length} hint="written" /></Card>
        {fin && <Card className="p-5"><Stat label="Refunds" value={money(refunded)} hint={`${refunds.length} refund${refunds.length === 1 ? '' : 's'}`} /></Card>}
        {fin && has('expenses') && <Card className="p-5"><Stat label="Expenses" value={money(spent)} hint="excl. rejected" /></Card>}
      </Stagger>

      {fin && (
        <div className="grid gap-3 lg:grid-cols-2">
          <Card className="pb-4">
            <CardHeader title="Collected by mode" />
            <div className="px-5 pt-3">
              {byMethod.length === 0 && <EmptyState title="No payments in this period" />}
              {byMethod.map((m) => <HBar key={m.key} label={m.label} sub={`${m.count} payment${m.count === 1 ? '' : 's'}`} value={m.value} max={byMethod[0]?.value ?? 1} color={m.color} right={money(m.value)} />)}
            </div>
          </Card>
          <Card className="overflow-hidden">
            <CardHeader title="Payments" subtitle="Newest first" />
            {received.length === 0 ? <div className="px-5 pb-5 pt-3"><EmptyState title="No payments in this period" /></div> : (
              <div className="max-h-[420px] overflow-auto">
                <table className="mt-3 w-full text-sm">
                  <thead><tr className="border-b hairline text-left text-xs text-muted"><th className="px-5 py-2">Time</th><th>Patient</th><th>Mode</th><th className="px-5 text-right">Amount</th></tr></thead>
                  <tbody>{[...received].sort((a, b) => paidAt(b).getTime() - paidAt(a).getTime()).map((p) => (
                    <tr key={p.id} className="border-b hairline last:border-0">
                      <td className="px-5 py-2 num text-ink-2">{fromDay !== toDay ? format(parseISO(p.received_on), 'd MMM ') : ''}{format(paidAt(p), 'h:mm a')}</td>
                      <td>{names[p.patient_id] ? `${names[p.patient_id].first_name} ${names[p.patient_id].last_name ?? ''}`.trim() : '—'}{p.invoice_id && invoiceNo[p.invoice_id] && <div className="text-xs text-muted">{invoiceNo[p.invoice_id].number}</div>}</td>
                      <td>{METHOD_LABEL[p.method] ?? p.method}</td>
                      <td className="px-5 text-right num">{money(p.amount)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  )
}
