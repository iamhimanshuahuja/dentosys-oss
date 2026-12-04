/* Staff: mark daily attendance by hand, see each month's history, and pay salaries (recorded as a "Salaries" expense). */
import { useMemo, useState } from 'react'
import { addDays, eachDayOfInterval, endOfMonth, format, isSunday, parseISO, startOfMonth, subMonths, addMonths } from 'date-fns'
import { ChevronLeft, ChevronRight, IndianRupee, UserCheck } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import { useTenant } from '@/app/tenant'
import { useSession } from '@/app/session'
import { useList } from '@/lib/hooks'
import { cn, isoDate, money } from '@/lib/utils'
import { PAY_METHODS } from '@/config/status'
import { Avatar, Badge, Button, Card, EmptyState, PageHeader } from '@/components/ui/core'
import { Input, Label, Select } from '@/components/ui/form'
import { Modal, Tabs } from '@/components/ui/overlay'
import type { Attendance, Membership } from '@/data/types'

type St = Attendance['status']
const ST: Record<St, { label: string; short: string; cls: string; weight: number }> = {
  present: { label: 'Present', short: 'P', cls: 'bg-mint/20 text-mint', weight: 1 },
  half_day: { label: 'Half day', short: '½', cls: 'bg-cream/25 text-ink', weight: 0.5 },
  absent: { label: 'Absent', short: 'A', cls: 'bg-rose/20 text-rose', weight: 0 },
  leave: { label: 'Leave', short: 'L', cls: 'bg-sky/20 text-sky', weight: 0 },
  holiday: { label: 'Holiday', short: 'H', cls: 'bg-violet/20 text-violet', weight: 1 },
}

export default function Staff() {
  const { members, can, has } = useTenant()
  const [tab, setTab] = useState<'today' | 'month' | 'salary'>('today')
  const staff = members.filter((m) => m.is_active)
  return (
    <div>
      <PageHeader title="Staff" subtitle="Attendance and salaries." />
      <Tabs id="stf" className="mb-4" value={tab} onChange={setTab} items={[{ value: 'today', label: 'Mark attendance' }, { value: 'month', label: 'Monthly history' }, ...(can('expenses.manage') && has('expenses') ? [{ value: 'salary' as const, label: 'Salary' }] : [])]} />
      {staff.length === 0 ? <EmptyState icon={<UserCheck />} title="No team members" body="Add people in Settings → Team." /> : tab === 'today' ? <MarkDay staff={staff} /> : tab === 'month' ? <MonthGrid staff={staff} /> : <Salary staff={staff} />}
    </div>
  )
}

function useAttendance(from: string, to: string) {
  return useList('attendance', { filters: [{ column: 'day', op: 'gte', value: from }, { column: 'day', op: 'lte', value: to }], limit: 5000 }).rows
}

