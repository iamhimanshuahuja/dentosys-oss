/* A4 documents: prescription and invoice. Pure renderers over a DocBundle, used by the
   staff print page and the public WhatsApp link page alike. */
import type { CSSProperties, ReactNode } from 'react'
import type { Clinic, Invoice, InvoiceItem, Membership, Organization, Patient, Payment, Prescription, PrintSettings } from '@/data/types'
import { QRImage } from '@/components/QRCode'
import { amountInWords } from '@/modules/billing/lib'
import { upiLink, upiNote } from '@/lib/upi'
import { DEFAULT_PRINT, dosagePattern, rxSchedule } from './rxText'
import './print.css'
import { fmtPhone } from '@/lib/phone'
import { medicalAlerts } from '@/lib/medicalAlerts'

export interface DocBundle {
  kind: 'rx' | 'invoice'
  doc: Prescription | Invoice
  org: Pick<Organization, 'id' | 'name' | 'slug' | 'logo_url' | 'settings'>
  clinic?: Clinic | null
  patient?: Pick<Patient, 'id' | 'code' | 'first_name' | 'last_name' | 'gender' | 'dob' | 'phone' | 'allergies'> & Partial<Pick<Patient, 'medical_conditions' | 'medications'>> | null
  doctor?: Pick<Membership, 'id' | 'full_name' | 'title' | 'specialization' | 'qualifications' | 'registration_no' | 'signature_url' | 'phone'> | null
  billing?: Record<string, unknown> | null
  rx_cfg?: Record<string, unknown> | null
  /** clinic takes online payments (migration 0027) */
  pay_online?: boolean
  items?: InvoiceItem[]
  payments?: Payment[]
}

const inr = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: n % 1 ? 2 : 0 }).format(n || 0)
const dt = (s?: string | null, time = false) => {
  if (!s) return ''
  const d = new Date(s.length === 10 ? `${s}T00:00:00` : s)
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', ...(time ? { hour: '2-digit', minute: '2-digit', hour12: true } : {}) }).replace(',', time ? ' ·' : '')
}
const ageOf = (dob?: string | null) => { if (!dob) return null; const d = new Date(dob); const n = new Date(); let a = n.getFullYear() - d.getFullYear(); if (n < new Date(n.getFullYear(), d.getMonth(), d.getDate())) a--; return a }
const gender = (g?: string | null) => (g ? g[0].toUpperCase() + g.slice(1) : '')
const initials = (s: string) => s.split(/\s+/).filter((w) => !/^(dr\.?|the)$/i.test(w)).slice(0, 2).map((w) => w[0]).join('').toUpperCase()

export function printSettings(org: DocBundle['org']): PrintSettings { return { ...DEFAULT_PRINT, ...(org.settings?.print ?? {}) } }

function Paper({ b, children }: { b: DocBundle; children: ReactNode }) {
  const ps = printSettings(b.org)
  const style = { '--pc': ps.color || accentFor(b.org) } as CSSProperties
  return (
    <article className="a4" style={style} data-clarity-mask="True">
      {ps.watermark_url && (ps.watermark_on ?? 'both') !== (b.kind === 'rx' ? 'invoice' : 'rx') && <img className="a4-watermark" src={ps.watermark_url} alt="" aria-hidden style={{ opacity: ps.watermark_opacity ?? 0.07 }} />}
      {ps.mode === 'full' ? <Letterhead b={b} ps={ps} /> : <div style={{ height: `${ps.top_mm}mm` }} />}
      <div className="a4-body">{children}</div>
      {ps.mode === 'full' ? <Footer ps={ps} /> : <div style={{ height: `${ps.bottom_mm}mm` }} />}
    </article>
  )
}

const ACCENT_PRINT: Record<string, string> = { lime: '#4d6b12', mint: '#1f6f5c', sky: '#285e9e', coral: '#b4452c', violet: '#5b3fa8', cream: '#7a5b22' }
function accentFor(org: DocBundle['org']) { return ACCENT_PRINT[org.settings?.brand?.accent ?? 'mint'] ?? '#1f6f5c' }

