/* Expenses → Vendors: what each vendor has billed, what's paid and what's still due.
   One payment can settle several bills (vendor_payments + expenses.vendor_payment_id). */
import { useMemo, useState } from 'react'
import { Plus, Truck, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import { useTenant } from '@/app/tenant'
import { useList } from '@/lib/hooks'
import { cn, fmtDate, isoDate, money, sum } from '@/lib/utils'
import { PAY_METHODS } from '@/config/status'
import { Badge, Button, Card, EmptyState, Skeleton } from '@/components/ui/core'
import { Input, Label, Select } from '@/components/ui/form'
import { Drawer } from '@/components/ui/overlay'
import type { Expense, Supplier } from '@/data/types'
import { fmtPhone } from '@/lib/phone'

const unpaid = (e: Expense) => e.status === 'pending' || e.status === 'approved'

export function Vendors() {
  const { org, clinicId } = useTenant()
  const suppliers = useList('suppliers', { order: [{ column: 'name' }] })
  const expenses = useList('expenses', { filters: [{ column: 'supplier_id', op: 'notnull', value: null }], order: [{ column: 'spent_on', ascending: false }], limit: 5000 }, { scope: 'clinic' }).rows
  const [open, setOpen] = useState<Supplier | null>(null)
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const stats = useMemo(() => {
    const m: Record<string, { billed: number; due: number; bills: number; open: number; overdue: number }> = {}
    const today = isoDate()
    for (const e of expenses) {
      if (e.status === 'rejected' || !e.supplier_id) continue
      const s = (m[e.supplier_id] ??= { billed: 0, due: 0, bills: 0, open: 0, overdue: 0 })
      s.billed += Number(e.amount); s.bills++
      if (unpaid(e)) { s.due += Number(e.amount); s.open++; if (e.due_on && e.due_on < today) s.overdue++ }
    }
    return m
  }, [expenses])
  const totalDue = sum(Object.values(stats).map((s) => s.due))
  const add = async () => {
    if (!name.trim()) return
    await db.table('suppliers').insert({ org_id: org!.id, name: name.trim() }); setName(''); setAdding(false); toast.success('Vendor added')
  }
  const list = [...suppliers.rows].sort((a, b) => (stats[b.id]?.due ?? 0) - (stats[a.id]?.due ?? 0) || a.name.localeCompare(b.name))

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Card tint={totalDue > 0 ? 'clay' : 'plain'} className="px-5 py-3"><div className="label">Owed to vendors{clinicId !== 'all' ? ' (this branch)' : ''}</div><div className="text-2xl font-medium num">{money(totalDue)}</div></Card>
        <div className="ml-auto flex gap-2">
          {adding ? <><Input autoFocus className="w-56" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void add()} placeholder="Vendor name" /><Button variant="primary" onClick={() => void add()}>Add</Button><Button variant="ghost" onClick={() => setAdding(false)}>Cancel</Button></>
            : <Button icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>Add vendor</Button>}
        </div>
      </div>
      {suppliers.loading ? <Skeleton className="h-60" /> : list.length === 0 ? <EmptyState icon={<Truck />} title="No vendors yet" body="Add one here, or pick “Add new vendor” when recording an expense." /> : (
        <Card className="divide-y divide-line p-0">
          {list.map((s) => {
            const st = stats[s.id]
            return (
              <button key={s.id} onClick={() => setOpen(s)} className="flex w-full items-center gap-4 px-5 py-3.5 text-left hover:bg-[rgb(var(--line)/0.04)]">
                <div className="min-w-0 flex-1"><div className="truncate font-medium">{s.name}</div><div className="text-xs text-muted">{[s.contact, s.phone && fmtPhone(s.phone), st ? `${st.bills} bill${st.bills === 1 ? '' : 's'}` : 'No bills'].filter(Boolean).join(' · ')}</div></div>
                {st?.overdue ? <Badge tone="rose">{st.overdue} overdue</Badge> : null}
                <div className="text-right"><div className={cn('font-medium num', st?.due ? 'text-clay' : 'text-muted')}>{st?.due ? money(st.due) : 'Settled'}</div><div className="text-xs text-muted num">billed {money(st?.billed ?? 0)}</div></div>
              </button>
            )
          })}
        </Card>
      )}
      {open && <VendorDrawer s={open} bills={expenses.filter((e) => e.supplier_id === open.id)} onClose={() => setOpen(null)} />}
    </div>
  )
}

