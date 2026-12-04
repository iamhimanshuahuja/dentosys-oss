import { useMemo } from 'react'
import { useNavigate, useOutletContext } from 'react-router-dom'
import { addMonths, endOfDay, format, isSameMonth, parseISO, startOfDay, startOfMonth, subMonths } from 'date-fns'
import { motion } from 'framer-motion'
import { ArrowUpRight, BarChart3, CalendarPlus, ChevronRight, Clock, Crosshair, Sparkles, UserCheck } from 'lucide-react'
import { useSession } from '@/app/session'
import { useTenant } from '@/app/tenant'
import { useIndex, useList } from '@/lib/hooks'
import { cn, fmtTime, fullName, greeting, money, sum } from '@/lib/utils'
import { APPT_STATUS } from '@/config/status'
import { Avatar, Badge, Button, Card, CardHeader, Progress, Stagger } from '@/components/ui/core'
import { AnimatedNumber, BarChart, HBar } from '@/components/ui/charts'
import type { QuickKind } from '@/components/layout/QuickCreate'
import { useCheckIn } from '@/components/declaration/useCheckIn'
import { MedicalAlertChips } from '@/components/MedicalAlerts'

export default function Dashboard() {
  const nav = useNavigate()
  const { openQuick } = useOutletContext<{ openQuick: (k: QuickKind) => void }>()
  const { session } = useSession()
  const { org, clinic, can, has, membership, members, impersonating } = useTenant()
  const now = new Date()
  // a doctor without "see all doctors" sees only their own day; an owner who also treats patients sees the whole clinic
  const isDoctor = !can('appointments.view_all') && !!membership?.is_clinician
  const showRevenue = can('revenue.view') && has('billing')        // clinic-wide collections & chart (owners)
  const showDues = can('revenue.view') && has('billing')           // outstanding dues card (owners)
  // Doctors who are not owners see only what they collected on their own bills.
  const isDoctorView = !can('revenue.view') && !!membership?.is_clinician && can('billing.view') && has('billing')
  const monthStart = format(startOfMonth(now), 'yyyy-MM-dd')
  // all my bills, not only this month's: a payment received this month on an older bill counts too
  const myBills = useList('invoices', { filters: [{ column: 'doctor_id', op: 'eq', value: membership?.id ?? '' }] }, { scope: 'clinic', enabled: isDoctorView })
  const myMonthPay = useList('payments', { filters: [{ column: 'received_on', op: 'gte', value: monthStart }] }, { scope: 'clinic', enabled: isDoctorView })
  const myIds = new Set(myBills.rows.map((i) => i.id))
  const myCollected = sum(myMonthPay.rows.filter((p) => p.invoice_id && myIds.has(p.invoice_id)).map((p) => (p.kind === 'refund' ? -1 : 1) * Number(p.amount)))

  const today = useList('appointments', { filters: [{ column: 'starts_at', op: 'gte', value: startOfDay(now).toISOString() }, { column: 'starts_at', op: 'lte', value: endOfDay(now).toISOString() }, ...(isDoctor ? [{ column: 'doctor_id', op: 'eq' as const, value: membership!.id }] : [])], order: [{ column: 'starts_at' }] }, { scope: 'clinic' })
  const requests = useList('appointments', { filters: [{ column: 'status', op: 'eq', value: 'requested' }, ...(isDoctor ? [{ column: 'doctor_id', op: 'eq' as const, value: membership!.id }] : [])] }, { scope: 'clinic' })
  const yearStart = startOfMonth(subMonths(now, 11))
  const payments = useList('payments', { filters: [{ column: 'received_on', op: 'gte', value: format(yearStart, 'yyyy-MM-dd') }] }, { scope: 'clinic', enabled: showRevenue })
  const dues = useList('invoices', { filters: [{ column: 'balance', op: 'gt', value: 0 }, { column: 'status', op: 'in', value: ['issued', 'partial'] }] }, { scope: 'clinic', enabled: showDues })
  const newPats = useList('patients', { filters: [{ column: 'created_at', op: 'gte', value: startOfMonth(now).toISOString() }] }, { scope: 'clinic' })
  const patientIds = today.rows.map((a) => a.patient_id)
  const pats = useList('patients', { filters: [{ column: 'id', op: 'in', value: patientIds }] }, { enabled: patientIds.length > 0 })
  const types = useList('appointment_types').rows
  const P = useIndex(pats.rows), T = useIndex(types), M = useIndex(members)

  const target = Number((org?.settings as { monthly_target?: number })?.monthly_target ?? 900000)
  const monthly = useMemo(() => Array.from({ length: 12 }, (_, i) => {
    const m = addMonths(yearStart, i)
    const v = sum(payments.rows.filter((p) => p.kind !== 'refund' && isSameMonth(parseISO(p.received_on), m)).map((p) => p.amount))
    return { label: format(m, 'MMM'), value: v, highlight: i === 11 }
  }), [payments.rows, yearStart])
  const thisMonth = monthly[11]?.value ?? 0
  const lastMonth = monthly[10]?.value ?? 0
  const growth = lastMonth ? Math.round(((thisMonth - lastMonth) / lastMonth) * 100) : 0
  const outstanding = sum(dues.rows.map((d) => d.balance))
  const active = today.rows.filter((a) => !['cancelled'].includes(a.status))
  const done = active.filter((a) => a.status === 'completed').length
  const waiting = active.filter((a) => a.status === 'checked_in').length
  const next = active.find((a) => ['confirmed', 'scheduled', 'checked_in'].includes(a.status) && parseISO(a.ends_at) >= now)

  const stages = (['requested', 'confirmed', 'checked_in', 'in_progress', 'completed', 'no_show'] as const).map((s) => ({ s, n: s === 'requested' ? requests.count : active.filter((a) => a.status === s).length }))
  const maxStage = Math.max(1, ...stages.map((x) => x.n))

  const leaderboard = useMemo(() => {
    const byDoc: Record<string, number> = {}
    // collections attributed by invoice doctor are computed in reports; here we use today's + month's completed appts count
    return members.filter((m) => m.is_clinician).map((m) => ({ m, n: byDoc[m.id] ?? 0 }))
  }, [members])
  const monthAppts = useList('appointments', { filters: [{ column: 'starts_at', op: 'gte', value: startOfMonth(now).toISOString() }, { column: 'status', op: 'eq', value: 'completed' }] }, { scope: 'clinic' })
  const board = leaderboard.map((x) => ({ ...x, n: monthAppts.rows.filter((a) => a.doctor_id === x.m.id).length })).sort((a, b) => b.n - a.n).slice(0, 4)

  const { checkIn: startCheckIn, modal: checkInModal } = useCheckIn()
  const checkIn = (id: string) => { const a = today.rows.find((x) => x.id === id); if (a) startCheckIn(a) }

  const firstName = (impersonating?.name ?? session?.user.full_name ?? '').replace(/^Dr\.?\s*/, '').split(' ')[0]

  return (
    <div>
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-medium tracking-tight md:text-[32px]"><span className="accent-underline">{greeting(now)}, {firstName}</span></h1>
          <p className="mt-1.5 text-sm text-muted">{clinic?.name ?? org?.name} · {format(now, 'EEE d MMM')} · {active.length} appointment{active.length === 1 ? '' : 's'} today{requests.count ? `, ${requests.count} request${requests.count > 1 ? 's' : ''} to approve` : ''}</p>
        </div>
        <div className="flex gap-2">
          {can('reports.view') && <Button variant="secondary" size="sm" icon={<BarChart3 className="size-4" />} onClick={() => nav('/app/reports')}>Reports</Button>}
          {can('appointments.manage') && <Button variant="primary" size="sm" icon={<CalendarPlus className="size-4" />} onClick={() => openQuick('appointment')}>New appointment</Button>}
        </div>
      </motion.div>

      <Stagger className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {showRevenue ? (
          <Card tint="blue" hover className="col-span-2 p-5 sm:col-span-1">
            <div className="text-xs text-ink-2">Collected this month</div>
            <div className="mt-1 text-[28px] font-medium"><AnimatedNumber value={thisMonth} format={(n) => money(n, { compact: true })} /></div>
            <Progress className="mt-3" value={(thisMonth / target) * 100} color="rgb(var(--ink))" height={5} />
            <div className="mt-2 flex items-center gap-2 text-[11px] text-ink-2"><span>{Math.round((thisMonth / target) * 100)}% of {money(target, { compact: true })} target</span>
              <span className={cn('flex items-center', growth >= 0 ? 'text-accent-text' : 'text-rose')}><ArrowUpRight className={cn('size-3', growth < 0 && 'rotate-90')} />{growth >= 0 ? '+' : ''}{growth}% vs last month</span></div>
          </Card>
        ) : isDoctorView ? (
          <Card tint="blue" hover className="col-span-2 p-5 sm:col-span-1"><div className="text-xs text-ink-2">My collections this month</div><div className="mt-1 text-[28px] font-medium"><AnimatedNumber value={myCollected} format={(n) => money(n, { compact: true })} /></div><div className="mt-2 text-[11px] text-ink-2">Payments received on your bills</div></Card>
        ) : (
          <Card tint="blue" hover className="col-span-2 p-5 sm:col-span-1"><div className="text-xs text-ink-2">Completed this month</div><div className="mt-1 text-[28px] font-medium"><AnimatedNumber value={monthAppts.rows.filter((a) => !isDoctor || a.doctor_id === membership?.id).length} /></div><div className="mt-2 text-[11px] text-ink-2">visits</div></Card>
        )}
        <Card tint="olive" hover className="p-5 cursor-pointer" onClick={() => nav('/app/calendar')}>
          <div className="text-xs text-ink-2">{isDoctor ? 'My patients today' : 'Appointments today'}</div>
          <div className="mt-1 text-[28px] font-medium"><AnimatedNumber value={active.length} /></div>
          <div className="mt-2 text-[11px] text-ink-2">{done} done · {waiting} waiting</div>
        </Card>
        {showDues ? (
          <Card tint="clay" hover className="p-5 cursor-pointer" onClick={() => nav('/app/billing?tab=dues')}>
            <div className="text-xs text-ink-2">Outstanding dues</div>
            <div className="mt-1 text-[28px] font-medium"><AnimatedNumber value={outstanding} format={(n) => money(n, { compact: true })} /></div>
            <div className="mt-2 text-[11px] text-ink-2">{dues.count} unpaid invoice{dues.count === 1 ? '' : 's'}</div>
          </Card>
        ) : (
          <Card tint="clay" hover className="p-5"><div className="text-xs text-ink-2">Online requests</div><div className="mt-1 text-[28px] font-medium"><AnimatedNumber value={requests.count} /></div><div className="mt-2 text-[11px] text-ink-2">awaiting approval</div></Card>
        )}
        <Card hover className="col-span-2 p-5 sm:col-span-1">
          <div className="text-xs text-ink-2">New patients</div>
          <div className="mt-1 text-[28px] font-medium"><AnimatedNumber value={newPats.count} /></div>
          <div className="mt-2 text-[11px] text-ink-2">this month · {active.filter((a) => a.source === 'online' || a.source === 'portal').length} booked online today</div>
        </Card>
      </Stagger>

      <Stagger className="mt-3 grid gap-3 xl:grid-cols-[1.75fr_1fr]">
        {showRevenue ? (
          <Card className="pb-5">
            <CardHeader title="Collections" subtitle="Last 12 months against the monthly target"
              action={<div className="flex items-center gap-4 text-[11px] text-muted"><span className="flex items-center gap-1.5"><span className="size-2 rounded-sm bg-sky" />Collected</span><span className="flex items-center gap-1.5"><span className="w-3 border-t border-dashed border-[rgb(var(--line)/0.5)]" />Target {money(target, { compact: true })}</span></div>} />
            <div className="px-5 pt-5"><BarChart data={monthly} target={target} format={(n) => money(n)} height={210} /></div>
          </Card>
        ) : <TodayList className="" rows={active} P={P} T={T} M={M} onOpen={(id) => nav(`/app/patients/${id}`)} />}
        <Card className="pb-3">
          <CardHeader title="Today by status" subtitle="Where every patient is right now" action={<button onClick={() => nav('/app/queue')} className="flex items-center text-[11px] text-muted hover:text-ink">Queue<ChevronRight className="size-3.5" /></button>} />
          <div className="px-5 pt-3">
            {stages.map(({ s, n }) => <HBar key={s} label={APPT_STATUS[s].label} sub={`${n} patient${n === 1 ? '' : 's'}`} value={n} max={maxStage} color={APPT_STATUS[s].color} right={String(n)} />)}
          </div>
        </Card>
      </Stagger>

      <Stagger className="mt-3 grid gap-3 lg:grid-cols-3">
        <Card tint="olive" className="p-5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-ink-2"><Crosshair className="size-3.5" />Next up</div>
          {next ? <>
            <div className="mt-2 text-xl font-medium">{fullName(P[next.patient_id]) || '…'}</div>
            <div className="mt-0.5 text-xs text-ink-2">{T[next.type_id ?? '']?.name ?? 'Visit'} · {fmtTime(next.starts_at)} · {M[next.doctor_id]?.full_name}</div>
            <MedicalAlertChips patient={P[next.patient_id]} className="mt-2" />
            {next.notes && <p className="mt-2 text-sm text-ink-2">“{next.notes}”</p>}
            <div className="mt-4 flex gap-2">
              {next.status !== 'checked_in' && can('queue.manage') && <Button size="sm" variant="primary" icon={<UserCheck className="size-4" />} onClick={() => void checkIn(next.id)}>Check in</Button>}
              <Button size="sm" variant="secondary" onClick={() => nav(`/app/patients/${next.patient_id}`)}>Open record</Button>
            </div>
          </> : <div className="mt-3 text-sm text-ink-2">No more patients today. <Sparkles className="inline size-4 text-accent-text" /></div>}
        </Card>
        {showRevenue ? <TodayList rows={active} P={P} T={T} M={M} onOpen={(id) => nav(`/app/patients/${id}`)} /> : <Card className="p-5"><CardHeader className="!p-0" title="Online requests" subtitle={`${requests.count} waiting`} /><Button className="mt-4" size="sm" onClick={() => nav('/app/calendar?view=requests')}>Review requests</Button></Card>}
        <Card className="pb-3">
          <CardHeader title="Leaderboard" subtitle="Completed visits this month" action={can('reports.view') ? <button onClick={() => nav('/app/reports?tab=doctors')} className="flex items-center text-[11px] text-muted hover:text-ink">Team<ChevronRight className="size-3.5" /></button> : undefined} />
          <div className="mt-2 space-y-1 px-3">
            {board.map(({ m, n }, i) => (
              <motion.div key={m.id} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.2 + i * 0.06 }} className="flex items-center gap-3 rounded-xl px-2 py-2">
                <span className="w-4 text-xs text-muted num">{i + 1}</span>
                <Avatar name={m.full_name} size={32} color={m.color} />
                <div className="min-w-0 flex-1"><div className="truncate text-sm">{m.full_name}</div><div className="text-[11px] text-muted">{m.title}</div></div>
                <div className="text-sm font-medium num">{n}</div>
              </motion.div>
            ))}
          </div>
        </Card>
      </Stagger>
      {checkInModal}
    </div>
  )
}

