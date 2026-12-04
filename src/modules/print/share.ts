import { toast } from 'sonner'
import { db } from '@/data'
import type { Organization } from '@/data/types'

export const appUrl = (org?: Pick<Organization, 'settings'> | null) => (String(org?.settings?.app_url ?? '') || window.location.origin).replace(/\/$/, '')
export const docUrl = (org: Pick<Organization, 'settings'> | null | undefined, kind: 'rx' | 'invoice', token: string) => `${appUrl(org)}/d/${kind}/${token}`

/** Indian numbers → wa.me format */
export function waNumber(phone?: string | null) {
  const d = (phone ?? '').replace(/\D/g, '')
  return d.length === 10 ? `91${d}` : d
}

/** Opens WhatsApp (app or web) with the message pre-filled — works without any API setup. */
export function openWhatsApp(phone: string | null | undefined, text: string) {
  window.open(`https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text)}`, '_blank', 'noopener')
}

/** Sends through the clinic's connected messaging provider (Settings → Messaging). */
export async function sendViaProvider(args: { patient_id: string; to?: string | null; body: string; kind: string; link?: string }) {
  try {
    const log = await db.fn.call<{ status?: string }>('send_message', { patient_id: args.patient_id, channel: 'whatsapp', to: args.to ?? null, body: args.body, kind: args.kind, link: args.link ?? '' })
    if (log?.status === 'queued') toast.message('Message logged', { description: 'No messaging provider is connected yet, so it is queued. Connect one in Settings → Messaging, or use “Open WhatsApp”.' })
    else toast.success('Sent on WhatsApp')
  } catch (e) { toast.error((e as Error).message) }
}