function VendorDrawer({ s, bills, onClose }: { s: Supplier; bills: Expense[]; onClose: () => void }) {
  const { org, clinicId, can } = useTenant()
  const pays = useList('vendor_payments', { filters: [{ column: 'supplier_id', op: 'eq', value: s.id }], order: [{ column: 'paid_on', ascending: false }] }).rows
  const open = bills.filter(unpaid)
  const [sel, setSel] = useState<string[]>(open.map((b) => b.id))
  const [method, setMethod] = useState('bank')
  const [ref, setRef] = useState('')
  const [paidOn, setPaidOn] = useState(isoDate())
  const [busy, setBusy] = useState(false)
  const amount = sum(open.filter((b) => sel.includes(b.id)).map((b) => Number(b.amount)))
  const pay = async () => {
    if (!sel.length) return toast.error('Tick the bills this payment covers')
    setBusy(true)
    try {
      const vp = await db.table('vendor_payments').insert({ org_id: org!.id, clinic_id: clinicId !== 'all' ? clinicId : open.find((b) => sel.includes(b.id))?.clinic_id ?? null, supplier_id: s.id, amount, paid_on: paidOn, method: method as never, reference: ref.trim() || null, note: `${sel.length} bill${sel.length === 1 ? '' : 's'}` })
      for (const id of sel) await db.table('expenses').update(id, { status: 'paid', method: method as never, vendor_payment_id: vp.id })
      toast.success(`Paid ${money(amount)} to ${s.name}`); setSel([]); setRef('')
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Drawer open onClose={onClose} title={s.name} subtitle={[s.contact, s.phone && fmtPhone(s.phone), s.gstin && `GSTIN ${s.gstin}`].filter(Boolean).join(' · ') || 'Vendor'}>
      <div className="space-y-5">
        <section>
          <div className="label mb-2">Unpaid bills</div>
          {open.length === 0 ? <p className="text-sm text-mint">Nothing due. All bills are paid.</p> : (
            <div className="rounded-2xl border hairline">
              {open.map((b) => (
                <label key={b.id} className="flex cursor-pointer items-center gap-3 border-b hairline px-3.5 py-2.5 text-sm last:border-0">
                  <input type="checkbox" className="size-4 accent-[rgb(var(--accent))]" checked={sel.includes(b.id)} onChange={(e) => setSel(e.target.checked ? [...sel, b.id] : sel.filter((x) => x !== b.id))} />
                  <span className="flex-1">{b.bill_no ? `#${b.bill_no}` : b.category} <span className="text-muted">· {fmtDate(b.spent_on)}</span>{b.due_on && <span className={cn('ml-1 text-xs', b.due_on < isoDate() ? 'text-rose' : 'text-muted')}>· pay by {fmtDate(b.due_on, 'd MMM')}</span>}</span>
                  <span className="font-medium num">{money(b.amount)}</span>
                </label>
              ))}
            </div>
          )}
        </section>
        {open.length > 0 && can('expenses.manage') && (
          <Card tint="olive" className="space-y-3 p-4">
            <div className="flex items-center gap-2 font-medium"><Wallet className="size-4" />One payment for {sel.length} bill{sel.length === 1 ? '' : 's'}: <span className="num">{money(amount)}</span></div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div><Label>Paid on</Label><Input type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} /></div>
              <div><Label>Via</Label><Select value={method} onChange={(e) => setMethod(e.target.value)} options={['bank', 'upi', 'cheque', 'cash', 'card'].map((k) => ({ value: k, label: PAY_METHODS[k] }))} /></div>
              <div><Label>Ref / UTR</Label><Input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Optional" /></div>
            </div>
            <div className="flex justify-end"><Button variant="primary" loading={busy} disabled={!sel.length} onClick={() => void pay()}>Record payment</Button></div>
          </Card>
        )}
        <section>
          <div className="label mb-2">Payments</div>
          {pays.length === 0 ? <p className="text-sm text-muted">No payments recorded yet.</p> : pays.map((p) => (
            <div key={p.id} className="flex items-center gap-3 border-b hairline py-2.5 text-sm last:border-0">
              <span className="flex-1">{fmtDate(p.paid_on)} <span className="text-muted">· {PAY_METHODS[p.method] ?? p.method}{p.reference ? ` · ${p.reference}` : ''} · {bills.filter((b) => b.vendor_payment_id === p.id).length} bill(s)</span></span>
              <span className="font-medium num">{money(p.amount)}</span>
            </div>
          ))}
        </section>
        <section>
          <div className="label mb-2">All bills</div>
          {bills.map((b) => (
            <div key={b.id} className="flex items-center gap-3 border-b hairline py-2 text-sm last:border-0">
              <span className="flex-1">{fmtDate(b.spent_on)} · {b.bill_no ? `#${b.bill_no}` : b.category}</span>
              <Badge tone={b.status === 'paid' ? 'mint' : b.status === 'rejected' ? 'rose' : 'cream'}>{b.status}</Badge>
              <span className="w-24 text-right num">{money(b.amount)}</span>
            </div>
          ))}
        </section>
      </div>
    </Drawer>
  )
}
