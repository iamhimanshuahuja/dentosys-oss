import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ArrowDown, ArrowUp, ArrowUpDown, BookOpen, Download, Edit3, Plus, ReceiptIndianRupee, Search, Bell, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import type { Invoice, Patient, Payment } from '@/data/types'
import { useTenant } from '@/app/tenant'
import { useIndex, useList } from '@/lib/hooks'
import { cn, downloadCsv, fmtDate, fullName, money, sum } from '@/lib/utils'
import { INVOICE_STATUS, PAY_METHODS } from '@/config/status'
import { Avatar, Badge, Button, Card, EmptyState, PageHeader, Stagger } from '@/components/ui/core'
import { Tabs } from '@/components/ui/overlay'
import { Select } from '@/components/ui/form'
import { PeriodPicker, usePeriod } from '@/components/PeriodPicker'
import { dueInfo } from './lib'
import { docUrl } from '@/modules/print/share'
import { DeleteRecordModal, EditPaymentModal } from './Corrections'
import { PassbookPanel } from './Passbook'
import { SettleModal } from './Settle'
import { ReadyToBill } from './ReadyToBill'
import { PatientPicker } from '@/components/PatientPicker'
import { AnimatedNumber, Donut } from '@/components/ui/charts'
import { getPayLink } from '@/lib/payLink'

