/* Accounting export for Tally (XML import) and Busy (CSV for "Import vouchers from Excel").
   Pure functions: the page gathers invoices, payments and expenses for a period and passes them in.
   Sales: patient (Dr) to the sales ledger and output GST (Cr). Receipts: cash/bank (Dr) to the patient (Cr).
   Refunds and paid expenses are Payment vouchers. Amounts are rounded to paise. */
import type { Expense, Invoice, Payment, PayMethod } from '@/data/types'

export interface Ledgers {
  sales: string; cgst: string; sgst: string; cash: string; bank: string; insurance: string
  /** 'per_patient' = one Sundry Debtors ledger per patient; 'single' = everything on `patients` */
  party_mode: 'per_patient' | 'single'; patients: string
}
export const DEFAULT_LEDGERS: Ledgers = { sales: 'Dental Treatment Income', cgst: 'Output CGST', sgst: 'Output SGST', cash: 'Cash', bank: 'Bank Account', insurance: 'Insurance Receivable', party_mode: 'per_patient', patients: 'Patients' }

export interface Line { ledger: string; amount: number } // amount > 0 = debit, < 0 = credit
export interface Voucher { type: 'Sales' | 'Receipt' | 'Payment'; date: string; number: string; party?: string; narration: string; lines: Line[] }
type Group = 'Sundry Debtors' | 'Sales Accounts' | 'Duties & Taxes' | 'Cash-in-Hand' | 'Bank Accounts' | 'Indirect Expenses' | 'Current Assets'

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100

export function buildVouchers(d: { invoices: Invoice[]; payments: Payment[]; expenses: Expense[]; patientName: (id: string) => string; invoiceNo: (id?: string | null) => string | undefined }, L: Ledgers) {
  const party = (pid: string) => (L.party_mode === 'single' ? L.patients : d.patientName(pid) || L.patients)
  const groups = new Map<string, Group>()
  const money = (m: PayMethod) => { const [l, g]: [string, Group] = m === 'cash' ? [L.cash, 'Cash-in-Hand'] : m === 'insurance' ? [L.insurance, 'Current Assets'] : [L.bank, 'Bank Accounts']; groups.set(l, g); return l }
  const out: Voucher[] = []
  for (const i of d.invoices) {
    const total = r2(i.total); const tax = r2(i.tax); if (!total) continue
    const p = party(i.patient_id); groups.set(p, 'Sundry Debtors')
    const cg = r2(tax / 2); const sg = r2(tax - cg)
    const lines: Line[] = [{ ledger: p, amount: total }, { ledger: L.sales, amount: -r2(total - tax) }]
    groups.set(L.sales, 'Sales Accounts')
    if (tax) { lines.push({ ledger: L.cgst, amount: -cg }, { ledger: L.sgst, amount: -sg }); groups.set(L.cgst, 'Duties & Taxes'); groups.set(L.sgst, 'Duties & Taxes') }
    out.push({ type: 'Sales', date: i.issued_on, number: i.number, party: p, narration: `Invoice ${i.number} · ${d.patientName(i.patient_id)}`, lines })
  }
  for (const pay of d.payments) {
    const amt = r2(Math.abs(pay.amount)); if (!amt) continue
    const p = party(pay.patient_id); groups.set(p, 'Sundry Debtors')
    const inv = d.invoiceNo(pay.invoice_id); const ref = [inv && `against ${inv}`, pay.reference && `ref ${pay.reference}`].filter(Boolean).join(', ')
    if (pay.kind === 'refund') out.push({ type: 'Payment', date: pay.received_on, number: '', party: p, narration: `Refund to ${d.patientName(pay.patient_id)}${ref ? ` (${ref})` : ''}`, lines: [{ ledger: p, amount: amt }, { ledger: money(pay.method), amount: -amt }] })
    else out.push({ type: 'Receipt', date: pay.received_on, number: '', party: p, narration: `${pay.kind === 'advance' ? 'Advance' : 'Payment'} from ${d.patientName(pay.patient_id)} by ${pay.method.toUpperCase()}${ref ? ` (${ref})` : ''}`, lines: [{ ledger: money(pay.method), amount: amt }, { ledger: p, amount: -amt }] })
  }
  for (const e of d.expenses) {
    const amt = r2(e.amount); if (!amt) continue
    const led = e.category || 'Miscellaneous Expenses'; groups.set(led, 'Indirect Expenses')
    out.push({ type: 'Payment', date: e.spent_on, number: e.bill_no ?? '', narration: [e.vendor, e.bill_no && `bill ${e.bill_no}`, e.description].filter(Boolean).join(' · ').slice(0, 250) || led, lines: [{ ledger: led, amount: amt }, { ledger: money(e.method), amount: -amt }] })
  }
  out.sort((a, b) => a.date.localeCompare(b.date) || a.type.localeCompare(b.type))
  return { vouchers: out, groups }
}

