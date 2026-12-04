import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { addDays, addMinutes, differenceInMinutes, endOfDay, endOfMonth, endOfWeek, format, isSameDay, isSameMonth, isToday, parseISO, setHours, setMinutes, startOfDay, startOfMonth, startOfWeek } from 'date-fns'
import { AnimatePresence, motion } from 'framer-motion'
import { Ban, Check, ChevronLeft, ChevronRight, Plus, X, Globe } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import type { Appointment } from '@/data/types'
import { useTenant } from '@/app/tenant'
import { useIndex, useList, useMediaQuery } from '@/lib/hooks'
import { treatsPatients } from '@/config/permissions'
import { cn, fmtDateTime, fullName } from '@/lib/utils'
import { APPT_STATUS } from '@/config/status'
import { Avatar, Badge, Button, EmptyState, PageHeader } from '@/components/ui/core'
import { Tabs } from '@/components/ui/overlay'
import { AppointmentForm, type ApptDraft } from './AppointmentForm'
import { fmtPhone } from '@/lib/phone'
import { confirmRequest, declineRequest } from './requests'
import { BlockTimeDrawer, blockFor, useTimeBlocks } from './BlockTime'
import { useT } from '@/lib/i18n'
import { useConfirm } from '@/components/ui/overlay'
import type { TimeBlock } from '@/data/types'

const HOUR_PX = 72

