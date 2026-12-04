/* Check a patient in: gives a token, and (if switched on) asks for the health declaration first.
   Used by Today's queue and the dashboard so every check-in path behaves the same. */
import { useState } from 'react'
import { toast } from 'sonner'
import { db } from '@/data'
import { useTenant } from '@/app/tenant'
import type { Appointment } from '@/data/types'
import { DeclarationModal } from './DeclarationModal'

export function useCheckIn(names: (a: Appointment) => string = () => '') {
  const { has, cfg, can, org, clinics } = useTenant()
  const [pending, setPending] = useState<Appointment | null>(null)
  const ask = has('consents') && cfg<boolean>('consents', 'declaration_at_checkin') !== false && can('documents.manage')

  const finish = async (a: Appointment) => {
    const token = a.token_no ?? await db.fn.call<number>('next_number', { kind: 'token', clinic_id: a.clinic_id, org_id: a.org_id })
    await db.table('appointments').update(a.id, { status: 'checked_in', token_no: token })
    toast.success(`${names(a) || 'Patient'} checked in · token ${token}`)
    // Settings → Queue → Send the token number on WhatsApp at check-in (through the clinic's provider; skipped if none)
    if (has('messaging') && cfg<boolean>('queue', 'whatsapp_token') !== false && !a.token_no) {
      const p = await db.table('patients').get(a.patient_id).catch(() => null)
      if (p?.phone) {
        const where = clinics.find((c) => c.id === a.clinic_id)?.name ?? org?.name ?? 'the clinic'
        void db.fn.call('send_message', { patient_id: p.id, channel: 'whatsapp', to: p.phone, kind: 'token',
          body: `Hi ${p.first_name}, you are checked in at ${where}. Your token number is ${token}. Please wait in the waiting area; we will call you shortly.` }).catch(() => undefined)
      }
    }
  }
  const checkIn = (a: Appointment) => { if (ask) setPending(a); else void finish(a) }
  const done = () => { const a = pending; setPending(null); if (a) void finish(a) }

  const modal = pending && (
    <DeclarationModal open patientId={pending.patient_id} patientName={names(pending)} appointmentId={pending.id} source="checkin"
      saveLabel="Save & check in" onDone={done} onSkip={done} />
  )
  return { checkIn, modal }
}
