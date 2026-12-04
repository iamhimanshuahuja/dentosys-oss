/* Lab work list plus "Match lab bill": pick a lab and a month, tick the orders on its bill, enter the bill and see what doesn't match. */
import { useMemo, useState } from 'react'
import { endOfMonth, format, startOfMonth, subMonths } from 'date-fns'
import { FileCheck2 } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import { useTenant } from '@/app/tenant'
import { useIndex, useList } from '@/lib/hooks'
import { cn, fmtDate, fullName, isoDate, money, sum } from '@/lib/utils'
import { labOrdersEntity } from '@/config/entities'
import { Button } from '@/components/ui/core'
import { Modal } from '@/components/ui/overlay'
import { Input, Label, Select, Toggle } from '@/components/ui/form'
import { EntityPage } from '@/components/crud/EntityPage'

export function LabWorkPage() {
  const { org, can, cfg, clinicId, clinics } = useTenant()
  const [open, setOpen] = useState(false)
  const all = useList('lab_orders', { order: [{ column: 'sent_on' }] }, { enabled: open }).rows
  const labs = [...new Set([...(cfg<string[]>('lab_orders', 'labs') ?? []), ...all.map((o) => o.lab_name)])].filter(Boolean)
  const months = Array.from({ length: 6 }, (_, i) => format(subMonths(new Date(), i), 'yyyy-MM'))
  const [lab, setLab] = useState('')
  const [month, setMonth] = useState(months[0])
  const [billNo, setBillNo] = useState('')
  const [billTotal, setBillTotal] = useState('')
  const [picked, setPicked] = useState<Record<string, boolean>>({})
  const [asExpense, setAsExpense] = useState(true)
  const from = format(startOfMonth(new Date(`${month}-01`)), 'yyyy-MM-dd'); const to = format(endOfMonth(new Date(`${month}-01`)), 'yyyy-MM-dd')
  const orders = useMemo(() => all.filter((o) => o.lab_name === (lab || labs[0]) && o.sent_on >= from && o.sent_on <= to && o.status !== 'draft'), [all, lab, labs, from, to])
  const pids = [...new Set(orders.map((o) => o.patient_id))]
  const P = useIndex(useList('patients', { filters: [{ column: 'id', op: 'in', value: pids }] }, { enabled: open && pids.length > 0 }).rows)
  const chosen = orders.filter((o) => picked[o.id] ?? !o.bill_no)
  const expected = sum(chosen.map((o) => Number(o.cost ?? 0)))
  const diff = billTotal === '' ? 0 : Number(billTotal) - expected
  const save = async () => {
    if (!billNo.trim() || billTotal === '') return toast.error('Enter the bill number and total from the lab')
    if (!chosen.length) return toast.error('Tick the orders on this bill')
    // Spread the lab's total over the ticked orders by cost (equal shares when costs are blank); the last order takes the rounding.
    const total = Number(billTotal); let left = total
    for (const [i, o] of chosen.entries()) {
      const share = i === chosen.length - 1 ? left : Math.round((expected ? Number(o.cost ?? 0) / expected : 1 / chosen.length) * total * 100) / 100
      left = Math.round((left - share) * 100) / 100
      await db.table('lab_orders').update(o.id, { bill_no: billNo.trim(), bill_on: isoDate(), bill_amount: share })
    }
    if (asExpense && can('expenses.manage')) await db.table('expenses').insert({ org_id: org!.id, clinic_id: (clinicId !== 'all' ? clinicId : clinics[0]?.id)!, category: 'Lab bills', vendor: lab || labs[0], bill_no: billNo.trim(), amount: Number(billTotal), method: 'bank', spent_on: isoDate(), status: 'pending',
      description: `${lab || labs[0]} bill ${billNo.trim()} for ${format(new Date(`${month}-01`), 'MMM yyyy')}: ${chosen.length} orders${diff ? ` (differs by ${money(diff)} from order costs)` : ''}` })
    toast.success(diff ? `Bill matched with a difference of ${money(diff)}` : 'Bill matched to orders'); setOpen(false); setBillNo(''); setBillTotal(''); setPicked({})
  }
  return (
    <>
      <EntityPage def={labOrdersEntity} headerExtra={can('labs.manage') && <Button variant="ghost" size="sm" icon={<FileCheck2 className="size-4" />} onClick={() => setOpen(true)}>Match lab bill</Button>} />
      <Modal open={open} onClose={() => setOpen(false)} size="lg" title="Match a lab bill" subtitle="Tick the orders on the lab's bill and enter its total. Differences show before you save."
        footer={<><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" onClick={() => void save()}>Mark {chosen.length} order{chosen.length === 1 ? '' : 's'} billed</Button></>}>
        <div className="space-y-4" data-lab-match>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><Label>Lab</Label><Select value={lab || labs[0] || ''} onChange={(e) => { setLab(e.target.value); setPicked({}) }} options={labs.map((l) => ({ value: l, label: l }))} /></div>
            <div><Label>Orders sent in</Label><Select value={month} onChange={(e) => { setMonth(e.target.value); setPicked({}) }} options={months.map((m) => ({ value: m, label: format(new Date(`${m}-01`), 'MMMM yyyy') }))} /></div>
          </div>
          <div className="max-h-72 divide-y divide-[rgb(var(--line)/0.07)] overflow-y-auto rounded-2xl border hairline">
            {orders.length === 0 && <div className="px-3.5 py-3 text-sm text-muted">No orders to this lab in that month.</div>}
            {orders.map((o) => {
              const on = picked[o.id] ?? !o.bill_no
              return (
                <label key={o.id} className="flex cursor-pointer items-center gap-3 px-3.5 py-2.5 text-sm">
                  <input type="checkbox" checked={on} onChange={(e) => setPicked({ ...picked, [o.id]: e.target.checked })} className="size-4 accent-[rgb(var(--accent))]" />
                  <span className="min-w-0 flex-1"><span className="font-medium">{o.work_type}</span>{o.teeth?.length ? <span className="text-muted"> · {o.teeth.join(', ')}</span> : null}<span className="block truncate text-xs text-muted">{fmtDate(o.sent_on, 'd MMM')} · {P[o.patient_id] ? fullName(P[o.patient_id]) : 'Patient'}{o.bill_no ? ` · already on bill ${o.bill_no}` : ''}</span></span>
                  <span className="num">{money(Number(o.cost ?? 0))}</span>
                </label>
              )
            })}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div><Label>Lab bill no.</Label><Input value={billNo} onChange={(e) => setBillNo(e.target.value)} placeholder="IDL/2026/1182" /></div>
            <div><Label>Bill total (₹)</Label><Input type="number" min={0} value={billTotal} onChange={(e) => setBillTotal(e.target.value)} /></div>
            <div className={cn('rounded-xl px-3 py-2', billTotal === '' ? 'bg-[rgb(var(--line)/0.04)]' : diff === 0 ? 'bg-mint/15' : 'bg-clay/15')}>
              <div className="text-[11px] text-muted">Order costs {money(expected)}</div>
              <div className={cn('text-sm font-medium', billTotal !== '' && (diff === 0 ? 'text-mint' : 'text-clay'))}>{billTotal === '' ? 'Enter the bill total' : diff === 0 ? 'Matches ✓' : `${diff > 0 ? 'Lab charged' : 'Lab bill is'} ${money(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'}`}</div>
            </div>
          </div>
          {can('expenses.manage') && <label className="flex items-center justify-between gap-3 rounded-xl border hairline px-3.5 py-2.5 text-sm"><span>Add the bill to Expenses (Lab bills, pending payment)</span><Toggle label="Add to expenses" checked={asExpense} onChange={setAsExpense} /></label>}
        </div>
      </Modal>
    </>
  )
}
