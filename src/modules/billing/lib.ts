import { addDays, differenceInCalendarDays, format, intervalToDuration, parseISO, startOfDay } from 'date-fns'
import { db } from '@/data'
import type { Coupon, Invoice } from '@/data/types'
import { sum } from '@/lib/utils'

/** Recompute paid/balance/status from payments, then the patient's running balance. */
export async function recalcInvoice(invoiceId: string): Promise<Invoice> {
  const inv = (await db.table('invoices').get(invoiceId))!
  const { rows } = await db.table('payments').list({ filters: [{ column: 'invoice_id', op: 'eq', value: invoiceId }] })
  const paid = sum(rows.map((p) => (p.kind === 'refund' ? -p.amount : p.amount)))
  const balance = Math.max(0, inv.total - paid)
  const status: Invoice['status'] = inv.status === 'void' ? 'void' : inv.status === 'draft' ? 'draft' : balance <= 0 ? 'paid' : paid > 0 ? 'partial' : 'issued'
  const updated = await db.table('invoices').update(invoiceId, { paid, balance: inv.status === 'void' ? 0 : balance, status })
  await recalcPatient(inv.patient_id)
  return updated
}

/** The database keeps patients.balance in sync (migration 0011); this also covers the offline demo. Never fatal. */
export async function recalcPatient(patientId: string) {
  try {
    const { rows } = await db.table('invoices').list({ filters: [{ column: 'patient_id', op: 'eq', value: patientId }] })
    await db.table('patients').update(patientId, { balance: sum(rows.filter((i) => i.status === 'issued' || i.status === 'partial').map((i) => i.balance)) })
  } catch { /* staff without patient-edit rights: the DB trigger has already updated it */ }
}

/** Discount a coupon gives on these lines (before tax). Excluded services never count. */
export function couponDiscount(c: Pick<Coupon, 'kind' | 'value' | 'treatment_id' | 'excluded_treatment_ids' | 'min_bill'> | null,
  lines: { treatment_id: string | null; qty: number; unit_price: number; discount: number }[]): number {
  if (!c) return 0
  const net = (l: (typeof lines)[number]) => Math.max(0, l.qty * l.unit_price - l.discount)
  const subtotal = sum(lines.map(net))
  if (subtotal < (c.min_bill ?? 0)) return 0
  if (c.kind === 'free_service') return sum(lines.filter((l) => l.treatment_id && l.treatment_id === c.treatment_id).map(net))
  const eligible = sum(lines.filter((l) => !l.treatment_id || !(c.excluded_treatment_ids ?? []).includes(l.treatment_id)).map(net))
  return c.kind === 'percent' ? Math.round(eligible * (c.value / 100)) : Math.min(c.value, eligible)
}

export function lineAmount(l: { qty: number; unit_price: number; discount: number; tax_rate: number }) {
  const base = l.qty * l.unit_price - l.discount
  return { base, tax: Math.round(base * (l.tax_rate / 100)), total: base + Math.round(base * (l.tax_rate / 100)) }
}

/** Indian number → words (for invoices). */
export function amountInWords(n: number): string {
  const a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
  const two = (x: number) => (x < 20 ? a[x] : `${b[Math.floor(x / 10)]}${x % 10 ? ' ' + a[x % 10] : ''}`)
  const three = (x: number) => (x >= 100 ? `${a[Math.floor(x / 100)]} Hundred${x % 100 ? ' ' + two(x % 100) : ''}` : two(x))
  n = Math.round(n)
  if (n === 0) return 'Zero'
  const parts: string[] = []
  const cr = Math.floor(n / 1e7); n %= 1e7
  const lk = Math.floor(n / 1e5); n %= 1e5
  const th = Math.floor(n / 1e3); n %= 1e3
  if (cr) parts.push(`${two(cr)} Crore`)
  if (lk) parts.push(`${two(lk)} Lakh`)
  if (th) parts.push(`${two(th)} Thousand`)
  if (n) parts.push(three(n))
  return parts.join(' ')
}

/** When an invoice is due, and how far past it: "3 mo 10 d overdue", "Due today", "Due in 5 d".
 *  `days` > 0 = overdue by that many days; used to sort the Dues list. Without a stored due date it is the invoice date plus the clinic's payment terms (default 30 days). */
export function dueInfo(inv: { due_on?: string | null; issued_on: string }, termsDays = 30, now = new Date()) {
  const dueDate = inv.due_on || format(addDays(parseISO(inv.issued_on), termsDays), 'yyyy-MM-dd')
  const start = parseISO(dueDate)
  const today = startOfDay(now)
  const days = differenceInCalendarDays(today, start)
  const span = (a: Date, b: Date) => {
    const d = intervalToDuration({ start: a, end: b })
    const parts = [d.years ? `${d.years} yr` : '', d.months ? `${d.months} mo` : '', d.days ? `${d.days} d` : ''].filter(Boolean)
    return parts.slice(0, 2).join(' ') || '0 d'
  }
  if (days === 0) return { dueDate, days, label: 'Due today', tone: 'warn' as const }
  if (days > 0) return { dueDate, days, label: `${span(start, today)} overdue`, tone: 'late' as const }
  return { dueDate, days, label: `Due in ${span(today, start)}`, tone: 'ok' as const }
}