function MarkDay({ staff }: { staff: Membership[] }) {
  const { org } = useTenant()
  const roles = useList('roles').rows
  const roleName = (id: string) => roles.find((r) => r.id === id)?.name
  const { session } = useSession()
  const [day, setDay] = useState(isoDate())
  const rows = useAttendance(day, day)
  const by = Object.fromEntries(rows.map((r) => [r.member_id, r]))
  const mark = async (m: Membership, status: St) => {
    const cur = by[m.id]
    try {
      if (cur) await db.table('attendance').update(cur.id, { status, marked_by: session?.user.id })
      else await db.table('attendance').insert({ org_id: org!.id, member_id: m.id, day, status, in_time: status === 'present' && day === isoDate() ? format(new Date(), 'HH:mm') : null, marked_by: session?.user.id })
    } catch (e) { toast.error((e as Error).message) }
  }
  const markAll = async () => { for (const m of staff) if (!by[m.id]) await mark(m, 'present'); toast.success('Everyone else marked present') }
  const done = staff.filter((m) => by[m.id]).length
  return (
    <Card className="p-0">
      <div className="flex flex-wrap items-center gap-2 border-b hairline px-5 py-3">
        <Button size="sm" variant="ghost" icon={<ChevronLeft className="size-4" />} onClick={() => setDay(isoDate(addDays(parseISO(day), -1)))} aria-label="Previous day" />
        <Input type="date" className="h-9 w-40" value={day} max={isoDate()} onChange={(e) => e.target.value && setDay(e.target.value)} />
        <Button size="sm" variant="ghost" icon={<ChevronRight className="size-4" />} disabled={day >= isoDate()} onClick={() => setDay(isoDate(addDays(parseISO(day), 1)))} aria-label="Next day" />
        <span className="text-sm text-muted">{format(parseISO(day), 'EEEE')} · {done}/{staff.length} marked</span>
        {done < staff.length && <Button size="sm" className="ml-auto" onClick={() => void markAll()}>Mark the rest present</Button>}
      </div>
      <ul className="divide-y divide-line">
        {staff.map((m) => {
          const cur = by[m.id]
          return (
            <li key={m.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <Avatar name={m.full_name} size={36} color={m.color} />
              <div className="min-w-0 flex-1"><div className="truncate font-medium">{m.full_name}</div><div className="text-xs text-muted">{m.title || roleName(m.role_id) || 'Staff'}{cur?.in_time ? ` · in ${cur.in_time}` : ''}</div></div>
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(ST) as St[]).map((k) => (
                  <button key={k} onClick={() => void mark(m, k)} className={cn('rounded-full border px-3 py-1 text-xs transition', cur?.status === k ? cn('border-transparent font-medium', ST[k].cls) : 'hairline text-muted hover:text-ink')}>{ST[k].label}</button>
                ))}
              </div>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

function MonthGrid({ staff }: { staff: Membership[] }) {
  const [month, setMonth] = useState(() => startOfMonth(new Date()))
  const days = eachDayOfInterval({ start: month, end: endOfMonth(month) })
  const rows = useAttendance(isoDate(month), isoDate(endOfMonth(month)))
  const key = (m: string, d: string) => `${m}|${d}`
  const map = useMemo(() => Object.fromEntries(rows.map((r) => [key(r.member_id, r.day), r.status])), [rows])
  return (
    <Card className="p-0">
      <div className="flex items-center gap-2 border-b hairline px-5 py-3">
        <Button size="sm" variant="ghost" icon={<ChevronLeft className="size-4" />} onClick={() => setMonth(subMonths(month, 1))} aria-label="Previous month" />
        <div className="w-36 text-center font-medium">{format(month, 'MMMM yyyy')}</div>
        <Button size="sm" variant="ghost" icon={<ChevronRight className="size-4" />} disabled={month >= startOfMonth(new Date())} onClick={() => setMonth(addMonths(month, 1))} aria-label="Next month" />
        <div className="ml-auto hidden gap-2 text-xs sm:flex">{(Object.keys(ST) as St[]).map((k) => <span key={k} className="flex items-center gap-1"><span className={cn('grid size-5 place-items-center rounded', ST[k].cls)}>{ST[k].short}</span>{ST[k].label}</span>)}</div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead><tr className="text-muted">
            <th className="sticky left-0 bg-[rgb(var(--surface))] px-4 py-2 text-left font-normal">Name</th>
            {days.map((d) => <th key={d.toISOString()} className={cn('px-0.5 py-2 font-normal num', isSunday(d) && 'text-rose/70')}>{format(d, 'd')}</th>)}
            <th className="px-3 py-2 text-right font-normal">Present</th><th className="px-3 py-2 text-right font-normal">Absent</th><th className="px-3 py-2 text-right font-normal">Leave</th>
          </tr></thead>
          <tbody>
            {staff.map((m) => {
              const st = days.map((d) => map[key(m.id, isoDate(d))] as St | undefined)
              const present = st.reduce((a, s) => a + (s ? (s === 'holiday' ? 0 : ST[s].weight) : 0), 0)
              return (
                <tr key={m.id} className="border-t hairline">
                  <td className="sticky left-0 whitespace-nowrap bg-[rgb(var(--surface))] px-4 py-2 text-sm">{m.full_name}</td>
                  {st.map((s, i) => <td key={i} className="px-0.5 py-1.5 text-center"><span className={cn('mx-auto grid size-5 place-items-center rounded', s ? ST[s].cls : 'text-muted/40')}>{s ? ST[s].short : '·'}</span></td>)}
                  <td className="px-3 text-right font-medium num">{present}</td>
                  <td className="px-3 text-right num">{st.filter((s) => s === 'absent').length + st.filter((s) => s === 'half_day').length * 0.5}</td>
                  <td className="px-3 text-right num">{st.filter((s) => s === 'leave').length}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

/** A member with their salary from member_pay (pay details are kept off memberships, migration 0025). */
type WithPay = Membership & { salary: number | null }

function Salary({ staff: team }: { staff: Membership[] }) {
  const pay = useList('member_pay').rows
  const staff: WithPay[] = team.map((m) => ({ ...m, salary: pay.find((p) => p.member_id === m.id)?.salary ?? null }))
  const [month, setMonth] = useState(() => startOfMonth(subMonths(new Date(), new Date().getDate() < 15 ? 1 : 0)))
  const period = format(month, 'yyyy-MM')
  const paid = useList('expenses', { filters: [{ column: 'period', op: 'eq', value: period }, { column: 'member_id', op: 'notnull', value: null }] }).rows
  const att = useAttendance(isoDate(month), isoDate(endOfMonth(month)))
  const [paying, setPaying] = useState<WithPay | null>(null)
  const daysIn = endOfMonth(month).getDate()
  const unpaidDays = (m: string) => att.filter((a) => a.member_id === m).reduce((t, a) => t + (a.status === 'absent' ? 1 : a.status === 'half_day' ? 0.5 : 0), 0)
  const total = staff.reduce((t, m) => t + Number(m.salary ?? 0), 0)
  return (
    <Card className="p-0">
      <div className="flex flex-wrap items-center gap-2 border-b hairline px-5 py-3">
        <Button size="sm" variant="ghost" icon={<ChevronLeft className="size-4" />} onClick={() => setMonth(subMonths(month, 1))} aria-label="Previous month" />
        <div className="w-36 text-center font-medium">{format(month, 'MMMM yyyy')}</div>
        <Button size="sm" variant="ghost" icon={<ChevronRight className="size-4" />} disabled={month >= startOfMonth(new Date())} onClick={() => setMonth(addMonths(month, 1))} aria-label="Next month" />
        <span className="ml-auto text-sm text-muted">Monthly payroll <b className="text-ink num">{money(total)}</b> · paid <b className="text-ink num">{money(paid.reduce((t, e) => t + Number(e.amount), 0))}</b></span>
      </div>
      <ul className="divide-y divide-line">
        {staff.map((m) => {
          const exp = paid.filter((e) => e.member_id === m.id)
          const absent = unpaidDays(m.id)
          return (
            <li key={m.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <Avatar name={m.full_name} size={36} color={m.color} />
              <div className="min-w-0 flex-1"><div className="truncate font-medium">{m.full_name}</div><div className="text-xs text-muted">{m.salary ? `${money(m.salary)} / month` : 'Salary not set (Settings → Team)'}{absent ? ` · ${absent} day${absent === 1 ? '' : 's'} absent` : ''}</div></div>
              {exp.length ? <Badge tone="mint" dot>Paid {money(exp.reduce((t, e) => t + Number(e.amount), 0))}</Badge>
                : <Button size="sm" icon={<IndianRupee className="size-3.5" />} onClick={() => setPaying(m)}>Pay salary</Button>}
            </li>
          )
        })}
      </ul>
      {paying && <PaySalary m={paying} month={month} absent={unpaidDays(paying.id)} daysIn={daysIn} onClose={() => setPaying(null)} />}
    </Card>
  )
}

function PaySalary({ m, month, absent, daysIn, onClose }: { m: WithPay; month: Date; absent: number; daysIn: number; onClose: () => void }) {
  const { org, clinicId, clinics } = useTenant()
  const full = Number(m.salary ?? 0)
  const prorated = Math.round(full * (daysIn - absent) / daysIn)
  const [amount, setAmount] = useState(full)
  const [method, setMethod] = useState('bank')
  const [clinic, setClinic] = useState(clinicId !== 'all' ? clinicId : m.clinic_ids?.[0] ?? clinics[0]?.id ?? '')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    if (!(amount > 0)) return toast.error('Enter the amount')
    setBusy(true)
    try {
      await db.table('expenses').insert({ org_id: org!.id, clinic_id: clinic, category: 'Salaries', vendor: m.full_name, member_id: m.id, period: format(month, 'yyyy-MM'), amount, method: method as never, spent_on: isoDate(), status: 'paid', description: `Salary for ${format(month, 'MMMM yyyy')}${absent ? ` (${absent} day${absent === 1 ? '' : 's'} absent)` : ''}` })
      toast.success(`Salary of ${money(amount)} recorded for ${m.full_name}`); onClose()
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`Pay ${m.full_name}`} subtitle={`Salary for ${format(month, 'MMMM yyyy')} · saved as a Salaries expense`}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => void save()}>Record {money(amount)}</Button></>}>
      <div className="space-y-3.5">
        {full > 0 && absent > 0 && <div className="rounded-2xl bg-cream/20 p-3 text-sm">{absent} day{absent === 1 ? '' : 's'} absent this month. Pro-rated: <b className="num">{money(prorated)}</b> <button className="ml-1 text-accent-text" onClick={() => setAmount(prorated)}>Use this</button></div>}
        <div><Label required>Amount ₹</Label><Input type="number" min={0} value={amount || ''} onChange={(e) => setAmount(Number(e.target.value))} /></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><Label>Paid via</Label><Select value={method} onChange={(e) => setMethod(e.target.value)} options={['bank', 'upi', 'cash', 'cheque'].map((k) => ({ value: k, label: PAY_METHODS[k] }))} /></div>
          <div><Label>Branch</Label><Select value={clinic} onChange={(e) => setClinic(e.target.value)} options={clinics.map((c) => ({ value: c.id, label: c.name }))} /></div>
        </div>
      </div>
    </Modal>
  )
}
