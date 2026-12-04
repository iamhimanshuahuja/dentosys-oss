/* Online booking requests (status 'requested'): confirm, decline or confirm at a new time — and tell the patient on WhatsApp. */
import { format, parseISO } from 'date-fns'
import { toast } from 'sonner'
import { db } from '@/data'
import type { Appointment, Patient } from '@/data/types'

const when = (iso: string) => format(parseISO(iso), 'EEE d MMM, h:mm a')

async function notify(p: Pick<Patient, 'id' | 'first_name' | 'phone'> | undefined | null, body: string) {
  if (!p?.phone) return false
  try { await db.fn.call('send_message', { patient_id: p.id, channel: 'whatsapp', to: p.phone, body }); return true } catch { return false }
}

export async function confirmRequest(a: Appointment, p?: Pick<Patient, 'id' | 'first_name' | 'phone'> | null) {
  await db.table('appointments').update(a.id, { status: 'confirmed' })
  const sent = await notify(p, `Hi ${p?.first_name ?? ''}, your appointment on ${when(a.starts_at)} is confirmed ✅`)
  toast.success(sent ? 'Confirmed · patient told on WhatsApp' : 'Confirmed')
}

export async function declineRequest(a: Appointment, p?: Pick<Patient, 'id' | 'first_name' | 'phone'> | null) {
  await db.table('appointments').update(a.id, { status: 'cancelled', cancel_reason: 'Declined by clinic' })
  const sent = await notify(p, `Hi ${p?.first_name ?? ''}, sorry, the slot on ${when(a.starts_at)} isn't available. Please pick another time or call us.`)
  toast.success(sent ? 'Declined · patient told on WhatsApp' : 'Declined')
}

/** After the clinic moved a requested booking to another time and confirmed it. */
export async function notifyConfirmedAt(startsAt: string, moved: boolean, p?: Pick<Patient, 'id' | 'first_name' | 'phone'> | null) {
  return notify(p, moved
    ? `Hi ${p?.first_name ?? ''}, your appointment is confirmed for ${when(startsAt)} (we moved it from the time you asked for) ✅ Reply here if that doesn't suit you.`
    : `Hi ${p?.first_name ?? ''}, your appointment on ${when(startsAt)} is confirmed ✅`)
}