export default function Billing() {
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const tabParam = params.get('tab') ?? 'invoices'
  const { can, org, cfg, has } = useTenant()
  // Clinic totals (collected, billed, outstanding) are for owners (revenue.view). The Dues list itself, who owes what,
  // is also for whoever collects payments (billing.manage, e.g. front desk), without the totals.
  const seeDues = can('revenue.view') || can('billing.manage')
  const tab = tabParam === 'dues' && !seeDues ? 'invoices' : tabParam
  const terms = Number(cfg('billing', 'payment_terms_days') ?? 30)
  const [q, setQ] = useState('')
  const [editPay, setEditPay] = useState<Payment | null>(null)
  const [delPay, setDelPay] = useState<Payment | null>(null)
  const [settleFor, setSettleFor] = useState<{ patient: Patient; invoiceId?: string } | null>(null)
  const [passPatient, setPassPatient] = useState<Patient | null>(null)
  const showPassbook = tab === 'passbook' && !!cfg('billing', 'passbook')
  const period = usePeriod(org?.settings.week_starts_on ?? 1)
  const { from, to } = period.range
  const inRange = (col: string) => [{ column: col, op: 'gte' as const, value: from }, { column: col, op: 'lte' as const, value: to }]
  // Invoices and Payments follow the date range (current month by default). Dues are everything still owed, whatever the date.
  const invoices = useList('invoices', { filters: tab === 'dues' ? [{ column: 'balance', op: 'gt', value: 0 }, { column: 'status', op: 'in', value: ['issued', 'partial'] }] : inRange('issued_on'), order: [{ column: 'issued_on', ascending: false }, { column: 'number', ascending: false }], limit: 1000 }, { scope: 'clinic' })
  const payments = useList('payments', { filters: inRange('received_on'), order: [{ column: 'received_on', ascending: false }], limit: 1000 }, { scope: 'clinic' })
  const monthPay = useList('payments', { filters: inRange('received_on') }, { scope: 'clinic' }).rows
  const monthInv = useList('invoices', { filters: inRange('issued_on') }, { scope: 'clinic' }).rows
  // Dues = issued / partly paid invoices only (same rule as the patient's balance). Unissued drafts are listed separately.
  const openInv = useList('invoices', { filters: [{ column: 'balance', op: 'gt', value: 0 }, { column: 'status', op: 'in', value: ['issued', 'partial', 'draft'] }] }, { scope: 'clinic' }).rows
  const allDues = openInv.filter((i) => i.status !== 'draft')
  const drafts = openInv.filter((i) => i.status === 'draft')
  const ids = [...new Set([...invoices.rows, ...payments.rows, ...drafts].map((r) => r.patient_id))]
  const P = useIndex(useList('patients', { filters: [{ column: 'id', op: 'in', value: ids }] }, { enabled: ids.length > 0 }).rows)
  const INV = useIndex(invoices.rows)

  const collected = sum(monthPay.filter((p) => p.kind !== 'refund').map((p) => p.amount)) - sum(monthPay.filter((p) => p.kind === 'refund').map((p) => p.amount))
  const billed = sum(monthInv.filter((i) => i.status !== 'void').map((i) => i.total))
  const dues = sum(allDues.filter((i) => i.status !== 'void').map((i) => i.balance))
  const byMethod = useMemo(() => {
    const m: Record<string, number> = {}; for (const p of monthPay) if (p.kind !== 'refund') m[p.method] = (m[p.method] ?? 0) + p.amount
    const colors: Record<string, string> = { upi: '#D2F26B', cash: '#E9D8A6', card: '#8DB0E3', bank: '#B9A3F7', cheque: '#F59E86', insurance: '#7FE3C3', wallet: '#F4848C', online: '#7FE3C3' }
    return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: PAY_METHODS[k], value: v, color: colors[k] ?? '#999' }))
  }, [monthPay])

  const term = q.toLowerCase()
  type SortState = { key: string; dir: 'asc' | 'desc' }
  const DEFAULT_SORT: Record<string, SortState> = { invoices: { key: 'date', dir: 'desc' }, payments: { key: 'date', dir: 'desc' }, dues: { key: 'due', dir: 'desc' } }
  const [sorts, setSorts] = useState<Record<string, SortState>>({})
  const sort = sorts[tab] ?? DEFAULT_SORT[tab] ?? DEFAULT_SORT.invoices
  const pickSort = (key: string) => setSorts((m) => ({ ...m, [tab]: sort.key === key ? { key, dir: sort.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: ['date', 'amount', 'due'].includes(key) ? 'desc' : 'asc' } }))
  const name = (id: string) => fullName(P[id]).toLowerCase()
  const cmp = (a: string | number, b: string | number) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b)))
  const sorted = <T,>(rows: T[], by: (r: T) => string | number) => rows.map((r, i) => ({ r, i, k: by(r) })).sort((x, y) => (cmp(x.k, y.k) * (sort.dir === 'asc' ? 1 : -1)) || x.i - y.i).map((x) => x.r)
  const invKey = (i: Invoice): string | number => ({ patient: name(i.patient_id), date: i.issued_on, status: INVOICE_STATUS[i.status].label, amount: tab === 'dues' ? i.balance : i.total, due: dueInfo(i, terms).days, number: i.number } as Record<string, string | number>)[sort.key] ?? i.issued_on
  const payKey = (p: Payment): string | number => ({ patient: name(p.patient_id), date: p.received_on, method: PAY_METHODS[p.method] ?? p.method, amount: p.kind === 'refund' ? -p.amount : p.amount } as Record<string, string | number>)[sort.key] ?? p.received_on
  const invRows = sorted(invoices.rows.filter((i) => !term || i.number.toLowerCase().includes(term) || fullName(P[i.patient_id]).toLowerCase().includes(term)), invKey)
  const payRows = sorted(payments.rows.filter((p) => !term || fullName(P[p.patient_id]).toLowerCase().includes(term) || (p.reference ?? '').toLowerCase().includes(term)), payKey)
  const sortOptions = tab === 'payments'
    ? [{ value: 'date', label: 'Date' }, { value: 'patient', label: 'Patient' }, { value: 'method', label: 'Method' }, { value: 'amount', label: 'Amount' }]
    : tab === 'dues'
      ? [{ value: 'due', label: 'Due by' }, { value: 'patient', label: 'Patient' }, { value: 'date', label: 'Invoice date' }, { value: 'amount', label: 'Amount due' }]
      : [{ value: 'date', label: 'Date' }, { value: 'patient', label: 'Patient' }, { value: 'number', label: 'Invoice no.' }, { value: 'status', label: 'Status' }, { value: 'amount', label: 'Amount' }]
  const Head = ({ k, children, className }: { k: string; children: string; className?: string }) => (
    <button type="button" onClick={() => pickSort(k)} aria-sort={sort.key === k ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
      className={cn('inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-ink', sort.key === k && 'text-ink', className)}>
      {children}{sort.key === k ? (sort.dir === 'asc' ? <ArrowUp className="size-3.5" /> : <ArrowDown className="size-3.5" />) : <ArrowUpDown className="size-3.5 opacity-40" />}
    </button>
  )

  const remind = async (invId: string) => {
    const i = INV[invId]; const p = P[i.patient_id]; if (!p) return
    // the link opens the bill with a "Pay by UPI" button (UPI ID from Settings → Invoices & payments)
    const link = docUrl(org, 'invoice', i.share_token ?? i.id)
    const upi = String(cfg('billing', 'upi_id') ?? '')
    // with online payments on, the reminder carries a Razorpay/Cashfree/Stripe link; the bill link stays as a fallback
    let pay = ''
    if (has('online_payments')) { try { pay = await getPayLink({ invoice_id: i.id }) } catch (e) { toast.message('Sent without a payment link', { description: (e as Error).message }) } }
    await db.fn.call('send_message', { patient_id: p.id, channel: 'whatsapp', to: p.phone, kind: 'dues', link: pay || link,
      body: pay
        ? `Dear ${p.first_name}, a balance of ${money(i.balance)} is pending on invoice ${i.number}. Pay online (UPI, card or net banking):\n${pay}\n\nBill: ${link}\nYou can also pay at the clinic. Thank you!`
        : `Dear ${p.first_name}, a balance of ${money(i.balance)} is pending on invoice ${i.number}.${upi ? ` You can pay by UPI from this link (or to ${upi}):` : ' View the bill here:'}\n${link}\n\nYou can also pay at the clinic. Thank you!` })
    toast.success(`Reminder sent to ${p.first_name}`)
  }

  return (
    <div>
      <PageHeader title="Billing" subtitle={tab === 'dues' ? (can('revenue.view') ? `${allDues.length} outstanding · ${money(dues)}` : `${allDues.length} bill${allDues.length === 1 ? '' : 's'} with money due`) : period.range.label} actions={<>
        <Button variant="ghost" size="sm" icon={<Download className="size-4" />} onClick={() => tab === 'payments' ? downloadCsv('payments', payRows.map((p) => ({ date: p.received_on, patient: fullName(P[p.patient_id]), method: p.method, kind: p.kind, amount: p.amount, reference: p.reference }))) : downloadCsv('invoices', invRows.map((i) => ({ number: i.number, date: i.issued_on, patient: fullName(P[i.patient_id]), total: i.total, paid: i.paid, balance: i.balance, status: i.status, ...(tab === 'dues' ? { due_on: dueInfo(i, terms).dueDate, due: dueInfo(i, terms).label } : {}) })))}>Export</Button>
        {can('billing.manage') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => nav('/app/billing/new')}>New invoice</Button>}
      </>} />

      {can('revenue.view') && <Stagger className="mb-4 grid gap-3 md:grid-cols-[1fr_1fr_1fr_1.3fr]">
        <Card tint="blue" className="p-5"><div className="text-xs text-ink-2">Collected {period.range.short}</div><div className="mt-1 text-2xl font-medium"><AnimatedNumber value={collected} format={(n) => money(n)} /></div></Card>
        <Card tint="olive" className="p-5"><div className="text-xs text-ink-2">Billed {period.range.short}</div><div className="mt-1 text-2xl font-medium"><AnimatedNumber value={billed} format={(n) => money(n)} /></div><div className="mt-1 text-[11px] text-ink-2">{monthInv.length} invoices</div></Card>
        <Card tint="clay" className="p-5 cursor-pointer" onClick={() => setParams({ tab: 'dues' })}><div className="text-xs text-ink-2">Outstanding</div><div className="mt-1 text-2xl font-medium"><AnimatedNumber value={dues} format={(n) => money(n)} /></div><div className="mt-1 text-[11px] text-ink-2">{allDues.length} invoices</div></Card>
        <Card className="flex items-center gap-4 p-4">
          <Donut data={byMethod.length ? byMethod : [{ label: '—', value: 1, color: 'rgb(var(--line)/0.1)' }]} size={92} thickness={12} />
          <div className="min-w-0 flex-1 space-y-1 text-xs">{byMethod.slice(0, 4).map((m) => <div key={m.label} className="flex items-center gap-2"><span className="size-2 rounded-full" style={{ background: m.color }} /><span className="flex-1 text-ink-2">{m.label}</span><span className="num">{money(m.value, { compact: true })}</span></div>)}</div>
        </Card>
      </Stagger>}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs id="bill" value={tab} onChange={(v) => setParams({ tab: v })} items={[{ value: 'invoices', label: 'Invoices' }, { value: 'payments', label: 'Payments' }, ...(seeDues ? [{ value: 'dues', label: 'Dues', count: allDues.length }] : []), ...(cfg('billing', 'passbook') ? [{ value: 'passbook', label: 'Passbook' }] : [])]} />
        <div className="flex items-center gap-1 sm:hidden">
          <Select aria-label="Sort by" className="!w-auto !py-1.5" value={sort.key} onChange={(e) => setSorts((m) => ({ ...m, [tab]: { key: e.target.value, dir: sort.dir } }))} options={sortOptions.map((o) => ({ value: o.value, label: `Sort: ${o.label}` }))} />
          <Button variant="ghost" size="icon" className="size-8" aria-label={sort.dir === 'asc' ? 'Ascending, switch to descending' : 'Descending, switch to ascending'} onClick={() => pickSort(sort.key)}>{sort.dir === 'asc' ? <ArrowUp className="size-4" /> : <ArrowDown className="size-4" />}</Button>
        </div>
        <div className="relative ml-auto w-full sm:w-72"><Search className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Invoice no. or patient…" className="field !rounded-full pl-10" /></div>
      </div>

      {tab !== 'dues' && !showPassbook && <div className="mb-4"><PeriodPicker p={period} /></div>}

      {tab === 'invoices' && <ReadyToBill />}
      {tab === 'dues' && drafts.length > 0 && (
        <Card tint="plain" className="mb-3 p-4">
          <div className="text-sm font-medium">{drafts.length} draft invoice{drafts.length === 1 ? '' : 's'} not issued yet</div>
          <p className="mb-2 text-xs text-muted">Drafts don't count as dues. Open one and issue it (or collect the payment) so it shows up here.</p>
          <div className="divide-y divide-[rgb(var(--line)/0.07)]">{drafts.map((i) => (
            <div key={i.id} className="flex items-center gap-3 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate">{fullName(P[i.patient_id]) || '…'} <span className="font-mono text-xs text-muted">· {i.number} · {fmtDate(i.issued_on)}</span></span>
              <span className="num text-muted">{money(i.balance)}</span>
              {can('billing.manage') && <Button size="sm" onClick={() => nav(`/app/billing/${i.id}/edit`)}>Open</Button>}
            </div>
          ))}</div>
        </Card>
      )}
      {showPassbook && <div className="space-y-3">
        <Card className="p-4"><div className="mb-2 text-sm font-medium">Patient</div><PatientPicker value={passPatient} onChange={setPassPatient} /></Card>
        {passPatient ? <PassbookPanel key={passPatient.id} patient={passPatient} /> : <EmptyState icon={<BookOpen />} title="Choose a patient to see their passbook" />}
      </div>}
      {!showPassbook && <Card className="overflow-hidden">
        {tab !== 'payments' ? (
          invRows.length === 0 ? <EmptyState icon={<ReceiptIndianRupee />} title={tab === 'dues' ? 'No outstanding dues' : 'No invoices in this period'} /> : (
            <>
              <div className="hidden items-center gap-4 border-b hairline px-5 py-2.5 sm:flex">
                <div className="flex-1 pl-[50px]"><Head k="patient">Patient</Head></div>
                <div className="hidden w-28 md:block"><Head k="date">{tab === 'dues' ? 'Invoice date' : 'Date'}</Head></div>
                {tab !== 'dues' && <div className="w-24"><Head k="status">Status</Head></div>}
                {tab === 'dues' && <div className="hidden w-44 md:block"><Head k="due">Due by</Head></div>}
                <div className="w-28 text-right"><Head k="amount" className="flex-row-reverse">{tab === 'dues' ? 'Amount due' : 'Amount'}</Head></div>
                {tab === 'dues' && (can('comms.send') || can('billing.manage')) && <div className="w-24" />}
              </div>
              <motion.div initial="h" animate="s" variants={{ s: { transition: { staggerChildren: 0.015 } } }} className="divide-y divide-[rgb(var(--line)/0.07)]">
                {invRows.map((i) => {
                  const due = dueInfo(i, terms)
                  const dueTone = due.tone === 'late' ? 'text-clay font-medium' : due.tone === 'warn' ? 'text-cream' : 'text-ink-2'
                  return (
                    <motion.div key={i.id} variants={{ h: { opacity: 0 }, s: { opacity: 1 } }} onClick={() => nav(`/app/billing/${i.id}`)} className="flex cursor-pointer items-center gap-3 px-4 py-3 hover:bg-[rgb(var(--line)/0.035)] sm:gap-4 sm:px-5">
                      <Avatar name={fullName(P[i.patient_id])} size={34} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{fullName(P[i.patient_id]) || '…'}</div>
                        <div className="truncate text-xs text-muted"><span className="font-mono">{i.number}</span><span className="md:hidden"> · {fmtDate(i.issued_on)}</span>{tab !== 'dues' && <span className="sm:hidden"> · {INVOICE_STATUS[i.status].label}</span>}{tab === 'dues' && <span className={cn('md:hidden', dueTone)}> · {due.label}</span>}</div>
                      </div>
                      <div className="hidden w-28 text-sm text-ink-2 md:block">{fmtDate(i.issued_on)}</div>
                      {tab !== 'dues' && <div className="hidden w-24 sm:block"><Badge tone={INVOICE_STATUS[i.status].tone}>{INVOICE_STATUS[i.status].label}</Badge></div>}
                      {tab === 'dues' && <div className="hidden w-44 md:block"><div className={cn('text-sm', dueTone)}>{due.label}</div><div className="text-[11px] text-muted">due {fmtDate(due.dueDate)}</div></div>}
                      <div className="w-24 shrink-0 text-right sm:w-28">
                        {tab === 'dues'
                          ? <><div className="text-sm font-medium num">{money(i.balance)}</div><div className="text-[11px] text-muted num">of {money(i.total)}</div></>
                          : <><div className="text-sm font-medium num">{money(i.total)}</div>{i.balance > 0 && i.status !== 'void' && <div className="text-[11px] text-clay num">due {money(i.balance)}</div>}</>}
                      </div>
                      {tab === 'dues' && can('comms.send') && <Button size="sm" variant="ghost" className="shrink-0 !px-2 sm:!px-3" icon={<Bell className="size-4" />} aria-label="Send a reminder" onClick={(e) => { e.stopPropagation(); void remind(i.id) }}><span className="hidden sm:inline">Remind</span></Button>}
                      {tab === 'dues' && can('billing.manage') && P[i.patient_id] && <Button size="sm" variant="primary" className="shrink-0" aria-label="Add payment to this bill" onClick={(e) => { e.stopPropagation(); setSettleFor({ patient: P[i.patient_id], invoiceId: i.id }) }}>Pay</Button>}
                    </motion.div>
                  )
                })}
              </motion.div>
            </>
          )
        ) : (
          payRows.length === 0 ? <EmptyState title="No payments in this period" /> : (
            <>
              <div className="hidden items-center gap-4 border-b hairline px-5 py-2.5 sm:flex">
                <div className="flex-1 pl-[50px]"><Head k="patient">Patient</Head></div>
                <div className="hidden w-28 md:block"><Head k="date">Date</Head></div>
                <div className="w-24"><Head k="method">Method</Head></div>
                <div className="w-28 text-right"><Head k="amount" className="flex-row-reverse">Amount</Head></div>
              </div>
              <div className="divide-y divide-[rgb(var(--line)/0.07)]">
                {payRows.map((p) => (
                  <div key={p.id} onClick={() => p.invoice_id && nav(`/app/billing/${p.invoice_id}`)} className="flex cursor-pointer items-center gap-3 px-4 py-3 hover:bg-[rgb(var(--line)/0.035)] sm:gap-4 sm:px-5">
                    <Avatar name={fullName(P[p.patient_id])} size={34} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2"><span className="truncate text-sm font-medium">{fullName(P[p.patient_id]) || '…'}</span>{p.kind !== 'payment' && <Badge tone={p.kind === 'refund' ? 'rose' : 'sky'}>{p.kind}</Badge>}</div>
                      <div className="truncate text-xs text-muted"><span className="md:hidden">{fmtDate(p.received_on)} · </span><span className="sm:hidden">{PAY_METHODS[p.method]}{p.reference && ' · '}</span>{p.reference}</div>
                    </div>
                    <div className="hidden w-28 text-sm text-ink-2 md:block">{fmtDate(p.received_on)}</div>
                    <div className="hidden w-24 text-sm text-ink-2 sm:block">{PAY_METHODS[p.method]}</div>
                    <div className={`w-24 shrink-0 text-right text-sm font-medium num sm:w-28 ${p.kind === 'refund' ? 'text-rose' : ''}`}>{p.kind === 'refund' ? '−' : ''}{money(p.amount)}</div>
                    {can('billing.correct') && <div className="flex shrink-0 gap-0.5"><button onClick={(e) => { e.stopPropagation(); setEditPay(p) }} aria-label="Edit payment" className="p-1.5 text-muted hover:text-ink"><Edit3 className="size-4" /></button><button onClick={(e) => { e.stopPropagation(); setDelPay(p) }} aria-label="Delete payment" className="p-1.5 text-muted hover:text-rose"><Trash2 className="size-4" /></button></div>}
                  </div>
                ))}
              </div>
            </>
          )
        )}
      </Card>}
      {settleFor && <SettleModal key={settleFor.invoiceId ?? settleFor.patient.id} patient={settleFor.patient} invoiceId={settleFor.invoiceId} onClose={() => setSettleFor(null)} />}
      {editPay && <EditPaymentModal key={editPay.id} payment={editPay} onClose={() => setEditPay(null)} />}
      {delPay && <DeleteRecordModal key={delPay.id} title="Delete this payment?"
        body={`${money(delPay.amount)} (${PAY_METHODS[delPay.method]}) is removed from collections${delPay.invoice_id ? ' and its invoice balance goes back up' : ''}. Nothing is erased: the audit log keeps a copy.`}
        onClose={() => setDelPay(null)}
        onConfirm={async (reason) => { await db.fn.call('soft_delete_payment', { p_payment_id: delPay.id, p_reason: reason }); toast.success('Payment deleted') }} />}
    </div>
  )
}
