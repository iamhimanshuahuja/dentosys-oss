import { useEffect, useMemo, useRef, useState } from 'react'
import { addDays, parseISO } from 'date-fns'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowLeft, Plus, QrCode, Ticket, Trash2, Wand2, X } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import type { Coupon, Patient, PayMethod } from '@/data/types'
import { useTenant } from '@/app/tenant'
import { useList } from '@/lib/hooks'
import { isoDate, money, sum, uid } from '@/lib/utils'
import { PAY_METHODS } from '@/config/status'
import { Button, Card, PageHeader } from '@/components/ui/core'
import { Input, Label, Select, Textarea } from '@/components/ui/form'
import { PatientPicker } from '@/components/PatientPicker'
import { couponDiscount, lineAmount, recalcInvoice } from './lib'
import { UpiQrModal } from '@/components/UpiQrModal'

interface Line { key: string; treatment_id: string | null; description: string; tooth: string; qty: number; unit_price: number; discount: number; tax_rate: number; plan_item_id?: string }

const NUM = '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none'

export default function InvoiceEditor() {
  const nav = useNavigate()
  const { id } = useParams()
  const [params] = useSearchParams()
  const { org, clinicId, clinics, cfg, can, has, membership, members } = useTenant()
  const [patient, setPatient] = useState<Patient | null>(null)
  const [lines, setLines] = useState<Line[]>([])
  const [meta, setMeta] = useState({ issued_on: isoDate(), due_on: '', notes: '', clinic_id: '', doctor_id: '', extra_discount: 0, disc_mode: 'amount' as 'amount' | 'percent' })
  const terms = Number(cfg('billing', 'payment_terms_days') ?? 30)
  const dueEdited = useRef(false)
  // new invoice: due date = invoice date + the clinic's payment terms, until someone picks a different date
  useEffect(() => { if (!id && !dueEdited.current && meta.issued_on) setMeta((m) => ({ ...m, due_on: isoDate(addDays(parseISO(m.issued_on), terms)) })) }, [id, meta.issued_on, terms])
  const [coupon, setCoupon] = useState<Coupon | null>(null)
  const [code, setCode] = useState('')
  const [qr, setQr] = useState(false)
  const coupons = useList('coupons', { filters: [{ column: 'is_active', op: 'eq', value: true }], order: [{ column: 'created_at', ascending: false }] }, { enabled: has('coupons') }).rows
  const [pay, setPay] = useState({ amount: 0, method: 'upi' as PayMethod, reference: '', useAdvance: false })
  const [saving, setSaving] = useState(false)
  const [paidSoFar, setPaidSoFar] = useState(0)
  const savedDiscount = useRef(0)   // discount already on the invoice being edited
  const treatments = useList('treatments', { filters: [{ column: 'is_active', op: 'eq', value: true }], order: [{ column: 'name' }] }).rows
  const taxOn = !!cfg('billing', 'tax_enabled')
  const defaultTax = taxOn ? Number(cfg('billing', 'default_tax') ?? 18) : 0
  const methods = (cfg<string[]>('billing', 'methods') ?? ['cash', 'upi', 'card'])
  const advances = useList('payments', { filters: [{ column: 'patient_id', op: 'eq', value: patient?.id ?? '' }, { column: 'kind', op: 'eq', value: 'advance' }, { column: 'invoice_id', op: 'is', value: null }] }, { enabled: !!patient }).rows
  const advanceAvail = sum(advances.map((a) => a.amount))

  useEffect(() => {
    setMeta((m) => ({ ...m, clinic_id: clinicId === 'all' ? clinics[0]?.id ?? '' : clinicId, doctor_id: membership?.is_clinician ? membership.id : '' }))
    const pid = params.get('patient')
    if (pid) void db.table('patients').get(pid).then(setPatient)
    const item = params.get('item')   // one prefilled line, e.g. an ortho adjustment visit (?item=…&amount=…&ortho_visit=…)
    if (item) setLines([{ key: uid(), treatment_id: null, description: item, tooth: '', qty: 1, unit_price: Number(params.get('amount') ?? 0), discount: 0, tax_rate: defaultTax }])
    const planId = params.get('plan')
    // completed plan items not yet on a live invoice (a plan item is billed once; the database guards it too, migration 0025)
    if (planId) void (async () => {
      const { rows } = await db.table('plan_items').list({ filters: [{ column: 'plan_id', op: 'eq', value: planId }, { column: 'status', op: 'eq', value: 'completed' }] })
      const billed = rows.length ? (await db.table('invoice_items').list({ filters: [{ column: 'plan_item_id', op: 'in', value: rows.map((r) => r.id) }] })).rows : []
      const invIds = [...new Set(billed.map((b) => b.invoice_id))]
      const live = invIds.length ? new Set((await db.table('invoices').list({ filters: [{ column: 'id', op: 'in', value: invIds }] })).rows.filter((i) => i.status !== 'void').map((i) => i.id)) : new Set<string>()
      const done = new Set(billed.filter((b) => live.has(b.invoice_id)).map((b) => b.plan_item_id))
      const open = rows.filter((r) => !done.has(r.id))
      if (rows.length && !open.length) toast.message('Everything completed in this plan is already billed.')
      else if (open.length < rows.length) toast.message(`${rows.length - open.length} completed item${rows.length - open.length === 1 ? ' is' : 's are'} already billed and left out.`)
      setLines(open.map((r) => ({ key: uid(), treatment_id: r.treatment_id ?? null, description: r.name, tooth: r.tooth ? String(r.tooth) : '', qty: r.qty, unit_price: r.price, discount: r.discount, tax_rate: defaultTax, plan_item_id: r.id })))
    })()
    if (id) void (async () => {
      const inv = await db.table('invoices').get(id); if (!inv) return
      setPatient(await db.table('patients').get(inv.patient_id))
      setMeta({ issued_on: inv.issued_on, due_on: inv.due_on ?? '', notes: inv.notes ?? '', clinic_id: inv.clinic_id, doctor_id: inv.doctor_id ?? '', extra_discount: inv.discount_pct ?? 0, disc_mode: inv.discount_pct ? 'percent' : 'amount' })
      setPaidSoFar(inv.paid)
      savedDiscount.current = Number(inv.discount ?? 0)
      if (inv.coupon_id) { const c = await db.table('coupons').get(inv.coupon_id); if (c) { setCoupon(c); setCode(c.code) } }
      const { rows } = await db.table('invoice_items').list({ filters: [{ column: 'invoice_id', op: 'eq', value: id }] })
      setLines(rows.map((r) => ({ key: r.id, treatment_id: r.treatment_id ?? null, description: r.description, tooth: r.tooth ? String(r.tooth) : '', qty: r.qty, unit_price: r.unit_price, discount: r.discount, tax_rate: r.tax_rate, plan_item_id: r.plan_item_id ?? undefined })))
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const addTreatment = (tid: string) => {
    const t = treatments.find((x) => x.id === tid); if (!t) return
    setLines((l) => [...l, { key: uid(), treatment_id: t.id, description: t.name, tooth: '', qty: 1, unit_price: t.price, discount: 0, tax_rate: taxOn ? t.tax_rate || defaultTax : 0 }])
  }
  const setLine = (k: string, patch: Partial<Line>) => setLines((l) => l.map((x) => (x.key === k ? { ...x, ...patch } : x)))
  const totals = useMemo(() => {
    const ls = lines.map(lineAmount)
    const subtotal = sum(lines.map((l) => l.qty * l.unit_price))
    const lineDisc = sum(lines.map((l) => l.discount))
    const extra = meta.disc_mode === 'percent' ? Math.round((subtotal - lineDisc) * Math.min(100, Number(meta.extra_discount || 0)) / 100) : Number(meta.extra_discount || 0)
    const couponOff = couponDiscount(coupon, lines)
    const discount = lineDisc + extra + couponOff
    const tax = sum(ls.map((x) => x.tax))
    return { subtotal, extra, couponOff, discount, tax, total: Math.max(0, subtotal - discount + tax) }
  }, [lines, meta.extra_discount, meta.disc_mode, coupon])

  // coupon: check it is valid for this patient, then apply
  const applyCoupon = async (raw: string, quiet = false) => {
    const c = raw.trim(); if (!c) return
    if (!patient) { if (!quiet) toast.error('Choose the patient first'); return }
    try {
      const r = await db.fn.call<{ ok: boolean; reason?: string; coupon?: Coupon }>('check_coupon', { org_id: org!.id, code: c, patient_id: patient.id })
      if (!r.ok || !r.coupon) { if (!quiet) toast.error(r.reason ?? 'This coupon is not valid'); return }
      setCoupon(r.coupon); setCode(r.coupon.code)
      toast.success(quiet ? `Coupon ${r.coupon.code} from their booking applied` : `${r.coupon.title} applied`)
    } catch (e) { if (!quiet) toast.error((e as Error).message) }
  }
  // a coupon the patient entered while booking online is applied automatically
  useEffect(() => {
    if (id || !patient || !has('coupons')) return
    void db.table('appointments').list({ filters: [{ column: 'patient_id', op: 'eq', value: patient.id }, { column: 'coupon_code', op: 'notnull', value: null }], order: [{ column: 'starts_at', ascending: false }], limit: 1 })
      .then(({ rows }) => { const c = rows[0]?.coupon_code; if (c) void applyCoupon(c, true) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patient?.id])

  useEffect(() => { if (!id) setPay((p) => ({ ...p, amount: totals.total })) }, [totals.total, id])

  const save = async (issue: boolean, later = false) => {
    if (!patient) return toast.error('Choose a patient')
    if (!lines.length) return toast.error('Add at least one item')
    if (id && totals.total < paidSoFar) return toast.error(`The total can't go below the ${money(paidSoFar)} already paid. Edit or delete the payments first.`)
    // Only a manual discount needs billing.discount. A valid coupon, a discount the doctor set on the treatment plan, and a discount
    // already on the invoice being edited are not new discounts, so anyone who can bill may keep them.
    const manual = sum(lines.filter((l) => !l.plan_item_id).map((l) => l.discount)) + totals.extra
    if (manual > 0 && !can('billing.discount') && !(id && totals.discount <= savedDiscount.current)) return toast.error("You don't have permission to give discounts. Remove the discount, or ask someone who can.")
    setSaving(true)
    try {
      const base = { org_id: org!.id, clinic_id: meta.clinic_id, patient_id: patient.id, issued_on: meta.issued_on, due_on: meta.due_on || null, notes: meta.notes, doctor_id: meta.doctor_id || null,
        subtotal: totals.subtotal, discount: totals.discount, tax: totals.tax, total: totals.total, status: 'issued' as const, plan_id: params.get('plan'),
        discount_pct: meta.disc_mode === 'percent' && meta.extra_discount ? Number(meta.extra_discount) : null,
        coupon_id: coupon && totals.couponOff > 0 ? coupon.id : null, coupon_code: coupon && totals.couponOff > 0 ? coupon.code : null }
      let invId = id
      if (id) {
        await db.table('invoices').update(id, base)
        const old = await db.table('invoice_items').list({ filters: [{ column: 'invoice_id', op: 'eq', value: id }] })
        for (const o of old.rows) await db.table('invoice_items').remove(o.id)
      } else {
        const number = await db.fn.call<string>('next_number', { kind: 'invoice', prefix: org?.settings.invoice_prefix ?? 'INV-', org_id: org?.id })
        invId = (await db.table('invoices').insert({ ...base, number, paid: 0, balance: totals.total })).id
      }
      await db.table('invoice_items').insertMany(lines.map((l) => ({ org_id: org!.id, invoice_id: invId!, treatment_id: l.treatment_id, description: l.description, tooth: l.tooth ? Number(l.tooth) : null, qty: l.qty, unit_price: l.unit_price, discount: l.discount, tax_rate: l.tax_rate, amount: lineAmount(l).total, plan_item_id: l.plan_item_id ?? null })))
      if (issue && pay.useAdvance && advanceAvail > 0) for (const a of advances) await db.table('payments').update(a.id, { invoice_id: invId, kind: 'payment', notes: `${a.notes ?? ''} (advance applied)`.trim() })
      if (issue && !later && pay.amount > 0) await db.table('payments').insert({ org_id: org!.id, clinic_id: meta.clinic_id, patient_id: patient.id, invoice_id: invId, amount: Math.min(pay.amount, totals.total - (pay.useAdvance ? advanceAvail : 0)), method: pay.method, kind: 'payment', reference: pay.reference, received_on: isoDate(), received_by: membership?.id })
      if (has('coupons')) {
        const prev = await db.table('coupon_redemptions').list({ filters: [{ column: 'invoice_id', op: 'eq', value: invId }] })
        for (const r of prev.rows) await db.table('coupon_redemptions').remove(r.id)
        if (coupon && totals.couponOff > 0) await db.table('coupon_redemptions').insert({ org_id: org!.id, coupon_id: coupon.id, patient_id: patient.id, invoice_id: invId!, amount: totals.couponOff })
      }
      for (const l of lines) if (l.plan_item_id) await db.table('plan_items').update(l.plan_item_id, { status: 'completed' })
      const appt = params.get('appointment'); if (appt) await db.table('appointments').update(appt, { status: 'completed' })
      const ov = params.get('ortho_visit'); if (ov) await db.table('ortho_visits').update(ov, { invoice_id: invId })
      await recalcInvoice(invId!)
      toast.success(issue && !later && pay.amount > 0 ? 'Invoice issued and payment recorded' : pay.useAdvance && advanceAvail > 0 ? 'Invoice issued. Advance applied, payment pending' : 'Invoice issued. Payment pending')
      nav(`/app/billing/${invId}`, { replace: true })
    } catch (e) { toast.error((e as Error).message) } finally { setSaving(false) }
  }

  return (
    <div className="mx-auto max-w-5xl">
      <button onClick={() => nav(-1)} className="mb-3 flex items-center gap-1.5 text-sm text-muted hover:text-ink"><ArrowLeft className="size-4" />Back</button>
      <PageHeader title={id ? 'Edit invoice' : 'New invoice'} subtitle="Pick a patient, add treatments, collect payment — done." />
      {id && paidSoFar > 0 && <div className="mb-3 rounded-2xl bg-clay/10 px-4 py-2.5 text-sm text-ink-2">{money(paidSoFar)} is already paid on this invoice. Payments stay as recorded, so the total can't go below that.</div>}
      <div className="grid gap-3 lg:grid-cols-[1.7fr_1fr]">
        <div className="space-y-3">
          <Card className="grid gap-4 p-5 sm:grid-cols-2">
            <div className="sm:col-span-2"><Label required>Patient</Label><PatientPicker value={patient} onChange={setPatient} /></div>
            <div><Label>Invoice date</Label><Input type="date" value={meta.issued_on} onChange={(e) => setMeta({ ...meta, issued_on: e.target.value })} /></div>
            <div><Label help={`Default: ${terms} days`}>Due date</Label><Input type="date" value={meta.due_on} onChange={(e) => { dueEdited.current = true; setMeta({ ...meta, due_on: e.target.value }) }} /></div>
            {clinics.length > 1 && <div><Label>Branch</Label><Select value={meta.clinic_id} onChange={(e) => setMeta({ ...meta, clinic_id: e.target.value })} options={clinics.map((c) => ({ value: c.id, label: c.name }))} /></div>}
            <div><Label>Doctor</Label><Select value={meta.doctor_id} onChange={(e) => setMeta({ ...meta, doctor_id: e.target.value })} options={members.filter((m) => m.is_clinician).map((m) => ({ value: m.id, label: m.full_name ?? '' }))} placeholder="—" /></div>
          </Card>
          <Card className="p-5">
            <div className="mb-3 flex items-center justify-between"><div className="font-medium">Items</div>
              <Select className="!w-64 !py-1.5" value="" onChange={(e) => addTreatment(e.target.value)} options={treatments.map((t) => ({ value: t.id, label: `${t.name} · ${money(t.price)}` }))} placeholder="+ Add treatment…" /></div>
            <div className="space-y-2">
              <AnimatePresence initial={false}>
                {lines.map((l) => (
                  <motion.div key={l.key} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 30 }} className="rounded-2xl border hairline p-3">
                    <div className="flex items-center gap-2">
                      <Input className="min-w-0 flex-1" aria-label="Description" value={l.description} onChange={(e) => setLine(l.key, { description: e.target.value })} />
                      <button onClick={() => setLines((x) => x.filter((y) => y.key !== l.key))} aria-label="Remove line" className="rounded-lg p-2 text-muted hover:text-rose"><Trash2 className="size-4" /></button>
                    </div>
                    <div className="mt-2 grid grid-cols-2 items-end gap-2 sm:grid-cols-[84px_84px_minmax(0,1fr)_minmax(0,1fr)_auto]">
                      <div><div className="mb-1 text-xs text-muted">Tooth</div><Input value={l.tooth} onChange={(e) => setLine(l.key, { tooth: e.target.value.replace(/\D/g, '') })} placeholder="#" /></div>
                      <div><div className="mb-1 text-xs text-muted">Qty</div><Input className={NUM} type="number" inputMode="numeric" min={1} value={l.qty} onChange={(e) => setLine(l.key, { qty: Number(e.target.value) || 1 })} /></div>
                      <div><div className="mb-1 text-xs text-muted">Rate</div><Input className={NUM} type="number" inputMode="decimal" value={l.unit_price} onChange={(e) => setLine(l.key, { unit_price: Number(e.target.value) || 0 })} /></div>
                      <div><div className="mb-1 text-xs text-muted">Discount</div><Input className={NUM} type="number" inputMode="decimal" value={l.discount} disabled={!can('billing.discount')} onChange={(e) => setLine(l.key, { discount: Number(e.target.value) || 0 })} /></div>
                      <div className="col-span-2 text-right sm:col-span-1 sm:min-w-24"><div className="mb-1 text-xs text-muted">Amount</div><div className="py-2 text-sm font-medium num">{money(lineAmount(l).total)}</div></div>
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
              {lines.length === 0 && <div className="grid place-items-center rounded-2xl border border-dashed hairline py-10 text-sm text-muted"><Wand2 className="mb-2 size-5" />Add treatments from your price list above</div>}
              <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => setLines((l) => [...l, { key: uid(), treatment_id: null, description: 'Custom item', tooth: '', qty: 1, unit_price: 0, discount: 0, tax_rate: defaultTax }])}>Custom line</Button>
            </div>
            <div className="mt-4"><Label>Notes on invoice</Label><Textarea rows={2} value={meta.notes} onChange={(e) => setMeta({ ...meta, notes: e.target.value })} /></div>
          </Card>
        </div>

        <div className="space-y-3 lg:sticky lg:top-4 lg:self-start">
          <Card className="space-y-2.5 p-5 text-sm">
            <div className="flex justify-between"><span className="text-muted">Subtotal</span><span className="num">{money(totals.subtotal)}</span></div>
            <div className="flex items-center justify-between gap-3"><span className="text-muted">Extra discount</span>
              <div className="flex items-center gap-1.5">
                <div className="flex rounded-full bg-[rgb(var(--line)/0.06)] p-0.5 text-xs">{(['amount', 'percent'] as const).map((m) => <button key={m} disabled={!can('billing.discount')} onClick={() => setMeta({ ...meta, disc_mode: m, extra_discount: 0 })} className={`rounded-full px-2.5 py-1 ${meta.disc_mode === m ? 'bg-accent text-accent-ink' : 'text-ink-2'}`}>{m === 'amount' ? '₹' : '%'}</button>)}</div>
                <Input type="number" min={0} max={meta.disc_mode === 'percent' ? 100 : undefined} disabled={!can('billing.discount')} className="!w-24 !py-1.5 text-right" value={meta.extra_discount} onChange={(e) => setMeta({ ...meta, extra_discount: Number(e.target.value) || 0 })} />
              </div>
            </div>
            {meta.disc_mode === 'percent' && totals.extra > 0 && <div className="flex justify-between text-xs text-muted"><span>{meta.extra_discount}% of {money(totals.subtotal - sum(lines.map((l) => l.discount)))}</span><span className="num">−{money(totals.extra)}</span></div>}
            {has('coupons') && (
              <div className="space-y-2 border-t hairline pt-2.5">
                <div className="flex items-center gap-1.5 text-muted"><Ticket className="size-3.5" />Coupon</div>
                {coupon ? (
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-mint/10 px-3 py-2">
                    <div className="min-w-0"><div className="font-medium">{coupon.code} · {coupon.title}</div><div className="text-xs text-muted">{totals.couponOff > 0 ? `−${money(totals.couponOff)}` : coupon.kind === 'free_service' ? 'Add the free service to apply it' : coupon.min_bill ? `Needs a bill of ${money(coupon.min_bill)}` : 'No eligible items yet'}</div></div>
                    <button onClick={() => { setCoupon(null); setCode('') }} className="p-1 text-muted hover:text-rose" aria-label="Remove coupon"><X className="size-4" /></button>
                  </div>
                ) : (
                  <div className="flex gap-1.5">
                    <Input className="!py-1.5 uppercase" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Code" onKeyDown={(e) => { if (e.key === 'Enter') void applyCoupon(code) }} />
                    {coupons.length > 0 && <Select className="!w-28 !py-1.5" value="" onChange={(e) => void applyCoupon(e.target.value)} options={coupons.map((c) => ({ value: c.code, label: c.code }))} placeholder="Pick" />}
                    <Button size="sm" onClick={() => void applyCoupon(code)}>Apply</Button>
                  </div>
                )}
              </div>
            )}
            {totals.discount > 0 && <div className="flex justify-between"><span className="text-muted">Total discount</span><span className="num text-mint">−{money(totals.discount)}</span></div>}
            {taxOn && <div className="flex justify-between"><span className="text-muted">GST</span><span className="num">{money(totals.tax)}</span></div>}
            <div className="flex items-baseline justify-between border-t hairline pt-3"><span>Total</span><motion.span key={totals.total} initial={{ scale: 1.1, color: 'rgb(var(--accent-text))' }} animate={{ scale: 1, color: 'rgb(var(--ink))' }} className="text-2xl font-medium num">{money(totals.total)}</motion.span></div>
          </Card>
          <Card tint="olive" className="space-y-3 p-5">
            <div className="font-medium">Collect payment now</div>
            {advanceAvail > 0 && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={pay.useAdvance} onChange={(e) => setPay({ ...pay, useAdvance: e.target.checked, amount: Math.max(0, totals.total - (e.target.checked ? advanceAvail : 0)) })} />Apply advance of {money(advanceAvail)}</label>}
            <div className="flex flex-wrap gap-1.5">{methods.map((m) => <button key={m} onClick={() => setPay({ ...pay, method: m as PayMethod })} className={`rounded-full px-3 py-1.5 text-xs transition ${pay.method === m ? 'bg-accent text-accent-ink' : 'bg-black/10 text-ink-2'}`}>{PAY_METHODS[m]}</button>)}</div>
            <div className="grid grid-cols-2 gap-2"><div><Label>Amount</Label><Input type="number" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: Number(e.target.value) || 0 })} /></div><div><Label>Ref / UTR</Label><Input value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} /></div></div>
            {pay.method === 'upi' && pay.amount > 0 && <Button className="w-full justify-center" icon={<QrCode className="size-4" />} onClick={() => setQr(true)}>Show UPI QR for {money(pay.amount)}</Button>}
          </Card>
          <div className="flex gap-2"><Button className="flex-1 justify-center" loading={saving} onClick={() => { setPay((p) => ({ ...p, amount: 0 })); void save(true, true) }}>Issue + pay later</Button><Button variant="primary" className="flex-1 justify-center" loading={saving} onClick={() => void save(true)}>{pay.amount > 0 ? `Issue & collect ${money(pay.amount, { compact: true })}` : 'Issue invoice'}</Button></div>
          <UpiQrModal open={qr} onClose={() => setQr(false)} amount={pay.amount} phone={patient?.phone} patientName={patient?.first_name} />
        </div>
      </div>
    </div>
  )
}
