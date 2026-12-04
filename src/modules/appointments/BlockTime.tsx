/* Blocked time on the calendar: lunch, leave, a surgery block or a meeting. A block is for one doctor or for the whole
   clinic, at one branch or all of them. Online booking never offers blocked time (public_slots / public_book, migration 0026),
   and staff bookings and drag-and-drop refuse it unless double-booking is allowed in settings. */
import { useEffect, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { toast } from 'sonner'
import { db } from '@/data'
import type { TimeBlock } from '@/data/types'
import { useTenant } from '@/app/tenant'
import { useList } from '@/lib/hooks'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/core'
import { Drawer } from '@/components/ui/overlay'
import { Input, Label, Select } from '@/components/ui/form'

export const BLOCK_REASONS = ['Lunch', 'Leave', 'Surgery', 'Meeting', 'Other']

/** blocks overlapping [from, to] that apply to the selected branch */
export function useTimeBlocks(from: Date, to: Date, enabled = true) {
  const { clinicId } = useTenant()
  const rows = useList('time_blocks', { filters: [{ column: 'starts_at', op: 'lte', value: to.toISOString() }, { column: 'ends_at', op: 'gte', value: from.toISOString() }], order: [{ column: 'starts_at' }] }, { enabled }).rows
  return rows.filter((b) => clinicId === 'all' || !b.clinic_id || b.clinic_id === clinicId)
}

/** does a block stop this doctor (or the whole clinic) between start and end? */
export const blockFor = (blocks: TimeBlock[], start: Date, end: Date, doctorId?: string | null, clinicId?: string | null) =>
  blocks.find((b) => (!b.doctor_id || b.doctor_id === doctorId) && (!b.clinic_id || !clinicId || b.clinic_id === clinicId)
    && parseISO(b.starts_at) < end && parseISO(b.ends_at) > start)

export function BlockTimeDrawer({ open, onClose, date, doctorId }: { open: boolean; onClose: () => void; date: Date; doctorId?: string }) {
  const { org, clinicId, clinics, members, membership, can } = useTenant()
  const seeAll = can('appointments.view_all')
  const [f, setF] = useState({ day: '', from: '13:00', to: '14:00', doctor: '', clinic: '', reason: 'Lunch', other: '', allDay: false })
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (!open) return
    setF({ day: format(date, 'yyyy-MM-dd'), from: '13:00', to: '14:00', doctor: doctorId ?? (seeAll ? '' : membership?.id ?? ''), clinic: clinicId === 'all' ? '' : clinicId, reason: 'Lunch', other: '', allDay: false })
  }, [open, date, doctorId, clinicId, seeAll, membership])
  const doctors = members.filter((m) => m.is_clinician && m.is_active && (seeAll || m.id === membership?.id))

  const save = async () => {
    const start = new Date(`${f.day}T${f.allDay ? '00:00' : f.from}`), end = new Date(`${f.day}T${f.allDay ? '23:59' : f.to}`)
    if (!f.day || isNaN(start.getTime()) || isNaN(end.getTime())) return toast.error('Pick the date and time')
    if (end <= start) return toast.error('The end time must be after the start')
    setSaving(true)
    try {
      await db.table('time_blocks').insert({ org_id: org!.id, clinic_id: f.clinic || null, doctor_id: f.doctor || null, starts_at: start.toISOString(), ends_at: end.toISOString(),
        reason: f.reason === 'Other' ? f.other.trim() || 'Blocked' : f.reason })
      toast.success(`Blocked ${format(start, 'EEE d MMM')}${f.allDay ? ' (all day)' : `, ${format(start, 'h:mm a')}–${format(end, 'h:mm a')}`}`)
      onClose()
    } catch (e) { toast.error((e as Error).message) } finally { setSaving(false) }
  }

  return (
    <Drawer open={open} onClose={onClose} title="Block time" subtitle="Nobody can book into blocked time, online or at the desk"
      footer={<><Button variant="ghost" onClick={onClose}>Close</Button><Button variant="primary" loading={saving} onClick={() => void save()}>Block time</Button></>}>
      <div className="space-y-4">
        <div>
          <Label>Reason</Label>
          <div className="flex flex-wrap gap-1.5">
            {BLOCK_REASONS.map((r) => (
              <button key={r} type="button" onClick={() => setF({ ...f, reason: r, allDay: r === 'Leave' ? true : f.allDay })}
                className={cn('min-h-9 rounded-full border px-3 py-1.5 text-xs transition', f.reason === r ? 'border-transparent bg-accent text-accent-ink' : 'hairline text-ink-2 hover:text-ink')}>{r}</button>
            ))}
          </div>
          {f.reason === 'Other' && <Input className="mt-2" maxLength={80} value={f.other} onChange={(e) => setF({ ...f, other: e.target.value })} placeholder="What is it for?" />}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2"><Label required>Date</Label><Input type="date" value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} /></div>
          <label className="col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-[rgb(var(--accent))]" checked={f.allDay} onChange={(e) => setF({ ...f, allDay: e.target.checked })} />All day</label>
          {!f.allDay && <>
            <div><Label required>From</Label><Input type="time" step={300} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></div>
            <div><Label required>To</Label><Input type="time" step={300} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></div>
          </>}
          <div className="col-span-2"><Label>Who</Label><Select value={f.doctor} onChange={(e) => setF({ ...f, doctor: e.target.value })}
            options={[...(seeAll ? [{ value: '', label: 'Whole clinic (every doctor)' }] : []), ...doctors.map((d) => ({ value: d.id, label: d.full_name ?? '' }))]} /></div>
          {clinics.length > 1 && <div className="col-span-2"><Label>Branch</Label><Select value={f.clinic} onChange={(e) => setF({ ...f, clinic: e.target.value })} options={[{ value: '', label: 'All branches' }, ...clinics.map((c) => ({ value: c.id, label: c.name }))]} /></div>}
        </div>
      </div>
    </Drawer>
  )
}