function TodayList({ rows, P, T, M, onOpen, className }: { rows: import('@/data/types').Appointment[]; P: Record<string, import('@/data/types').Patient>; T: Record<string, import('@/data/types').AppointmentType>; M: Record<string, import('@/data/types').Membership>; onOpen: (id: string) => void; className?: string }) {
  const upcoming = rows.filter((a) => !['completed', 'no_show'].includes(a.status)).slice(0, 6)
  return (
    <Card className={cn('pb-3', className)}>
      <CardHeader title="Today" subtitle={`${upcoming.length} still to see`} />
      <div className="mt-2 space-y-0.5 px-3">
        {upcoming.length === 0 && <div className="px-2 py-6 text-center text-sm text-muted">All caught up</div>}
        {upcoming.map((a, i) => (
          <motion.button key={a.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 + i * 0.04 }} onClick={() => onOpen(a.patient_id)}
            className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition hover:bg-[rgb(var(--line)/0.05)]">
            <span className="h-8 w-1 rounded-full" style={{ background: T[a.type_id ?? '']?.color ?? 'rgb(var(--sky))' }} />
            <div className="min-w-0 flex-1"><div className="truncate text-sm">{fullName(P[a.patient_id]) || '…'}</div><div className="flex items-center gap-1 text-[11px] text-muted"><Clock className="size-3" />{fmtTime(a.starts_at)} · {T[a.type_id ?? '']?.name ?? 'Visit'} · {M[a.doctor_id]?.full_name?.replace('Dr. ', 'Dr ')}</div></div>
            <Badge tone={APPT_STATUS[a.status].tone}>{APPT_STATUS[a.status].label}</Badge>
          </motion.button>
        ))}
      </div>
    </Card>
  )
}
