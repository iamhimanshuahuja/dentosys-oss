/* Sending a file on WhatsApp as an attachment (not a link).
   The file goes from the browser to the `send-attachment` Edge Function, which forwards it to the clinic's provider
   from memory. It is never stored on our servers: only the message text and the file NAME are logged. */
import { db } from '@/data'
import { normPhone } from '@/lib/phone'

export const MAX_ATTACHMENT_BYTES = 6 * 1024 * 1024

/** File → base64 (no data: prefix). */
export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '')
    r.onerror = () => reject(new Error('Could not read the file'))
    r.readAsDataURL(blob)
  })
}

/** Shrink a photo to a WhatsApp-friendly JPEG (long side ≤ max). White background so transparent PNGs don't turn black. */
export async function prepareImage(file: File, max = 1280): Promise<Blob> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('That file is not a readable image')); i.src = url })
    const s = Math.min(1, max / Math.max(img.width, img.height))
    const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s)
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height)
    const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', 0.85))
    if (!blob) throw new Error('Could not prepare the image')
    return blob
  } finally { URL.revokeObjectURL(url) }
}

export interface AttachmentArgs {
  /** A patient (uses their number, honours their opt-outs, adds the automated-message notice)… */
  patient_id?: string
  /** …or a bare number for test messages. org_id is then required. */
  to?: string
  org_id?: string
  caption: string
  kind: string
  file: Blob
  file_name: string
  mime: string
}

/** Sends the file. Throws with a readable message if it can't. Resolves to the log status ('sent', 'queued', 'opted_out'). */
export async function sendAttachment(a: AttachmentArgs): Promise<string> {
  if (a.file.size > MAX_ATTACHMENT_BYTES) throw new Error('That file is too large (6 MB limit)')
  const data = await blobToBase64(a.file)
  const r = await db.fn.call<{ status?: string }>('send_attachment', {
    patient_id: a.patient_id ?? null, org_id: a.org_id ?? null, to: a.to ? normPhone(a.to) : null,
    caption: a.caption, kind: a.kind, file_name: a.file_name, mime: a.mime, data,
  })
  return r?.status ?? 'sent'
}