function Letterhead({ b, ps }: { b: DocBundle; ps: PrintSettings }) {
  const c = b.clinic
  const d = b.doctor
  return (
    <header className="lh">
      <div className="lh-top">
        <div className="lh-brand">
          {b.org.logo_url ? <img className="lh-logo" src={b.org.logo_url} alt="" /> : <div className="lh-logo-fallback">{initials(ps.title || b.org.name)}</div>}
          <div className="min-w-0">
            <div className="lh-name">{ps.title || b.org.name}</div>
            {ps.tagline && <div className="lh-tag">{ps.tagline}</div>}
            {c && <div className="lh-tag">{[c.address, c.city].filter(Boolean).join(', ')}</div>}
          </div>
        </div>
        <div className="lh-contact">
          {c?.phone && <div>☎ {fmtPhone(c.phone)}</div>}
          {c?.email && <div>{c.email}</div>}
          {b.org.settings?.gstin && <div>GSTIN {b.org.settings.gstin}</div>}
        </div>
      </div>
      {d && b.kind === 'rx' && (
        <div className="lh-docs">
          <div className="lh-doc">
            <b>{d.full_name}</b>
            {d.qualifications && <div className="q">{d.qualifications}</div>}
            {(d.title || d.specialization) && <div>{[d.title, d.specialization].filter(Boolean).join(' · ')}</div>}
            {d.registration_no && <div>Reg. No. {d.registration_no}</div>}
          </div>
        </div>
      )}
      {ps.contact_band ? <div className="lh-band">{ps.contact_band}</div> : <div className="lh-line" />}
    </header>
  )
}

function Footer({ ps }: { ps: PrintSettings }) {
  if (!ps.footer && !ps.show_medico_legal) return <div style={{ height: '8mm' }} />
  return (
    <footer className="ft">
      {ps.footer && <div className="ft-band">{ps.footer}</div>}
      {ps.show_medico_legal && <div className="ft-note">NOT VALID FOR MEDICO-LEGAL PURPOSES</div>}
    </footer>
  )
}

function Signature({ b, label }: { b: DocBundle; label?: string }) {
  const ps = printSettings(b.org)
  const d = b.doctor
  return (
    <div className="sign-box">
      {ps.show_signature && d?.signature_url ? <img src={d.signature_url} alt="Signature" /> : <div style={{ height: '14mm' }} />}
      <div className="sign-line" />
      {d ? <><b>{d.full_name}</b>{d.qualifications && <div>{d.qualifications}</div>}{d.registration_no && <div>Reg. No. {d.registration_no}</div>}</> : <b>{label ?? 'Authorised signatory'}</b>}
    </div>
  )
}

function PatientStrip({ b, when }: { b: DocBundle; when: string }) {
  const p = b.patient
  const a = ageOf(p?.dob)
  const meta = [a != null ? `${a}y` : '', gender(p?.gender)].filter(Boolean).join(', ')
  return (
    <>
      <div className="pt">
        <div><b>{p?.code}: {p?.first_name} {p?.last_name}</b>{meta && ` (${meta})`}{p?.phone && <span className="a4-muted"> · {fmtPhone(p.phone)}</span>}</div>
        <div><span className="a4-muted">Date: </span><b>{when}</b></div>
      </div>
      {p?.allergies && p.allergies.length > 0 && <div className="alrt">⚠ Allergies: {p.allergies.join(', ')}</div>}
      {b.kind === 'rx' && medicalAlerts(p).length > 0 && <div className="alrt">⚠ Medical alert: {medicalAlerts(p).map((a) => a.label).join(' · ')}</div>}
    </>
  )
}

