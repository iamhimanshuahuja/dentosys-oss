import { titleCaseName } from './utils'

/* UPI deep link (NPCI spec): any UPI app can scan the QR and pay the exact amount. */
export function upiLink({ vpa, name, amount, note }: { vpa: string; name?: string; amount?: number; note?: string }) {
  const p = new URLSearchParams({ pa: vpa.trim(), pn: (name ?? '').slice(0, 40), cu: 'INR' })
  if (amount && amount > 0) p.set('am', amount.toFixed(2))
  if (note) p.set('tn', note.slice(0, 60))
  return `upi://pay?${p.toString().replace(/\+/g, '%20')}`
}
export const isVpa = (s: string) => /^[\w.\-]{2,256}@[a-zA-Z][a-zA-Z0-9.]{1,64}$/.test(s.trim())

/** What the patient sees as the payment note in their UPI app. Each clinic can change it in Settings → Features → Invoices & payments. */
export const DEFAULT_UPI_NOTE = '{invoice} - {patient} - Payment'
/** UPI apps show about this many characters of the note. */
export const UPI_NOTE_LIMIT = 50

/** Fill the clinic's note template. {patient} is the patient's first name only, {invoice} the invoice number, {clinic} the clinic name.
 *  The default puts the invoice number first ("INV-3112 - Himanshu - Payment") so it is the first thing seen. Without an invoice
 *  number (a payment taken before the invoice exists) it reads "<name> - Payment". If the text is longer than the limit, the name
 *  is shortened first so the invoice number is never cut off. */
export function upiNote(template: string | null | undefined, v: { patient?: string | null; invoice?: string | null; clinic?: string | null }, limit = UPI_NOTE_LIMIT) {
  const first = titleCaseName((v.patient ?? '').trim().split(/\s+/)[0] ?? '')
  const invoice = (v.invoice ?? '').trim()
  let t = (template ?? '').trim() || DEFAULT_UPI_NOTE
  if (/\{invoice\}/i.test(t) && !invoice) t = first ? '{patient} - Payment' : '{clinic} - Payment'
  // UPI apps are fussy about symbols: keep letters (any script), digits, spaces and . , - /
  const clean = (x: string) => x.replace(/['’]/g, '').replace(/[^\p{L}\p{M}\p{N} .,\-/]/gu, ' ').replace(/\s+/g, ' ')
    .replace(/(\s*-\s*){2,}/g, ' - ').replace(/^\s*-\s*|\s*-\s*$/g, '').trim() // a dropped part must not leave "- -" behind
  const fill = (name: string) => clean(t.replace(/\{patient\}/gi, name).replace(/\{invoice\}/gi, invoice).replace(/\{clinic\}/gi, v.clinic ?? ''))
  for (const name of [first, first.slice(0, 1), '']) {
    const out = fill(name)
    if (out.length <= limit) return out
  }
  return fill('').slice(0, limit).trim()
}
