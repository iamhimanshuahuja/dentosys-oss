import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { addDays, addMonths, addQuarters, addYears, endOfDay, format, parseISO, startOfDay, startOfMonth, startOfQuarter, startOfYear, subMonths } from 'date-fns'
import { Download } from 'lucide-react'
import { useTenant } from '@/app/tenant'
import { useIndex, useList } from '@/lib/hooks'
import { downloadCsv, money, sum, groupBy } from '@/lib/utils'
import { differenceInCalendarDays } from 'date-fns'
import { Avatar, Button, Card, CardHeader, PageHeader, Stagger, Stat } from '@/components/ui/core'
import { Tabs } from '@/components/ui/overlay'
import { PeriodPicker, usePeriod } from '@/components/PeriodPicker'
import { AreaChart, BarChart, Donut, HBar } from '@/components/ui/charts'
import { APPT_STATUS } from '@/config/status'
import { DailySummary } from './DailySummary'

type Gran = 'day' | 'month' | 'quarter' | 'year'
type Bucket = { start: Date; end: Date; label: string }
const ISO = 'yyyy-MM-dd'

/** Split [from, to] into chart buckets. Each bucket is clipped to the range, so partial first/last periods are correct. */
function makeBuckets(from: Date, to: Date, g: Gran): Bucket[] {
  const out: Bucket[] = []
  let cur = g === 'day' ? startOfDay(from) : g === 'month' ? startOfMonth(from) : g === 'quarter' ? startOfQuarter(from) : startOfYear(from)
  while (cur <= to && out.length < 1000) {
    const next = g === 'day' ? addDays(cur, 1) : g === 'month' ? addMonths(cur, 1) : g === 'quarter' ? addQuarters(cur, 1) : addYears(cur, 1)
    const end = endOfDay(addDays(next, -1))
    const label = g === 'day' ? format(cur, 'd MMM') : g === 'month' ? format(cur, 'MMM yy') : g === 'quarter' ? `Q${Math.floor(cur.getMonth() / 3) + 1} ${format(cur, 'yy')}` : format(cur, 'yyyy')
    out.push({ start: cur < from ? from : cur, end: end > to ? to : end, label })
    cur = next
  }
  return out
}

const COLORS = ['#D2F26B', '#8DB0E3', '#B9A3F7', '#7FE3C3', '#E9D8A6', '#F59E86', '#F4848C', '#A7D7F2']

