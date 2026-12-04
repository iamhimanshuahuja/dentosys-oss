import { useNavigate } from 'react-router-dom'
import { AppointmentForm } from '@/modules/appointments/AppointmentForm'
import { PatientForm } from '@/modules/patients/PatientForm'

export type QuickKind = 'appointment' | 'patient'

export function QuickCreate({ kind, onClose }: { kind: QuickKind | null; onClose: () => void }) {
  const nav = useNavigate()
  return (
    <>
      <AppointmentForm open={kind === 'appointment'} onClose={onClose} />
      <PatientForm open={kind === 'patient'} onClose={onClose} onSaved={(p) => nav(`/app/patients/${p.id}`)} />
    </>
  )
}