const x = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
const tdate = (d: string) => d.slice(0, 10).replace(/-/g, '')

/** Tally Prime / ERP 9 XML: Gateway of Tally → Import → Transactions (masters in the file are created first). */
export function tallyXml(vs: Voucher[], groups: Map<string, Group>, opts: { company?: string; withLedgers: boolean }) {
  const masters = opts.withLedgers ? [...groups].map(([name, parent]) =>
    `<TALLYMESSAGE xmlns:UDF="TallyUDF"><LEDGER NAME="${x(name)}" ACTION="Create"><NAME.LIST><NAME>${x(name)}</NAME></NAME.LIST><PARENT>${x(parent)}</PARENT><ISBILLWISEON>No</ISBILLWISEON></LEDGER></TALLYMESSAGE>`) : []
  const vouchers = vs.map((v) => {
    const lines = v.lines.map((l) => `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${x(l.ledger)}</LEDGERNAME><ISDEEMEDPOSITIVE>${l.amount > 0 ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE><AMOUNT>${(-l.amount).toFixed(2)}</AMOUNT></ALLLEDGERENTRIES.LIST>`).join('')
    return `<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER VCHTYPE="${v.type}" ACTION="Create" OBJVIEW="Accounting Voucher View"><DATE>${tdate(v.date)}</DATE><EFFECTIVEDATE>${tdate(v.date)}</EFFECTIVEDATE><VOUCHERTYPENAME>${v.type}</VOUCHERTYPENAME>${v.number ? `<VOUCHERNUMBER>${x(v.number)}</VOUCHERNUMBER><REFERENCE>${x(v.number)}</REFERENCE>` : ''}${v.party ? `<PARTYLEDGERNAME>${x(v.party)}</PARTYLEDGERNAME>` : ''}<NARRATION>${x(v.narration)}</NARRATION><PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW>${lines}</VOUCHER></TALLYMESSAGE>`
  })
  const sv = opts.company ? `<STATICVARIABLES><SVCURRENTCOMPANY>${x(opts.company)}</SVCURRENTCOMPANY></STATICVARIABLES>` : ''
  return `<?xml version="1.0" encoding="UTF-8"?>\n<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME>${sv}</REQUESTDESC><REQUESTDATA>\n${[...masters, ...vouchers].join('\n')}\n</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>\n`
}

/** Busy: one row per ledger line, Dr/Cr columns, dd-mm-yyyy dates (Transactions → Import from Excel/CSV). */
export function busyRows(vs: Voucher[]) {
  const rows: Record<string, string>[] = []
  vs.forEach((v, n) => {
    for (const l of v.lines) rows.push({
      'Vch Series': 'Main', Date: v.date.slice(0, 10).split('-').reverse().join('-'), 'Vch Type': v.type, 'Vch No': v.number || `${v.type.slice(0, 3).toUpperCase()}-${n + 1}`,
      'Account Name': l.ledger, 'Dr/Cr': l.amount > 0 ? 'Dr' : 'Cr', Debit: l.amount > 0 ? l.amount.toFixed(2) : '', Credit: l.amount < 0 ? (-l.amount).toFixed(2) : '', Narration: v.narration,
    })
  })
  return rows
}

export function downloadText(filename: string, text: string, type: string) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = filename; a.click(); URL.revokeObjectURL(a.href)
}