export default function Reports() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') ?? 'daily'
  const { can, members, has, org, membership } = useTenant()
  // Period (day / week / month / quarter / year / FY / custom) and chart granularity. Defaults to the current month.
  const period = usePeriod(org?.settings.week_starts_on ?? 1)
  const fromStr = period.range.from, toStr = period.range.to
  const fromD = startOfDay(parseISO(fromStr)), toD = endOfDay(parseISO(toStr))
  const span = differenceInCalendarDays(toD, fromD) + 1
  const [granPick, setGranPick] = useState<'auto' | Gran>('auto')
  const gran: Gran = granPick === 'auto' ? (span <= 62 ? 'day' : span <= 730 ? 'month' : span <= 1826 ? 'quarter' : 'year') : granPick
  const buckets = useMemo(() => makeBuckets(fromD, toD, gran), [fromStr, toStr, gran]) // eslint-disable-line react-hooks/exhaustive-deps
  const nb = buckets.length
  const fin = can('reports.financial')
  // Clinic-wide money (every doctor's billing, revenue by treatment) is for finance roles and owners.
  // Everyone else (e.g. doctors) sees only the bills they made (the database enforces the same rule, migration 0025).
  const allMoney = fin || can('revenue.view')
  const myId = membership?.id ?? ''
  const range = (col: string) => [{ column: col, op: 'gte' as const, value: fromStr }, { column: col, op: 'lte' as const, value: toStr }]
  const tsRange = (col: string) => [{ column: col, op: 'gte' as const, value: fromD.toISOString() }, { column: col, op: 'lte' as const, value: toD.toISOString() }]
  const payments = useList('payments', { filters: range('received_on') }, { scope: 'clinic', enabled: fin }).rows
  const invoicesAll = useList('invoices', { filters: range('issued_on') }, { scope: 'clinic' }).rows
  const invoices = allMoney ? invoicesAll : invoicesAll.filter((i) => i.doctor_id === myId)
  // collections per doctor = money received in this period, on any of their bills (old bills included), net of refunds.
  // That is what commission is paid on. The database only returns payments the user may see (own bills for a doctor).
  const periodPay = useList('payments', { filters: range('received_on') }, { scope: 'clinic', enabled: has('billing') }).rows
  const payInvIds = useMemo(() => [...new Set(periodPay.map((p) => p.invoice_id).filter(Boolean) as string[])], [periodPay])
  const payInv = useIndex(useList('invoices', { filters: [{ column: 'id', op: 'in', value: payInvIds }] }, { enabled: payInvIds.length > 0 }).rows)
  const pay = useIndex(useList('member_pay').rows.map((p) => ({ ...p, id: p.member_id })))
  const items = useList('invoice_items', { filters: [{ column: 'invoice_id', op: 'in', value: invoices.map((i) => i.id) }] }, { enabled: invoices.length > 0 }).rows
  const expenses = useList('expenses', { filters: range('spent_on') }, { scope: 'clinic', enabled: fin && has('expenses') }).rows
  const appts = useList('appointments', { filters: tsRange('starts_at') }, { scope: 'clinic' }).rows
  const patients = useList('patients', { filters: tsRange('created_at') }, { scope: 'clinic' }).rows
  const treatments = useIndex(useList('treatments').rows)
  const M = useIndex(members)

  const labels = buckets.map((b) => b.label)
  const byBucket = <T,>(rows: T[], date: (r: T) => string, val: (r: T) => number) => buckets.map((b) => sum(rows.filter((r) => { const t = parseISO(date(r)); return t >= b.start && t <= b.end }).map(val)))
  const revenue = byBucket(payments, (p) => p.received_on, (p) => (p.kind === 'refund' ? -p.amount : p.amount))
  const billed = byBucket(invoices.filter((i) => i.status !== 'void'), (i) => i.issued_on, (i) => i.total)
  const spend = byBucket(expenses.filter((e) => e.status !== 'rejected'), (e) => e.spent_on, (e) => e.amount)
  const profit = revenue.map((r, i) => r - spend[i])
  const totalRev = sum(revenue), totalExp = sum(spend)

  const byDoctor = useMemo(() => {
    const g = groupBy(invoices.filter((i) => i.status !== 'void' && i.doctor_id), (i) => i.doctor_id!)
    const got: Record<string, number> = {}
    for (const p of periodPay) {
      const d = p.invoice_id ? payInv[p.invoice_id]?.doctor_id : null
      if (!d || (!allMoney && d !== myId)) continue
      got[d] = (got[d] ?? 0) + (p.kind === 'refund' ? -p.amount : p.amount)
    }
    for (const d of Object.keys(got)) if (!g[d]) g[d] = []
    return Object.entries(g).map(([id, list]) => {
      const m = M[id]; const collected = got[id] ?? 0
      return { m, billed: sum(list.map((i) => i.total)), collected, visits: appts.filter((a) => a.doctor_id === id && a.status === 'completed').length, commission: Math.round(collected * (Number(pay[id]?.commission_pct ?? 0) / 100)), pct: Number(pay[id]?.commission_pct ?? 0) }
    }).filter((x) => x.m).sort((a, b) => b.collected - a.collected)
  }, [invoices, appts, M, pay, periodPay, payInv, allMoney, myId])

  const byTreatment = useMemo(() => {
    const g = groupBy(items, (i) => treatments[i.treatment_id ?? '']?.category ?? 'Other')
    return Object.entries(g).map(([k, list]) => ({ label: k, value: sum(list.map((x) => x.amount)), count: list.length })).sort((a, b) => b.value - a.value)
  }, [items, treatments])
  const topTreatments = useMemo(() => {
    const g = groupBy(items, (i) => i.description)
    return Object.entries(g).map(([k, list]) => ({ label: k, value: sum(list.map((x) => x.amount)), count: list.length })).sort((a, b) => b.count - a.count).slice(0, 8)
  }, [items])

  const expByCat = useMemo(() => Object.entries(groupBy(expenses, (e) => e.category)).map(([k, l], i) => ({ label: k, value: sum(l.map((e) => e.amount)), color: COLORS[i % COLORS.length] })).sort((a, b) => b.value - a.value), [expenses])
  const sources = useMemo(() => Object.entries(groupBy(patients, (p) => p.source ?? 'Unknown')).map(([k, l], i) => ({ label: k, value: l.length, color: COLORS[i % COLORS.length] })).sort((a, b) => b.value - a.value), [patients])
  const statusMix = useMemo(() => Object.entries(groupBy(appts.filter((a) => parseISO(a.starts_at) < new Date()), (a) => a.status)).map(([k, l]) => ({ label: APPT_STATUS[k]?.label ?? k, value: l.length, color: APPT_STATUS[k]?.color ?? '#999' })), [appts])
  const noShowRate = appts.length ? Math.round((appts.filter((a) => a.status === 'no_show').length / Math.max(1, appts.filter((a) => parseISO(a.starts_at) < new Date()).length)) * 100) : 0
  const newPerMonth = byBucket(patients, (p) => p.created_at!, () => 1)

  const tabs = [{ value: 'daily', label: 'Daily summary' }, { value: 'overview', label: 'Overview' }, ...(fin ? [{ value: 'finance', label: 'Finance' }] : []), { value: 'doctors', label: 'Doctors' }, { value: 'treatments', label: 'Treatments' }, { value: 'patients', label: 'Patients' }]

  return (
    <div>
      <PageHeader title="Reports" subtitle={tab === 'daily' ? 'Daily summary' : `${period.range.label} · by ${gran}`} actions={<>
        {tab !== 'daily' && <Button size="sm" variant="ghost" icon={<Download className="size-4" />} onClick={() => downloadCsv(`dentosys-report-${fromStr}-${toStr}`, buckets.map((b, i) => ({ period: b.label, from: format(b.start, ISO), to: format(b.end, ISO), ...(fin ? { collected: revenue[i], billed: billed[i], expenses: spend[i], profit: profit[i] } : allMoney ? { billed: billed[i] } : { my_billed: billed[i] }), new_patients: newPerMonth[i] })))}>Export</Button>}
      </>} />
      <Tabs id="rep" className="mb-4" value={tab} onChange={(v) => setParams({ tab: v })} items={tabs} />
      {tab !== 'daily' && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <PeriodPicker p={period} />
          <Button size="sm" variant="ghost" onClick={() => { period.setMode('custom'); period.setCustom({ from: format(startOfMonth(subMonths(new Date(), 11)), ISO), to: format(new Date(), ISO) }) }}>Last 12 months</Button>
          <Button size="sm" variant="ghost" onClick={() => { const y = new Date().getFullYear() - 1; period.setMode('custom'); period.setCustom({ from: `${y}-01-01`, to: `${y}-12-31` }) }}>Last year</Button>
          <div className="ml-auto"><Tabs id="rep-gran" size="sm" value={granPick} onChange={(v) => setGranPick(v as typeof granPick)} items={[{ value: 'auto', label: 'Auto' }, { value: 'day', label: 'Daily' }, { value: 'month', label: 'Monthly' }, { value: 'quarter', label: 'Quarterly' }, { value: 'year', label: 'Yearly' }]} /></div>
        </div>
      )}

      {tab === 'overview' && (
        <div className="space-y-3">
          <Stagger className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {fin && <Card tint="blue" className="p-5"><Stat label="Collected" value={money(totalRev, { compact: true })} hint={`avg ${money(totalRev / Math.max(1, nb), { compact: true })} per ${gran}`} /></Card>}
            {fin && <Card tint="olive" className="p-5"><Stat label="Net profit" value={money(totalRev - totalExp, { compact: true })} hint={`${totalRev ? Math.round(((totalRev - totalExp) / totalRev) * 100) : 0}% margin`} /></Card>}
            <Card tint="clay" className="p-5"><Stat label="Completed visits" value={appts.filter((a) => a.status === 'completed').length} hint={`${noShowRate}% no-show rate`} /></Card>
            <Card className="p-5"><Stat label="New patients" value={patients.length} hint={`${Math.round(patients.length / Math.max(1, nb))} per ${gran}`} /></Card>
          </Stagger>
          {fin && <Card className="pb-5"><CardHeader title="Collections vs expenses" /><div className="px-5 pt-4"><AreaChart labels={labels} format={(n) => money(n)} series={[{ name: 'Collected', values: revenue, color: 'rgb(var(--accent))' }, { name: 'Expenses', values: spend, color: '#F59E86' }]} /></div></Card>}
          <div className="grid gap-3 lg:grid-cols-2">
            <Card className="pb-5"><CardHeader title={`New patients per ${gran}`} /><div className="px-5 pt-4"><BarChart height={170} data={labels.map((l, i) => ({ label: l, value: newPerMonth[i], highlight: i === nb - 1 }))} color="rgb(var(--violet))" /></div></Card>
            <Card className="pb-5"><CardHeader title="Appointment outcomes" /><div className="flex items-center gap-6 px-5 pt-4"><Donut data={statusMix} size={150} center={<div><div className="text-xl font-medium">{noShowRate}%</div><div className="text-[11px] text-muted">no-shows</div></div>} /><div className="flex-1 space-y-1.5 text-sm">{statusMix.map((s) => <div key={s.label} className="flex items-center gap-2"><span className="size-2 rounded-full" style={{ background: s.color }} /><span className="flex-1 text-ink-2">{s.label}</span><span className="num">{s.value}</span></div>)}</div></div></Card>
          </div>
        </div>
      )}

      {tab === 'daily' && <DailySummary />}

      {tab === 'finance' && fin && (
        <div className="space-y-3">
          <Card className="pb-5"><CardHeader title="Monthly P&L" /><div className="px-5 pt-4"><BarChart data={labels.map((l, i) => ({ label: l, value: Math.max(0, profit[i]), highlight: i === nb - 1 }))} format={(n) => money(n)} /></div></Card>
          <div className="grid gap-3 lg:grid-cols-2">
            <Card className="pb-5"><CardHeader title="Expenses by category" /><div className="flex items-center gap-6 px-5 pt-4"><Donut data={expByCat} size={150} center={<div className="text-sm font-medium">{money(totalExp, { compact: true })}</div>} /><div className="flex-1 space-y-1.5 text-sm">{expByCat.map((s) => <div key={s.label} className="flex items-center gap-2"><span className="size-2 rounded-full" style={{ background: s.color }} /><span className="flex-1 text-ink-2">{s.label}</span><span className="num">{money(s.value, { compact: true })}</span></div>)}</div></div></Card>
            <Card className="overflow-hidden"><CardHeader title="Month by month" /><table className="mt-3 w-full text-sm"><thead><tr className="border-b hairline text-left text-xs text-muted"><th className="px-5 py-2">Month</th><th className="text-right">Billed</th><th className="text-right">Collected</th><th className="text-right">Expenses</th><th className="px-5 text-right">Profit</th></tr></thead>
              <tbody>{labels.map((l, i) => <tr key={i} className="border-b hairline last:border-0"><td className="px-5 py-2">{l}</td><td className="text-right num">{money(billed[i], { compact: true })}</td><td className="text-right num">{money(revenue[i], { compact: true })}</td><td className="text-right num">{money(spend[i], { compact: true })}</td><td className={`px-5 text-right num ${profit[i] < 0 ? 'text-rose' : 'text-mint'}`}>{money(profit[i], { compact: true })}</td></tr>)}</tbody></table></Card>
          </div>
        </div>
      )}

      {tab === 'doctors' && (
        <Card className="overflow-hidden">
          <CardHeader title={allMoney ? 'Doctor performance' : 'My performance'} subtitle={allMoney ? (has('commissions') ? 'Collected = money received in this period on their bills. Commission = collected × commission %' : undefined) : 'Only the bills you made'} />
          <table className="mt-3 w-full text-sm"><thead><tr className="border-b hairline text-left text-xs text-muted"><th className="px-5 py-2">Doctor</th><th className="text-right">Visits</th><th className="text-right">Billed</th><th className="text-right">Collected</th>{has('commissions') && <th className="px-5 text-right">Commission</th>}</tr></thead>
            <tbody>{byDoctor.map((d) => <tr key={d.m.id} className="border-b hairline last:border-0"><td className="px-5 py-3"><div className="flex items-center gap-3"><Avatar name={d.m.full_name} size={30} color={d.m.color} /><div><div>{d.m.full_name}</div><div className="text-xs text-muted">{d.m.title}</div></div></div></td><td className="text-right num">{d.visits}</td><td className="text-right num">{money(d.billed)}</td><td className="text-right num">{money(d.collected)}</td>{has('commissions') && <td className="px-5 text-right num">{money(d.commission)} <span className="text-xs text-muted">({d.pct}%)</span></td>}</tr>)}</tbody></table>
        </Card>
      )}

      {tab === 'treatments' && (
        <div className="grid gap-3 lg:grid-cols-2">
          <Card className="pb-4"><CardHeader title={allMoney ? 'Revenue by category' : 'My billing by category'} /><div className="px-5 pt-3">{byTreatment.map((t, i) => <HBar key={t.label} label={t.label} sub={`${t.count} items`} value={t.value} max={byTreatment[0]?.value ?? 1} color={COLORS[i % COLORS.length]} right={money(t.value, { compact: true })} />)}</div></Card>
          <Card className="pb-4"><CardHeader title="Most performed" /><div className="px-5 pt-3">{topTreatments.map((t, i) => <HBar key={t.label} label={t.label} sub={money(t.value, { compact: true })} value={t.count} max={topTreatments[0]?.count ?? 1} color={COLORS[(i + 2) % COLORS.length]} right={`${t.count}×`} />)}</div></Card>
        </div>
      )}

      {tab === 'patients' && (
        <div className="grid gap-3 lg:grid-cols-2">
          <Card className="pb-5"><CardHeader title="Where new patients come from" /><div className="flex items-center gap-6 px-5 pt-4"><Donut data={sources} size={160} center={<div><div className="text-xl font-medium">{patients.length}</div><div className="text-[11px] text-muted">new</div></div>} /><div className="flex-1 space-y-1.5 text-sm">{sources.map((s) => <div key={s.label} className="flex items-center gap-2"><span className="size-2 rounded-full" style={{ background: s.color }} /><span className="flex-1 text-ink-2">{s.label}</span><span className="num">{s.value}</span></div>)}</div></div></Card>
          <Card className="pb-5"><CardHeader title="Growth" /><div className="px-5 pt-4"><AreaChart height={180} labels={labels} series={[{ name: 'New patients', values: newPerMonth, color: 'rgb(var(--violet))' }]} /></div></Card>
        </div>
      )}
    </div>
  )
}