/* ── Prescription ─────────────────────────────────────────────────────── */
export function RxDocument({ b }: { b: DocBundle }) {
  const rx = b.doc as Prescription
  const ps = printSettings(b.org)
  const footer = String(b.rx_cfg?.footer ?? '')
  return (
    <Paper b={b}>
      <PatientStrip b={b} when={dt(rx.created_at, true)} />
      {rx.complaints && <div className="sec"><b>Complaints:</b> {rx.complaints}</div>}
      {rx.diagnosis && <div className="sec"><b>Diagnosis:</b> {rx.diagnosis}{rx.teeth?.length ? <span className="a4-muted"> · Teeth {rx.teeth.join(', ')}</span> : null}</div>}
      <div className="rx-mark">℞</div>
      <table className="tbl">
        <colgroup><col style={{ width: '7mm' }} /><col /><col style={{ width: '26mm' }} /><col style={{ width: '62mm' }} /></colgroup>
        <thead><tr><th>#</th><th>Medicine</th><th className="c">Dosage</th><th>Timing – Freq. – Duration</th></tr></thead>
        <tbody>
          {rx.items.map((it, i) => {
            const s = rxSchedule(it, ps.rx_language)
            return (
              <tr key={i}>
                <td>{i + 1})</td>
                <td>
                  <div className="med">{it.name}</div>
                  {it.composition && <div className="a4-tiny a4-muted">Composition: {it.composition}</div>}
                  {(it.dose || it.instructions) && <div className="a4-small">{[it.dose, it.instructions].filter(Boolean).join(' · ')}</div>}
                </td>
                <td className="c num">{dosagePattern(it.frequency)}</td>
                <td><div>{s.en}</div>{s.hi && <div className="hi">{s.hi}</div>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {rx.advice && <div className="sec" style={{ marginTop: '4mm' }}><b>Advice:</b> {rx.advice}</div>}
      {rx.follow_up_on && <div className="sec"><b>Next visit{ps.rx_language === 'en_hi' ? ' (अगली तारीख)' : ''}:</b> {dt(rx.follow_up_on)}</div>}
      <div className="sign">
        <div className="a4-small a4-muted" style={{ maxWidth: '95mm' }}>{footer}</div>
        <Signature b={b} />
      </div>
    </Paper>
  )
}

/* ── Invoice ──────────────────────────────────────────────────────────── */
export function InvoiceDocument({ b }: { b: DocBundle }) {
  const inv = b.doc as Invoice
  const items = b.items ?? []
  const payments = (b.payments ?? []).slice().sort((x, y) => x.received_on.localeCompare(y.received_on))
  const tax = !!b.billing?.tax_enabled
  const upi = String(b.billing?.upi_id ?? '')
  const showUpi = upi && inv.balance > 0 && inv.status !== 'void'
  return (
    <Paper b={b}>
      {inv.status === 'paid' && <div className="stamp" style={{ color: '#1f7a4d', borderColor: '#1f7a4d' }}>PAID</div>}
      {inv.status === 'void' && <div className="stamp" style={{ color: '#b42318', borderColor: '#b42318' }}>VOID</div>}
      <div className="inv-head">
        <div className="inv-title">{tax ? 'TAX INVOICE' : 'INVOICE'}</div>
        <div style={{ textAlign: 'right' }}><div style={{ fontWeight: 600, fontSize: '12pt' }}>{inv.number}</div><div className="a4-small a4-muted">Issued {dt(inv.issued_on)}{inv.due_on ? ` · Due ${dt(inv.due_on)}` : ''}</div></div>
      </div>
      <div className="inv-meta">
        <div><div className="k">Billed to</div><b>{b.patient?.first_name} {b.patient?.last_name}</b><div className="a4-muted">{b.patient?.code}{b.patient?.phone ? ` · ${fmtPhone(b.patient.phone)}` : ''}</div></div>
        <div><div className="k">Doctor</div>{b.doctor ? <><b>{b.doctor.full_name}</b><div className="a4-muted">{b.doctor.qualifications || b.doctor.title}</div></> : '—'}</div>
        <div><div className="k">Clinic</div><b>{b.clinic?.name ?? b.org.name}</b><div className="a4-muted">{fmtPhone(b.clinic?.phone)}</div></div>
      </div>
      <table className="tbl">
        <colgroup>
          <col style={{ width: '7mm' }} /><col /><col style={{ width: '13mm' }} /><col style={{ width: '10mm' }} /><col style={{ width: '24mm' }} /><col style={{ width: '21mm' }} />
          {tax && <col style={{ width: '13mm' }} />}<col style={{ width: '26mm' }} />
        </colgroup>
        <thead><tr><th>#</th><th>Treatment</th><th className="c">Tooth</th><th className="r">Qty</th><th className="r">Rate</th><th className="r">Disc.</th>{tax && <th className="r">GST</th>}<th className="r">Amount</th></tr></thead>
        <tbody>
          {items.map((it, i) => (
            <tr key={it.id}>
              <td>{i + 1}</td><td>{it.description}</td><td className="c">{it.tooth ?? '—'}</td><td className="r num">{it.qty}</td>
              <td className="r num">{inr(it.unit_price)}</td><td className="r num">{it.discount ? inr(it.discount) : '—'}</td>
              {tax && <td className="r num">{it.tax_rate}%</td>}<td className="r num">{inr(it.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="pay-row">
        <div style={{ flex: 1 }}>
          <div className="a4-small" style={{ fontStyle: 'italic' }}>Rupees {amountInWords(inv.total)} only</div>
          {inv.notes && <div className="a4-small a4-muted" style={{ marginTop: '2mm' }}>{inv.notes}</div>}
          {showUpi && (
            <div className="upi" style={{ marginTop: '4mm', width: 'fit-content' }}>
              <QRImage value={upiLink({ vpa: upi, name: b.org.name, amount: inv.balance, note: upiNote(String(b.billing?.upi_note ?? ''), { patient: b.patient?.first_name, invoice: inv.number, clinic: b.org.name }) })} size={113} className="" />
              <div className="a4-small"><div style={{ fontWeight: 600, fontSize: '11pt' }}>Scan to pay {inr(inv.balance)}</div><div className="a4-muted">Any UPI app · GPay, PhonePe, Paytm</div><div style={{ marginTop: '1mm' }}>UPI ID: <b>{upi}</b></div></div>
            </div>
          )}
        </div>
        <div className="totals">
          <div><span className="a4-muted">Subtotal</span><span className="num">{inr(inv.subtotal)}</span></div>
          {inv.discount > 0 && <div><span className="a4-muted">Discount</span><span className="num">−{inr(inv.discount)}</span></div>}
          {inv.tax > 0 && <div><span className="a4-muted">GST</span><span className="num">{inr(inv.tax)}</span></div>}
          <div className="grand"><span>Total</span><span className="num">{inr(inv.total)}</span></div>
          <div><span className="a4-muted">Paid</span><span className="num">{inr(inv.paid)}</span></div>
          <div className="due"><span>Balance due</span><span className="num">{inr(inv.balance)}</span></div>
        </div>
      </div>
      {payments.length > 0 && (
        <table className="tbl" style={{ marginTop: '5mm' }}>
          <colgroup><col style={{ width: '30mm' }} /><col /><col style={{ width: '30mm' }} /></colgroup>
          <thead><tr><th>Payment date</th><th>Method / reference</th><th className="r">Amount</th></tr></thead>
          <tbody>{payments.map((p) => <tr key={p.id}><td>{dt(p.received_on)}</td><td style={{ textTransform: 'capitalize' }}>{p.kind === 'refund' ? 'Refund · ' : ''}{p.method}{p.reference ? ` · ${p.reference}` : ''}</td><td className="r num">{p.kind === 'refund' ? '−' : ''}{inr(p.amount)}</td></tr>)}</tbody>
        </table>
      )}
      <div className="sign">
        <div className="a4-small a4-muted" style={{ maxWidth: '95mm' }}>{String(b.billing?.invoice_footer ?? '')}</div>
        <Signature b={b} label={`For ${printSettings(b.org).title || b.org.name}`} />
      </div>
    </Paper>
  )
}

export function DocumentView({ b }: { b: DocBundle }) { return b.kind === 'rx' ? <RxDocument b={b} /> : <InvoiceDocument b={b} /> }