export default function Calendar() {
  const [params, setParams] = useSearchParams()
  const isMobile = useMediaQuery('(max-width: 767px)')
  const { members, membership, can, cfg, clinicId } = useTenant()
  const [date, setDate] = useState(() => new Date())
  const view = (params.get('view') as 'day' | 'week' | 'month' | 'requests') ?? 'day'
  const confirm = useConfirm()
  const { t } = useT()
  const [blocking, setBlocking] = useState<{ doctorId?: string } | null>(null)
  const [groupBy, setGroupBy] = useState<'doctor' | 'chair'>('doctor')
  const [editing, setEditing] = useState<Appointment | null>(null)
  const [draft, setDraft] = useState<ApptDraft | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)

  const slot = Number(cfg('appointments', 'slot_minutes') ?? 15)
  const dayStart = Number(String(cfg('appointments', 'day_start') ?? '09:00').split(':')[0])
  const dayEnd = Number(String(cfg('appointments', 'day_end') ?? '20:00').split(':')[0])
  const hours = Array.from({ length: dayEnd - dayStart }, (_, i) => dayStart + i)
  const rangeStart = view === 'week' ? startOfWeek(date, { weekStartsOn: 1 }) : view === 'month' ? startOfWeek(startOfMonth(date), { weekStartsOn: 1 }) : startOfDay(date)
  const rangeEnd = view === 'week' ? endOfDay(addDays(rangeStart, 6)) : view === 'month' ? endOfWeek(endOfMonth(date), { weekStartsOn: 1 }) : endOfDay(date)
  const seeAll = can('appointments.view_all')

  const appts = useList('appointments', { filters: [
    { column: 'starts_at', op: 'gte', value: rangeStart.toISOString() }, { column: 'starts_at', op: 'lte', value: rangeEnd.toISOString() },
    ...(!seeAll && membership ? [{ column: 'doctor_id', op: 'eq' as const, value: membership.id }] : []),
  ], order: [{ column: 'starts_at' }] }, { scope: 'clinic' })
  // a doctor who can't see the whole calendar sees only the online requests booked with them
  const requests = useList('appointments', { filters: [{ column: 'status', op: 'eq', value: 'requested' },
    ...(!seeAll && membership ? [{ column: 'doctor_id', op: 'eq' as const, value: membership.id }] : [])], order: [{ column: 'starts_at' }] }, { scope: 'clinic' })
  const chairs = useList('chairs', { filters: [{ column: 'is_active', op: 'eq', value: true }] }, { scope: 'clinic' }).rows
  const types = useIndex(useList('appointment_types').rows)
  const ids = [...new Set([...appts.rows, ...requests.rows].map((a) => a.patient_id))]
  const P = useIndex(useList('patients', { filters: [{ column: 'id', op: 'in', value: ids }] }, { enabled: ids.length > 0 }).rows)
  const M = useIndex(members)

  // doctor columns: people who see patients and whose role writes clinical notes (owner or doctor-like roles; see 0032)
  const roles = useIndex(useList('roles').rows)
  const doctors = useMemo(() => members.filter((m) => treatsPatients(m, roles[m.role_id]) && m.is_active && (clinicId === 'all' || !m.clinic_ids || m.clinic_ids.includes(clinicId)) && (seeAll || m.id === membership?.id)), [members, clinicId, seeAll, membership, roles]) // eslint-disable-line react-hooks/exhaustive-deps
  const columns = groupBy === 'chair' && cfg('appointments', 'use_chairs') ? chairs.map((c) => ({ id: c.id, label: c.name, color: c.color, sub: '' })) : doctors.map((d) => ({ id: d.id, label: d.full_name ?? '', color: d.color, sub: d.title ?? '' }))
  const visible = appts.rows.filter((a) => a.status !== 'cancelled')
  // blocked time: the whole clinic's blocks, plus each visible doctor's own
  const blocks = useTimeBlocks(rangeStart, rangeEnd, view !== 'requests').filter((b) => seeAll || !b.doctor_id || b.doctor_id === membership?.id)
  const removeBlock = async (b: TimeBlock) => {
    if (!can('appointments.manage')) return
    if (!(await confirm({ title: `Remove “${b.reason}”?`, body: `${format(parseISO(b.starts_at), 'EEE d MMM, h:mm a')} – ${format(parseISO(b.ends_at), 'h:mm a')}. The time opens up for booking again.`, confirm: 'Remove block', danger: true }))) return
    await db.table('time_blocks').remove(b.id); toast.success('Block removed')
  }

  const move = async (a: Appointment, newStart: Date, colId: string) => {
    const dur = differenceInMinutes(parseISO(a.ends_at), parseISO(a.starts_at))
    const newEnd = addMinutes(newStart, dur)
    const patch: Partial<Appointment> = { starts_at: newStart.toISOString(), ends_at: newEnd.toISOString() }
    if (groupBy === 'doctor') patch.doctor_id = colId; else patch.chair_id = colId
    if (newStart.getTime() === parseISO(a.starts_at).getTime() && (patch.doctor_id ?? a.doctor_id) === a.doctor_id && (patch.chair_id ?? a.chair_id) === a.chair_id) return
    if (newStart < new Date() && a.status !== 'completed') return toast.error("Can't move an appointment into the past")
    // same clash rule as the booking form: the doctor (and the chair, if any) must be free unless double-booking is allowed
    if (!cfg('appointments', 'allow_overlap')) {
      const doctorId = patch.doctor_id ?? a.doctor_id, chairId = patch.chair_id ?? a.chair_id
      const { rows } = await db.table('appointments').list({ filters: [
        { column: 'starts_at', op: 'lt', value: newEnd.toISOString() }, { column: 'starts_at', op: 'gte', value: startOfDay(newStart).toISOString() }] })
      const clash = rows.find((x) => x.id !== a.id && !['cancelled', 'no_show'].includes(x.status) && parseISO(x.ends_at) > newStart
        && (x.doctor_id === doctorId || (!!chairId && x.chair_id === chairId)))
      if (clash) return toast.error(`That slot clashes with another appointment at ${format(parseISO(clash.starts_at), 'h:mm a')}. Double-booking is off in settings.`)
      const b = blockFor(blocks, newStart, newEnd, doctorId, a.clinic_id)
      if (b) return toast.error(`That time is blocked (${b.reason}, ${format(parseISO(b.starts_at), 'h:mm a')}–${format(parseISO(b.ends_at), 'h:mm a')}).`)
    }
    await db.table('appointments').update(a.id, patch)
    toast.success(`Moved to ${format(newStart, 'EEE h:mm a')}`, { action: { label: 'Undo', onClick: () => void db.table('appointments').update(a.id, { starts_at: a.starts_at, ends_at: a.ends_at, doctor_id: a.doctor_id, chair_id: a.chair_id }) } })
  }

  const decide = async (a: Appointment, ok: boolean) => { if (ok) await confirmRequest(a, P[a.patient_id]); else await declineRequest(a, P[a.patient_id]) }


  const top = (d: Date) => ((d.getHours() - dayStart) * 60 + d.getMinutes()) / 60 * HOUR_PX
  const nowTop = top(new Date())

  const block = (a: Appointment, compact = false) => {
    const s = parseISO(a.starts_at), e = parseISO(a.ends_at)
    const t = types[a.type_id ?? '']
    const color = t?.color ?? '#8DB0E3'
    const h = Math.max(22, (differenceInMinutes(e, s) / 60) * HOUR_PX - 3)
    return (
      <motion.button layout key={a.id} draggable={can('appointments.manage')} onDragStart={() => setDragId(a.id)} onDragEnd={() => setDragId(null)}
        initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} whileHover={{ zIndex: 20 }}
        onClick={(ev) => { ev.stopPropagation(); setEditing(a) }}
        className={cn('absolute inset-x-1 overflow-hidden rounded-xl px-2.5 py-1.5 text-left text-[11px] leading-tight shadow-sm', dragId === a.id && 'opacity-40', a.status === 'no_show' && 'opacity-50 line-through', a.status === 'requested' && 'outline-dashed outline-2 -outline-offset-2 outline-[rgb(var(--accent)/0.8)]')}
        style={{ top: top(s) + 1, height: h, background: `color-mix(in srgb, ${color} 22%, rgb(var(--surface)))`, borderLeft: `3px solid ${color}` }}>
        <div className="flex items-center justify-between gap-1"><span className="truncate font-medium text-ink">{fullName(P[a.patient_id]) || '…'}{a.status === 'requested' && <span className="ml-1.5 rounded bg-accent px-1 text-[11px] font-semibold text-accent-ink">Needs approval</span>}</span>{!compact && a.token_no ? <span className="rounded bg-black/10 px-1 num">#{a.token_no}</span> : null}</div>
        {h > 34 && <div className="truncate text-ink-2">{format(s, 'h:mm')}–{format(e, 'h:mm a')} · {t?.name ?? 'Visit'}</div>}
        {h > 52 && !compact && <div className="mt-0.5 flex items-center gap-1"><span className="size-1.5 rounded-full" style={{ background: APPT_STATUS[a.status].color }} /><span className="text-ink-2">{APPT_STATUS[a.status].label}</span>{a.source === 'online' && <Globe className="size-3 text-muted" />}</div>}
      </motion.button>
    )
  }

  const grid = (days: Date[], cols: { id: string; label: string; color?: string; sub: string }[], byDay: boolean) => (
    <div className="card overflow-hidden">
      <div className="scroll-x">
        <div style={{ minWidth: byDay ? 760 : Math.max(560, cols.length * 180 + 60) }}>
          {/* header */}
          <div className="sticky top-0 z-10 flex border-b hairline bg-surface/80 backdrop-blur">
            <div className="w-14 shrink-0" />
            {(byDay ? days.map((d) => ({ id: d.toISOString(), label: format(d, 'EEE d'), color: undefined, sub: '', d })) : cols.map((c) => ({ ...c, d: days[0] }))).map((c) => (
              <div key={c.id} className={cn('flex flex-1 items-center gap-2 px-3 py-3', byDay && isToday(c.d) && 'text-accent-text')}>
                {!byDay && <Avatar name={c.label} size={26} color={c.color} />}
                <div className="min-w-0"><div className="truncate text-[13px] font-medium">{c.label}</div>{c.sub && <div className="truncate text-[11px] text-muted">{c.sub}</div>}</div>
              </div>
            ))}
          </div>
          {/* body */}
          <div className="relative flex max-h-[calc(100dvh-260px)] overflow-y-auto">
            <div className="w-14 shrink-0">
              {hours.map((h) => <div key={h} style={{ height: HOUR_PX }} className="-translate-y-2 pr-2 text-right text-[11px] text-muted">{format(setHours(new Date(), h), 'h a')}</div>)}
            </div>
            {(byDay ? days.map((d) => ({ key: d.toISOString(), d, col: null as null | string })) : cols.map((c) => ({ key: c.id, d: days[0], col: c.id }))).map(({ key, d, col }) => {
              const list = visible.filter((a) => isSameDay(parseISO(a.starts_at), d) && (col == null || (groupBy === 'doctor' ? a.doctor_id === col : a.chair_id === col)))
              return (
                <div key={key} className="relative flex-1 border-l hairline" style={{ height: hours.length * HOUR_PX }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    const a = appts.rows.find((x) => x.id === dragId); if (!a) return
                    const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect()
                    const mins = Math.round(((e.clientY - r.top) / HOUR_PX) * 60 / slot) * slot
                    void move(a, addMinutes(setMinutes(setHours(startOfDay(d), dayStart), 0), mins), col ?? (groupBy === 'doctor' ? a.doctor_id : a.chair_id ?? ''))
                  }}
                  onClick={(e) => {
                    if (!can('appointments.manage')) return
                    const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect()
                    const mins = Math.floor(((e.clientY - r.top) / HOUR_PX) * 60 / slot) * slot
                    setDraft({ starts_at: addMinutes(setHours(startOfDay(d), dayStart), mins).toISOString(), ...(col ? (groupBy === 'doctor' ? { doctor_id: col } : { chair_id: col }) : {}) })
                  }}>
                  {hours.map((h) => <div key={h} style={{ height: HOUR_PX }} className="border-b border-dashed border-[rgb(var(--line)/0.05)] hover:bg-[rgb(var(--line)/0.02)]" />)}
                  {isToday(d) && nowTop > 0 && nowTop < hours.length * HOUR_PX && (
                    <div className="pointer-events-none absolute inset-x-0 z-10 flex items-center" style={{ top: nowTop }}><span className="-ml-1 size-2 rounded-full bg-accent" /><span className="h-px flex-1 bg-accent" /></div>
                  )}
                  {blocks.filter((b) => isSameDay(parseISO(b.starts_at), d) || (parseISO(b.starts_at) < startOfDay(d) && parseISO(b.ends_at) > startOfDay(d)))
                    .filter((b) => col == null ? (seeAll ? !b.doctor_id : true) : groupBy === 'doctor' ? (!b.doctor_id || b.doctor_id === col) : !b.doctor_id)
                    .map((b) => {
                      const s = new Date(Math.max(parseISO(b.starts_at).getTime(), setHours(startOfDay(d), dayStart).getTime()))
                      const e = new Date(Math.min(parseISO(b.ends_at).getTime(), setHours(startOfDay(d), dayEnd).getTime()))
                      if (e <= s) return null
                      return (
                        <button key={b.id} type="button" title={can('appointments.manage') ? 'Remove this block' : b.reason} onClick={(ev) => { ev.stopPropagation(); void removeBlock(b) }}
                          className="calendar-block absolute inset-x-1 overflow-hidden rounded-xl border border-dashed border-[rgb(var(--line)/0.18)] px-2.5 py-1.5 text-left text-[11px] text-muted"
                          style={{ top: top(s) + 1, height: Math.max(22, (differenceInMinutes(e, s) / 60) * HOUR_PX - 3) }}>
                          <span className="flex items-center gap-1 font-medium text-ink-2"><Ban className="size-3 shrink-0" /><span className="truncate">{b.reason}</span></span>
                        </button>
                      )
                    })}
                  <AnimatePresence>{list.map((a) => block(a, byDay))}</AnimatePresence>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )

  const monthDays = Array.from({ length: differenceInMinutes(rangeEnd, rangeStart) / 1440 + 1 | 0 }, (_, i) => addDays(rangeStart, i))
  const monthGrid = (
    <div className="card overflow-hidden p-2 sm:p-3">
      <div className="grid grid-cols-7 gap-1 pb-1 text-center text-[11px] text-muted">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d}>{d}</div>)}</div>
      <div className="grid grid-cols-7 gap-1">
        {monthDays.map((d) => {
          const list = visible.filter((a) => isSameDay(parseISO(a.starts_at), d))
          const blocked = blocks.filter((b) => parseISO(b.starts_at) < endOfDay(d) && parseISO(b.ends_at) > startOfDay(d))
          const out = !isSameMonth(d, date)
          return (
            <button key={d.toISOString()} type="button" onClick={() => { setDate(d); setParams({ view: 'day' }) }}
              className={cn('flex min-h-[64px] min-w-0 flex-col items-stretch rounded-xl border hairline p-1.5 text-left transition hover:bg-[rgb(var(--line)/0.04)] sm:min-h-[96px] sm:p-2', out && 'opacity-40', isToday(d) && 'border-accent/60')}>
              <span className={cn('text-xs num', isToday(d) && 'font-semibold text-accent-text')}>{format(d, 'd')}</span>
              {list.length > 0 && <span className="mt-auto truncate rounded-md bg-accent/15 px-1 text-[11px] num text-ink sm:mt-1">{list.length}<span className="hidden sm:inline"> visit{list.length === 1 ? '' : 's'}</span></span>}
              <span className="hidden sm:block">{list.slice(0, 2).map((a) => <span key={a.id} className="block truncate text-[11px] text-muted">{format(parseISO(a.starts_at), 'h:mm')} {fullName(P[a.patient_id])}</span>)}</span>
              {blocked.length > 0 && <span className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-muted"><Ban className="size-3 shrink-0" /><span className="hidden truncate sm:inline">{blocked[0].reason}</span></span>}
            </button>
          )
        })}
      </div>
    </div>
  )

  const mobileList = (
    <div className="space-y-2">
      {blocks.filter((b) => parseISO(b.starts_at) < endOfDay(date) && parseISO(b.ends_at) > startOfDay(date)).map((b) => (
        <button key={b.id} type="button" onClick={() => void removeBlock(b)} className="card flex w-full items-center gap-3 border border-dashed border-[rgb(var(--line)/0.18)] p-3 text-left text-sm text-muted">
          <Ban className="size-4 shrink-0" /><span className="min-w-0 flex-1 truncate">{b.reason}{b.doctor_id ? ` · ${M[b.doctor_id]?.full_name ?? ''}` : ' · whole clinic'}</span>
          <span className="shrink-0 text-xs num">{format(parseISO(b.starts_at), 'h:mm a')}–{format(parseISO(b.ends_at), 'h:mm a')}</span>
        </button>
      ))}
      {visible.length === 0 && <div className="card"><EmptyState title={t('No appointments')} body={t('Tap + to book one.')} /></div>}
      {visible.map((a) => (
        <button key={a.id} onClick={() => setEditing(a)} className="card flex w-full items-center gap-3 p-3 text-left">
          <div className="w-14 text-center"><div className="text-sm font-medium num">{format(parseISO(a.starts_at), 'h:mm')}</div><div className="text-[11px] text-muted">{format(parseISO(a.starts_at), 'a')}</div></div>
          <span className="h-10 w-1 rounded-full" style={{ background: types[a.type_id ?? '']?.color }} />
          <div className="min-w-0 flex-1"><div className="truncate font-medium">{fullName(P[a.patient_id])}</div><div className="truncate text-xs text-muted">{types[a.type_id ?? '']?.name} · {M[a.doctor_id]?.full_name}</div></div>
          <Badge tone={APPT_STATUS[a.status].tone}>{APPT_STATUS[a.status].label}</Badge>
        </button>
      ))}
    </div>
  )

  return (
    <div>
      <PageHeader title="Calendar" subtitle={view === 'requests' ? `${requests.count} online request${requests.count === 1 ? '' : 's'}` : view === 'week' ? `${format(rangeStart, 'd MMM')} – ${format(rangeEnd, 'd MMM yyyy')}` : view === 'month' ? format(date, 'MMMM yyyy') : format(date, 'EEEE, d MMMM yyyy')}
        actions={can('appointments.manage') && <>
          <Button variant="secondary" icon={<Ban className="size-4" />} onClick={() => setBlocking({})}>{t('Block time')}</Button>
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setDraft({})}>{t('Book')}</Button>
        </>} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs id="cal-view" value={view} onChange={(v) => setParams({ view: v })} items={[{ value: 'day', label: t('Day') }, { value: 'week', label: t('Week') }, { value: 'month', label: t('Month') }, { value: 'requests', label: t('Requests'), count: requests.count }]} />
        {view !== 'requests' && <>
          <div className="glass flex items-center rounded-full p-1">
            <Button variant="ghost" size="icon" aria-label={view === 'week' ? 'Previous week' : view === 'month' ? 'Previous month' : 'Previous day'} className="size-8" onClick={() => setDate(view === 'month' ? addDays(startOfMonth(date), -1) : addDays(date, view === 'week' ? -7 : -1))}><ChevronLeft className="size-4" /></Button>
            <button onClick={() => setDate(new Date())} className="px-3 text-sm">{t('Today')}</button>
            <Button variant="ghost" size="icon" aria-label={view === 'week' ? 'Next week' : view === 'month' ? 'Next month' : 'Next day'} className="size-8" onClick={() => setDate(view === 'month' ? addDays(endOfMonth(date), 1) : addDays(date, view === 'week' ? 7 : 1))}><ChevronRight className="size-4" /></Button>
          </div>
          <input type="date" value={format(date, 'yyyy-MM-dd')} onChange={(e) => e.target.value && setDate(parseISO(e.target.value))} className="field !w-auto !rounded-full !py-1.5" />
          {view === 'day' && cfg('appointments', 'use_chairs') && !isMobile && <Tabs id="cal-group" size="sm" value={groupBy} onChange={setGroupBy} items={[{ value: 'doctor', label: t('By doctor') }, { value: 'chair', label: t('By chair') }]} />}
          <div className="ml-auto hidden flex-wrap gap-3 text-[11px] text-muted lg:flex">{Object.values(types).slice(0, 6).map((t) => <span key={t.id} className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: t.color }} />{t.name}</span>)}</div>
        </>}
      </div>

      {view !== 'requests' && requests.rows.length > 0 && can('appointments.manage') && (
        <div className="card mb-4 border border-accent/40 p-4">
          <div className="mb-2 flex items-center gap-2 text-sm font-medium"><Globe className="size-4 text-accent-text" />{requests.rows.length} online booking{requests.rows.length === 1 ? '' : 's'} waiting for you to confirm
            {requests.rows.length > 3 && <button className="ml-auto text-xs text-accent-text" onClick={() => setParams({ view: 'requests' })}>See all</button>}</div>
          <div className="divide-y divide-[rgb(var(--line)/0.07)]">
            {requests.rows.slice(0, 3).map((a) => (
              <div key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                <Avatar name={fullName(P[a.patient_id])} size={32} />
                <div className="min-w-0 flex-1 basis-[calc(100%-44px)] sm:basis-0"><div className="truncate text-sm font-medium">{fullName(P[a.patient_id]) || '…'} <span className="text-xs font-normal text-muted">{fmtPhone(P[a.patient_id]?.phone)}</span></div>
                  <div className="truncate text-xs text-muted">{fmtDateTime(a.starts_at)} · {types[a.type_id ?? '']?.name ?? 'Visit'}{M[a.doctor_id] ? ` · ${M[a.doctor_id].full_name}` : ''}{a.notes ? ` · “${a.notes}”` : ''}</div></div>
                <div className="flex w-full justify-end gap-1.5 sm:w-auto">
                  <Button size="sm" variant="ghost" onClick={() => void decide(a, false)}>Decline</Button>
                  <Button size="sm" onClick={() => setEditing(a)}>Change time</Button>
                  <Button size="sm" variant="primary" icon={<Check className="size-4" />} onClick={() => void decide(a, true)}>Confirm</Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {view === 'requests' ? (
        <div className="space-y-2">
          {requests.rows.length === 0 && <div className="card"><EmptyState icon={<Globe />} title="No pending requests" body="Online bookings needing approval appear here." /></div>}
          <AnimatePresence>
            {requests.rows.map((a) => (
              <motion.div layout key={a.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 40 }} className="card flex flex-wrap items-center gap-4 p-4">
                <Avatar name={fullName(P[a.patient_id])} size={40} />
                <div className="min-w-0 flex-1 basis-[calc(100%-56px)] sm:basis-0"><div className="font-medium">{fullName(P[a.patient_id])} <span className="text-xs text-muted">{fmtPhone(P[a.patient_id]?.phone)}</span></div><div className="text-sm text-muted">{types[a.type_id ?? '']?.name ?? 'Visit'} · {fmtDateTime(a.starts_at)} · {M[a.doctor_id]?.full_name}</div>{a.notes && <div className="mt-1 text-xs text-ink-2">“{a.notes}”</div>}</div>
                <div className="flex w-full flex-wrap justify-end gap-2 sm:w-auto"><Button size="sm" variant="ghost" icon={<X className="size-4" />} onClick={() => void decide(a, false)}>Decline</Button><Button size="sm" variant="secondary" onClick={() => setEditing(a)}>Reschedule</Button><Button size="sm" variant="primary" icon={<Check className="size-4" />} onClick={() => void decide(a, true)}>Confirm</Button></div>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      ) : view === 'month' ? monthGrid : isMobile ? mobileList : view === 'week' ? grid(Array.from({ length: 7 }, (_, i) => addDays(rangeStart, i)), [], true) : grid([date], columns, false)}

      <BlockTimeDrawer open={!!blocking} onClose={() => setBlocking(null)} date={date} doctorId={blocking?.doctorId} />
      <AppointmentForm open={!!editing || !!draft} appointment={editing} draft={draft ?? undefined} onClose={() => { setEditing(null); setDraft(null) }} />
    </div>
  )
}
