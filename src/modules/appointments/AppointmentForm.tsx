import { Link } from 'react-router-dom'
import { useEffect, useMemo, useState } from 'react'
import { addMinutes, format, parseISO } from 'date-fns'
import { AlertTriangle, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import type { Appointment, AppointmentStatus, Patient } from '@/data/types'
import { useTenant } from '@/app/tenant'
import { useList } from '@/lib/hooks'
import { cn, fullName } from '@/lib/utils'
import { APPT_STATUS } from '@/config/status'
import { Button } from '@/components/ui/core'
import { Drawer, Modal } from '@/components/ui/overlay'
import { Input, Label, Select, Textarea, Toggle } from '@/components/ui/form'
import { PatientPicker } from '@/components/PatientPicker'
import { PatientForm } from '@/modules/patients/PatientForm'
import { confirmRequest, declineRequest, notifyConfirmedAt } from './requests'
import { blockFor, useTimeBlocks } from './BlockTime'

const CANCEL_REASONS = ['Patient asked to cancel', 'Patient not reachable', 'Doctor unavailable', 'Rescheduled', 'Clinic closed', 'Other']

export interface ApptDraft { starts_at?: string; doctor_id?: string; chair_id?: string; patient?: Patient | null; clinic_id?: string }

export function AppointmentForm({ open, onClose, appointment, draft }: { open: boolean; onClose: () => void; appointment?: Appointment | null; draft?: ApptDraft }) {
  const { org, clinicId, clinics, members, cfg, membership, can } = useTenant()
  const [patient, setPatient] = useState<Patient | null>(null)
  const [newPatient, setNewPatient] = useState<string | null>(null)
  const [f, setF] = useState({ clinic_id: '', doctor_id: '', type_id: '', chair_id: '', date: '', time: '', duration: 30, status: 'confirmed' as AppointmentStatus, notes: '' })
  const [saving, setSaving] = useState(false)
  const types = useList('appointment_types', { filters: [{ column: 'is_active', op: 'eq', value: true }] }).rows
  const chairs = useList('chairs', { filters: [{ column: 'clinic_id', op: 'eq', value: f.clinic_id }] }, { enabled: !!f.clinic_id }).rows
  const doctors = useMemo(() => members.filter((m) => m.is_clinician && m.is_active && (!m.clinic_ids || !f.clinic_id || m.clinic_ids.includes(f.clinic_id))), [members, f.clinic_id])
  const dayAppts = useList('appointments', { filters: [{ column: 'starts_at', op: 'gte', value: f.date ? `${f.date}T00:00` : '' }, { column: 'starts_at', op: 'lte', value: f.date ? `${f.date}T23:59` : '' }] }, { enabled: !!f.date && open }).rows

  useEffect(() => {
    if (!open) return
    if (appointment) {
      const s = parseISO(appointment.starts_at)
      setF({ clinic_id: appointment.clinic_id, doctor_id: appointment.doctor_id, type_id: appointment.type_id ?? '', chair_id: appointment.chair_id ?? '', date: format(s, 'yyyy-MM-dd'), time: format(s, 'HH:mm'),
        duration: Math.round((parseISO(appointment.ends_at).getTime() - s.getTime()) / 60000), status: appointment.status, notes: appointment.notes ?? '' })
      void db.table('patients').get(appointment.patient_id).then(setPatient)
    } else {
      const s = draft?.starts_at ? parseISO(draft.starts_at) : addMinutes(new Date(), 30 - (new Date().getMinutes() % 15))
      const cid = draft?.clinic_id ?? (clinicId === 'all' ? clinics[0]?.id ?? '' : clinicId)
      const isDoctor = membership?.is_clinician
      setF({ clinic_id: cid, doctor_id: draft?.doctor_id ?? (isDoctor ? membership.id : ''), type_id: '', chair_id: draft?.chair_id ?? '', date: format(s, 'yyyy-MM-dd'), time: format(s, 'HH:mm'), duration: 30, status: 'confirmed', notes: '' })
      setPatient(draft?.patient ?? null)
    }
  }, [open, appointment, draft, clinicId, clinics, membership])

  const start = f.date && f.time ? new Date(`${f.date}T${f.time}`) : null
  const end = start ? addMinutes(start, Number(f.duration) || 15) : null
  const conflicts = useMemo(() => {
    if (!start || !end) return []
    return dayAppts.filter((a) => a.id !== appointment?.id && !['cancelled', 'no_show'].includes(a.status) &&
      (a.doctor_id === f.doctor_id || (f.chair_id && a.chair_id === f.chair_id)) && parseISO(a.starts_at) < end && parseISO(a.ends_at) > start)
  }, [dayAppts, start, end, f.doctor_id, f.chair_id, appointment])
  const dayStartD = f.date ? new Date(`${f.date}T00:00`) : new Date()
  const blocks = useTimeBlocks(dayStartD, new Date(dayStartD.getTime() + 86399999), !!f.date && open)
  const blocked = start && end && f.doctor_id ? blockFor(blocks, start, end, f.doctor_id, f.clinic_id) : undefined

  const set = (k: keyof typeof f, v: string | number) => setF((s) => ({ ...s, [k]: v }))

  const save = async () => {
    if (!patient) return toast.error('Choose a patient')
    if (!f.doctor_id) return toast.error('Choose a doctor')
    if (!start || !end) return toast.error('Pick date & time')
    if (conflicts.length && !cfg('appointments', 'allow_overlap')) return toast.error('This slot clashes with another appointment')
    if (blocked && !cfg('appointments', 'allow_overlap') && !(appointment && appointment.starts_at === start.toISOString())) return toast.error(`That time is blocked (${blocked.reason}). Remove the block on the calendar first.`)
    setSaving(true)
    try {
      const payload: Partial<Appointment> = { clinic_id: f.clinic_id, patient_id: patient.id, doctor_id: f.doctor_id, type_id: f.type_id || null, chair_id: f.chair_id || null,
        starts_at: start.toISOString(), ends_at: end.toISOString(), status: f.status, notes: f.notes }
      const wasRequest = appointment?.status === 'requested' && f.status === 'requested'
      if (wasRequest) payload.status = 'confirmed'   // "Save & confirm"
      if (appointment) await db.table('appointments').update(appointment.id, payload)
      if (appointment && wasRequest) {
        const sent = await notifyConfirmedAt(start.toISOString(), start.toISOString() !== parseISO(appointment.starts_at).toISOString(), patient)
        toast.success(sent ? `Confirmed for ${format(start, 'EEE d MMM, h:mm a')} · patient told on WhatsApp` : `Confirmed for ${format(start, 'EEE d MMM, h:mm a')}`)
        onClose(); return
      }
      else {
        await db.table('appointments').insert({ ...payload, org_id: org!.id, source: 'staff' })
        void db.fn.call('send_message', { patient_id: patient.id, channel: 'whatsapp', to: patient.phone, body: `Hi ${patient.first_name}, your appointment is confirmed for ${format(start, 'EEE d MMM, h:mm a')}.` })
      }
      toast.success(appointment ? 'Appointment updated' : `Booked ${patient.first_name} · ${format(start, 'EEE d MMM, h:mm a')}`)
      onClose()
    } catch (e) { toast.error((e as Error).message) } finally { setSaving(false) }
  }

  // cancelling asks why (kept in cancel_reason, shown in the patient's history) and can tell the patient on WhatsApp
  const [cancelOpen, setCancelOpen] = useState(false)
  const [cx, setCx] = useState({ reason: CANCEL_REASONS[0], other: '', notify: true })
  const cancel = async () => {
    if (!appointment) return
    const reason = cx.reason === 'Other' ? cx.other.trim() || 'Other' : cx.reason
    setSaving(true)
    try {
      await db.table('appointments').update(appointment.id, { status: 'cancelled', cancel_reason: reason })
      if (cx.notify && patient?.phone) {
        const when = format(parseISO(appointment.starts_at), 'EEE d MMM, h:mm a')
        void db.fn.call('send_message', { patient_id: patient.id, channel: 'whatsapp', to: patient.phone,
          body: `Hi ${patient.first_name}, your appointment on ${when} has been cancelled. Please reply or call us to book a new time.` })
      }
      toast.success(cx.notify && patient?.phone ? 'Appointment cancelled · patient told on WhatsApp' : 'Appointment cancelled')
      setCancelOpen(false); onClose()
    } catch (e) { toast.error((e as Error).message) } finally { setSaving(false) }
  }

  return (
    <>
      <Drawer open={open} onClose={onClose} title={appointment ? 'Appointment' : 'New appointment'} subtitle={start ? format(start, 'EEEE, d MMMM · h:mm a') : undefined}
        footer={<>
          {appointment && can('appointments.manage') && <Button variant="ghost" className="mr-auto text-rose" icon={<Trash2 className="size-4" />} onClick={() => { setCx({ reason: CANCEL_REASONS[0], other: '', notify: true }); setCancelOpen(true) }}>Cancel</Button>}
          <Button variant="ghost" onClick={onClose}>Close</Button>
          {can('appointments.manage') && <Button variant="primary" loading={saving} onClick={() => void save()}>{appointment?.status === 'requested' ? 'Save & confirm' : appointment ? 'Save' : 'Book appointment'}</Button>}
        </>}>
        <div className="space-y-4">
          {appointment?.status === 'requested' && can('appointments.manage') && (
            <div className="rounded-2xl border border-accent/40 bg-accent/10 p-3.5 text-sm">
              <div className="font-medium">Booked online · waiting for your confirmation</div>
              <p className="mt-0.5 text-xs text-ink-2">Confirm the time the patient picked, or change the date / time below and press <b>Save &amp; confirm</b>. The patient gets a WhatsApp message either way.</p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <Button size="sm" variant="primary" onClick={() => void confirmRequest(appointment, patient).then(onClose)}>Confirm {format(parseISO(appointment.starts_at), 'h:mm a')}</Button>
                <Button size="sm" variant="ghost" onClick={() => void declineRequest(appointment, patient).then(onClose)}>Decline</Button>
              </div>
            </div>
          )}
          <div><Label required>Patient</Label><PatientPicker value={patient} onChange={setPatient} onCreate={(t) => setNewPatient(t)} autoFocus={!appointment} /></div>
          {patient && (patient.allergies?.length > 0 || patient.medical_conditions?.length > 0) && (
            <div className="flex items-start gap-2 rounded-xl bg-rose/10 px-3 py-2 text-xs text-rose"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" /><span>{[...patient.allergies.map((a) => `Allergic: ${a}`), ...patient.medical_conditions].join(' · ')}</span></div>
          )}
          <div>
            <Label>Appointment type</Label>
            <div className="flex flex-wrap gap-1.5">
              {types.map((t) => (
                <button key={t.id} type="button" onClick={() => setF((s) => ({ ...s, type_id: t.id, duration: t.duration }))}
                  className={cn('flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition', f.type_id === t.id ? 'border-transparent bg-accent text-accent-ink' : 'hairline text-ink-2 hover:text-ink')}>
                  <span className="size-2 rounded-full" style={{ background: t.color }} />{t.name}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {clinics.length > 1 && <div className="col-span-2"><Label>Branch</Label><Select value={f.clinic_id} onChange={(e) => set('clinic_id', e.target.value)} options={clinics.map((c) => ({ value: c.id, label: c.name }))} /></div>}
            <div><Label required>Doctor</Label><Select value={f.doctor_id} onChange={(e) => set('doctor_id', e.target.value)} options={doctors.map((d) => ({ value: d.id, label: d.full_name ?? '' }))} placeholder="Select…" /></div>
            {cfg('appointments', 'use_chairs') ? <div><Label>Chair</Label><Select value={f.chair_id} onChange={(e) => set('chair_id', e.target.value)} options={chairs.map((c) => ({ value: c.id, label: c.name }))} placeholder="Any" /></div> : <div />}
            <div><Label required>Date</Label><Input type="date" value={f.date} onChange={(e) => set('date', e.target.value)} /></div>
            <div><Label required>Time</Label><Input type="time" step={300} value={f.time} onChange={(e) => set('time', e.target.value)} /></div>
            <div><Label>Duration</Label><Select value={String(f.duration)} onChange={(e) => set('duration', Number(e.target.value))} options={[10, 15, 20, 30, 40, 45, 60, 75, 90, 120].map((m) => ({ value: String(m), label: `${m} min` }))} /></div>
            <div><Label>Status</Label><Select value={f.status} onChange={(e) => set('status', e.target.value)} options={Object.entries(APPT_STATUS).map(([k, v]) => ({ value: k, label: v.label }))} /></div>
          </div>
          {conflicts.length > 0 && (
            <div className="flex items-start gap-2 rounded-xl bg-cream/15 px-3 py-2 text-xs text-cream">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              <span>Overlaps with {conflicts.length} appointment{conflicts.length > 1 ? 's' : ''} ({conflicts.map((c) => format(parseISO(c.starts_at), 'h:mm a')).join(', ')}).{!cfg('appointments', 'allow_overlap') && ' Double-booking is disabled in settings.'}</span>
            </div>
          )}
          {blocked && (
            <div className="flex items-start gap-2 rounded-xl bg-cream/15 px-3 py-2 text-xs text-cream">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              <span>This time is blocked: {blocked.reason} ({format(parseISO(blocked.starts_at), 'h:mm a')}–{format(parseISO(blocked.ends_at), 'h:mm a')}).</span>
            </div>
          )}
          <div><Label>Notes</Label><Textarea value={f.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Chief complaint, special instructions…" /></div>
          {appointment && patient && <Link to={`/app/patients/${patient.id}`} className="inline-block text-sm text-accent-text hover:underline">Open {fullName(patient)}'s record →</Link>}
        </div>
      </Drawer>
      <Modal open={cancelOpen} onClose={() => setCancelOpen(false)} title="Cancel this appointment?" subtitle={appointment ? format(parseISO(appointment.starts_at), 'EEEE, d MMM · h:mm a') : undefined}
        footer={<><Button variant="ghost" onClick={() => setCancelOpen(false)}>Keep it</Button><Button variant="danger" loading={saving} onClick={() => void cancel()}>Cancel appointment</Button></>}>
        <div className="space-y-4">
          <div><Label>Reason</Label><Select value={cx.reason} onChange={(e) => setCx({ ...cx, reason: e.target.value })} options={CANCEL_REASONS.map((r) => ({ value: r, label: r }))} /></div>
          {cx.reason === 'Other' && <div><Label>Details</Label><Input value={cx.other} maxLength={200} onChange={(e) => setCx({ ...cx, other: e.target.value })} placeholder="What happened?" autoFocus /></div>}
          {patient?.phone && <label className="flex items-center justify-between gap-3 text-sm"><span>Tell {patient.first_name} on WhatsApp</span><Toggle size="sm" label="Tell the patient on WhatsApp" checked={cx.notify} onChange={(v) => setCx({ ...cx, notify: v })} /></label>}
        </div>
      </Modal>
      <PatientForm open={newPatient != null} initialName={newPatient ?? ''} onClose={() => setNewPatient(null)} onSaved={(p) => setPatient(p)} />
    </>
  )
}
