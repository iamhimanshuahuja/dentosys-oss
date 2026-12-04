/* Queue → Add walk-in: a patient who came in without a booking gets a visit starting now and a token,
   without going through the Calendar. Check-in still runs through useCheckIn (health declaration first). */
import { useEffect, useMemo, useState } from 'react'
import { addMinutes } from 'date-fns'
import { toast } from 'sonner'
import { db } from '@/data'
import type { Appointment, Patient } from '@/data/types'
import { useTenant } from '@/app/tenant'
import { useList } from '@/lib/hooks'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/core'
import { Drawer } from '@/components/ui/overlay'
import { Label, Select } from '@/components/ui/form'
import { PatientPicker } from '@/components/PatientPicker'
import { PatientForm } from '@/modules/patients/PatientForm'
import { useT } from '@/lib/i18n'

export function WalkInDrawer({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (a: Appointment, p: Patient) => void }) {
  const { org, clinicId, clinics, members, membership } = useTenant()
  const [patient, setPatient] = useState<Patient | null>(null)
  const [newPatient, setNewPatient] = useState<string | null>(null)
  const [doctorId, setDoctorId] = useState('')
  const [typeId, setTypeId] = useState('')
  const [branch, setBranch] = useState('')
  const [saving, setSaving] = useState(false)
  const { t } = useT()
  const types = useList('appointment_types', { filters: [{ column: 'is_active', op: 'eq', value: true }] }, { enabled: open }).rows
  const doctors = useMemo(() => members.filter((m) => m.is_clinician && m.is_active && (!m.clinic_ids || !branch || m.clinic_ids.includes(branch))), [members, branch])

  useEffect(() => {
    if (!open) return
    setPatient(null); setTypeId('')
    setBranch(clinicId === 'all' ? clinics[0]?.id ?? '' : clinicId)
    setDoctorId(membership?.is_clinician ? membership.id : '')
  }, [open, clinicId, clinics, membership])
  useEffect(() => { if (!doctorId && doctors.length === 1) setDoctorId(doctors[0].id) }, [doctors, doctorId])

  const save = async () => {
    if (!patient) return toast.error('Choose or add the patient')
    if (!doctorId) return toast.error('Choose a doctor')
    setSaving(true)
    try {
      const now = new Date(); now.setSeconds(0, 0); now.setMinutes(now.getMinutes() - (now.getMinutes() % 5))
      const dur = types.find((t) => t.id === typeId)?.duration ?? 15
      const a = await db.table('appointments').insert({ org_id: org!.id, clinic_id: branch, patient_id: patient.id, doctor_id: doctorId, type_id: typeId || null,
        starts_at: now.toISOString(), ends_at: addMinutes(now, dur).toISOString(), status: 'scheduled', source: 'walk_in' } as Partial<Appointment>)
      onCreated(a, patient); onClose()
    } catch (e) { toast.error((e as Error).message) } finally { setSaving(false) }
  }

  return (
    <>
      <Drawer open={open} onClose={onClose} title={t('Add walk-in')} subtitle={t('Starts now and gets the next token')}
        footer={<><Button variant="ghost" onClick={onClose}>{t('Close')}</Button><Button variant="primary" loading={saving} onClick={() => void save()}>{t('Check in')}</Button></>}>
        <div className="space-y-4">
          <div><Label required>{t('Patient')}</Label><PatientPicker value={patient} onChange={setPatient} onCreate={(t) => setNewPatient(t)} autoFocus /></div>
          {clinics.length > 1 && <div><Label>{t('Branch')}</Label><Select value={branch} onChange={(e) => setBranch(e.target.value)} options={clinics.map((c) => ({ value: c.id, label: c.name }))} /></div>}
          <div><Label required>{t('Doctor')}</Label><Select value={doctorId} onChange={(e) => setDoctorId(e.target.value)} options={doctors.map((d) => ({ value: d.id, label: d.full_name ?? '' }))} placeholder="Select…" /></div>
          {types.length > 0 && (
            <div>
              <Label>{t('Visit type')}</Label>
              <div className="flex flex-wrap gap-1.5">
                {types.map((t) => (
                  <button key={t.id} type="button" onClick={() => setTypeId(typeId === t.id ? '' : t.id)}
                    className={cn('flex min-h-9 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition', typeId === t.id ? 'border-transparent bg-accent text-accent-ink' : 'hairline text-ink-2 hover:text-ink')}>
                    <span className="size-2 rounded-full" style={{ background: t.color }} />{t.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </Drawer>
      <PatientForm open={newPatient != null} initialName={newPatient ?? ''} onClose={() => setNewPatient(null)} onSaved={(p) => setPatient(p)} />
    </>
  )
}
