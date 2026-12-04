/* Passbook: a patient's running account. Bills are debits (what they owe), payments and advances are credits,
   refunds are debits. Balance = what the patient still owes (negative = credit on account). Pure: no data access. */
import type { Invoice, Payment } from '@/data/types'
import { PAY_METHODS } from '@/config/status'

export interface PassbookRow {
  id: string
  at: string               // ISO date (yyyy-mm-dd) used for ordering and display
  title: string
  debit: number
  credit: number
  balance: number         // running balance after this row
  kind: 'bill' | 'payment' | 'advance' | 'refund'
  invoice_id?: string | null
}

export function buildPassbook(invoices: Invoice[], payments: Payment[]): PassbookRow[] {
  const items: Omit<PassbookRow, 'balance'>[] = []
  for (const i of invoices) {
    if (i.status === 'draft' || i.status === 'void') continue
    items.push({ id: `bill:${i.id}`, at: i.issued_on, title: `Invoice ${i.number}`, debit: Number(i.total), credit: 0, kind: 'bill', invoice_id: i.id })
  }
  const invNo = new Map(invoices.map((i) => [i.id, i.number]))
  for (const p of payments) {
    const method = PAY_METHODS[p.method] ?? p.method
    const ref = p.reference ? ` · ${p.reference}` : ''
    if (p.kind === 'refund') {
      items.push({ id: `pay:${p.id}`, at: p.received_on, title: `Refund · ${method}${ref}`, debit: Number(p.amount), credit: 0, kind: 'refund', invoice_id: p.invoice_id })
    } else if (p.kind === 'advance') {
      items.push({ id: `pay:${p.id}`, at: p.received_on, title: `Advance · ${method}${ref}`, debit: 0, credit: Number(p.amount), kind: 'advance', invoice_id: p.invoice_id })
    } else {
      const against = p.invoice_id && invNo.get(p.invoice_id) ? ` for ${invNo.get(p.invoice_id)}` : ''
      items.push({ id: `pay:${p.id}`, at: p.received_on, title: `Payment · ${method}${against}${ref}`, debit: 0, credit: Number(p.amount), kind: 'payment', invoice_id: p.invoice_id })
    }
  }
  // oldest first; bills before payments on the same day so the running balance never reads backwards
  const rank = { bill: 0, refund: 0, advance: 1, payment: 1 } as const
  items.sort((a, b) => a.at.localeCompare(b.at) || rank[a.kind] - rank[b.kind] || a.id.localeCompare(b.id))
  let bal = 0
  return items.map((r) => { bal += r.debit - r.credit; return { ...r, balance: Math.round(bal * 100) / 100 } })
}

/** Totals for the header cards. */
export function passbookTotals(rows: PassbookRow[]) {
  const billed = rows.reduce((s, r) => s + r.debit, 0) - rows.filter((r) => r.kind === 'refund').reduce((s, r) => s + r.debit, 0)
  const credits = rows.reduce((s, r) => s + r.credit, 0)
  const balance = rows.length ? rows[rows.length - 1].balance : 0
  return { billed, credits, balance }
}
