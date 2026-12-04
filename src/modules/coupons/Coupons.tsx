/* Coupons: % off, fixed ₹ off, or a free service (e.g. a free check-up camp). Patients can apply a code while booking
   online (it is then auto-applied on their invoice), staff can apply one in the invoice editor, and a coupon can be
   added to the WhatsApp message when sharing an invoice or prescription. */
import { useMemo, useState } from 'react'
import { Copy, Edit3, Plus, Send, Ticket } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import { useTenant } from '@/app/tenant'
import { useList } from '@/lib/hooks'
import { cn, fmtDate, fullName, money } from '@/lib/utils'
import { Badge, Button, Card, EmptyState, PageHeader, Skeleton } from '@/components/ui/core'
import { Input, Label, MultiSelect, Select, Textarea, Toggle } from '@/components/ui/form'
import { Modal, Tabs } from '@/components/ui/overlay'
import type { Coupon, Patient, Treatment } from '@/data/types'
import { fmtPhone } from '@/lib/phone'
import { couponStatus, offerText } from './lib'

export default function Coupons() {
  const { can } = useTenant()
  const { rows, loading } = useList('coupons', { order: [{ column: 'created_at', ascending: false }] })
  const treatments = useList('treatments', { filters: [{ column: 'is_active', op: 'eq', value: true }], order: [{ column: 'name' }] }).rows
  const [edit, setEdit] = useState<Partial<Coupon> | null>(null)
  const [sending, setSending] = useState<Coupon | null>(null)
  const [tab, setTab] = useState<'live' | 'all'>('live')
  const list = tab === 'live' ? rows.filter((c) => couponStatus(c).label === 'Live') : rows
  const manage = can('billing.manage')

  return (
    <div>
      <PageHeader title="Coupons" subtitle="Offer codes patients use when booking online or at billing."
        actions={manage && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEdit({ kind: 'percent', value: 10, excluded_treatment_ids: [], min_bill: 0, per_patient: 1, allow_booking: true, attach_to_messages: false, is_active: true })}>New coupon</Button>} />
      <Tabs id="cp" className="mb-4" value={tab} onChange={setTab} items={[{ value: 'live', label: 'Live', count: rows.filter((c) => couponStatus(c).label === 'Live').length }, { value: 'all', label: 'All', count: rows.length }]} />
      {loading ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-44" />)}</div>
        : list.length === 0 ? <EmptyState icon={<Ticket />} title={tab === 'live' ? 'No live coupons' : 'No coupons yet'} body="Make one for a festive offer, a free check-up camp or a thank-you discount." action={manage && <Button onClick={() => setEdit({ kind: 'percent', value: 10, excluded_treatment_ids: [], min_bill: 0, per_patient: 1, allow_booking: true, attach_to_messages: false, is_active: true })}>New coupon</Button>} />
        : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {list.map((c) => {
              const st = couponStatus(c)
              return (
                <Card key={c.id} className="relative overflow-hidden p-5">
                  <div className="absolute -right-6 -top-6 size-24 rounded-full bg-accent/10" />
                  <div className="flex items-start justify-between gap-2">
                    <button onClick={() => { void navigator.clipboard.writeText(c.code); toast.success('Code copied') }} className="flex items-center gap-1.5 rounded-xl border border-dashed border-accent/60 px-3 py-1.5 font-mono text-sm font-semibold tracking-wider">{c.code}<Copy className="size-3.5 opacity-60" /></button>
                    <Badge tone={st.tone} dot>{st.label}</Badge>
                  </div>
                  <div className="mt-3 text-2xl font-medium tracking-tight">{offerText(c, treatments, c.treatment_id)}</div>
                  <div className="text-sm text-ink-2">{c.title}</div>
                  <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
                    <span>Used {c.uses}{c.max_uses != null ? ` / ${c.max_uses}` : ''}</span>
                    {c.valid_to && <span>till {fmtDate(c.valid_to, 'd MMM yyyy')}</span>}
                    {Number(c.min_bill) > 0 && <span>min bill {money(c.min_bill)}</span>}
                    {c.patient_ids?.length ? <span>{c.patient_ids.length} selected patient{c.patient_ids.length > 1 ? 's' : ''}</span> : <span>everyone</span>}
                    {c.allow_booking && <span>online booking</span>}
                    {c.attach_to_messages && <span>added to Rx/invoice messages</span>}
                  </div>
                  {manage && <div className="mt-4 flex gap-2">
                    <Button size="sm" icon={<Send className="size-3.5" />} disabled={st.label !== 'Live'} onClick={() => setSending(c)}>Send to patients</Button>
                    <Button size="sm" variant="ghost" icon={<Edit3 className="size-3.5" />} onClick={() => setEdit(c)}>Edit</Button>
                  </div>}
                </Card>
              )
            })}
          </div>
        )}
      {edit && <CouponEditor c={edit} treatments={treatments} onClose={() => setEdit(null)} />}
      {sending && <SendCoupon c={sending} treatments={treatments} onClose={() => setSending(null)} />}
    </div>
  )
}

function CouponEditor({ c, treatments, onClose }: { c: Partial<Coupon>; treatments: Treatment[]; onClose: () => void }) {
  const { org } = useTenant()
  const [f, setF] = useState<Partial<Coupon>>(c)
  const [target, setTarget] = useState<'all' | 'some'>(c.patient_ids?.length ? 'some' : 'all')
  const [busy, setBusy] = useState(false)
  const set = (p: Partial<Coupon>) => setF((x) => ({ ...x, ...p }))
  const save = async () => {
    const code = (f.code ?? '').trim().toUpperCase().replace(/\s+/g, '')
    if (!/^[A-Z0-9_-]{3,20}$/.test(code)) return toast.error('Code: 3–20 letters or numbers, no spaces')
    if (!f.title?.trim()) return toast.error('Add a short title, e.g. "Diwali offer"')
    if (f.kind !== 'free_service' && !(Number(f.value) > 0)) return toast.error('Enter the discount')
    if (f.kind === 'percent' && Number(f.value) > 100) return toast.error('A percentage can be at most 100')
    if (f.kind === 'free_service' && !f.treatment_id) return toast.error('Pick the free service')
    if (target === 'some' && !f.patient_ids?.length) return toast.error('Pick at least one patient, or choose Everyone')
    setBusy(true)
    try {
      const row = { code, title: f.title!.trim(), description: f.description?.trim() || null, kind: f.kind!, value: f.kind === 'free_service' ? 0 : Number(f.value),
        treatment_id: f.kind === 'free_service' ? f.treatment_id : null, excluded_treatment_ids: f.kind === 'free_service' ? [] : f.excluded_treatment_ids ?? [],
        min_bill: Number(f.min_bill) || 0, valid_from: f.valid_from || null, valid_to: f.valid_to || null, max_uses: f.max_uses ? Number(f.max_uses) : null,
        per_patient: Number(f.per_patient) || 1, patient_ids: target === 'some' ? f.patient_ids : null, allow_booking: !!f.allow_booking, attach_to_messages: !!f.attach_to_messages, is_active: f.is_active !== false }
      if (f.id) await db.table('coupons').update(f.id, row)
      else await db.table('coupons').insert({ org_id: org!.id, uses: 0, ...row })
      toast.success('Coupon saved'); onClose()
    } catch (e) { toast.error(/duplicate|unique/i.test((e as Error).message) ? 'That code is already used. Pick another.' : (e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} size="lg" title={f.id ? 'Edit coupon' : 'New coupon'}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => void save()}>Save coupon</Button></>}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div><Label required>Code</Label><Input className="font-mono uppercase" value={f.code ?? ''} onChange={(e) => set({ code: e.target.value.toUpperCase() })} placeholder="SMILE10" /></div>
          <div><Label required>Title</Label><Input value={f.title ?? ''} onChange={(e) => set({ title: e.target.value })} placeholder="Diwali offer" /></div>
        </div>
        <div>
          <Label>Offer</Label>
          <div className="grid grid-cols-3 gap-2">
            {([['percent', '% off'], ['amount', '₹ off'], ['free_service', 'Free service']] as const).map(([k, l]) => (
              <button key={k} type="button" onClick={() => set({ kind: k })} className={cn('rounded-2xl border px-3 py-2.5 text-sm transition', f.kind === k ? 'border-accent bg-accent/10' : 'hairline text-ink-2')}>{l}</button>
            ))}
          </div>
        </div>
        {f.kind === 'free_service' ? (
          <div><Label required help="Its price is taken off the bill when this service is on the invoice">Free service</Label><Select value={f.treatment_id ?? ''} onChange={(e) => set({ treatment_id: e.target.value })} placeholder="Pick a service" options={treatments.map((t) => ({ value: t.id, label: `${t.name} · ${money(t.price)}` }))} /></div>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Label required>{f.kind === 'percent' ? 'Discount %' : 'Discount ₹'}</Label><Input type="number" min={0} value={f.value ?? ''} onChange={(e) => set({ value: Number(e.target.value) })} /></div>
              <div><Label>Minimum bill ₹</Label><Input type="number" min={0} value={f.min_bill ?? 0} onChange={(e) => set({ min_bill: Number(e.target.value) })} /></div>
            </div>
            <div><Label help="No discount on these services">Exclude services</Label><MultiSelect value={f.excluded_treatment_ids ?? []} onChange={(v) => set({ excluded_treatment_ids: v })} options={treatments.map((t) => ({ value: t.id, label: t.name }))} /></div>
          </>
        )}
        <div className="grid gap-3 sm:grid-cols-4">
          <div><Label>Valid from</Label><Input type="date" value={f.valid_from ?? ''} onChange={(e) => set({ valid_from: e.target.value })} /></div>
          <div><Label>Valid till</Label><Input type="date" value={f.valid_to ?? ''} onChange={(e) => set({ valid_to: e.target.value })} /></div>
          <div><Label help="Empty = no limit">Total uses</Label><Input type="number" min={1} value={f.max_uses ?? ''} onChange={(e) => set({ max_uses: e.target.value ? Number(e.target.value) : null })} /></div>
          <div><Label>Per patient</Label><Input type="number" min={1} value={f.per_patient ?? 1} onChange={(e) => set({ per_patient: Number(e.target.value) })} /></div>
        </div>
        <div>
          <Label>Who can use it</Label>
          <div className="mb-2 flex gap-2">{([['all', 'Everyone'], ['some', 'Selected patients']] as const).map(([k, l]) => <button key={k} type="button" onClick={() => setTarget(k)} className={cn('rounded-full border px-3 py-1.5 text-sm', target === k ? 'border-transparent bg-accent text-accent-ink' : 'hairline text-ink-2')}>{l}</button>)}</div>
          {target === 'some' && <PatientChecklist value={f.patient_ids ?? []} onChange={(v) => set({ patient_ids: v })} />}
        </div>
        <div><Label>Note for patients (optional)</Label><Textarea rows={2} value={f.description ?? ''} onChange={(e) => set({ description: e.target.value })} placeholder="Valid on cleaning and fillings. Not with other offers." /></div>
        <div className="space-y-2.5 rounded-2xl border hairline p-3.5 text-sm">
          <label className="flex items-center justify-between gap-3"><span>Patients can enter it while booking online</span><Toggle checked={!!f.allow_booking} onChange={(v) => set({ allow_booking: v })} /></label>
          <label className="flex items-center justify-between gap-3"><span>Add it to WhatsApp messages when sharing an invoice or prescription{target === 'some' ? ' (only for the selected patients)' : ''}</span><Toggle checked={!!f.attach_to_messages} onChange={(v) => set({ attach_to_messages: v })} /></label>
          <label className="flex items-center justify-between gap-3"><span>Active</span><Toggle checked={f.is_active !== false} onChange={(v) => set({ is_active: v })} /></label>
        </div>
      </div>
    </Modal>
  )
}

function PatientChecklist({ value, onChange, height = 'max-h-64' }: { value: string[]; onChange: (v: string[]) => void; height?: string }) {
  const { rows } = useList('patients', { order: [{ column: 'first_name' }], limit: 3000 })
  const [q, setQ] = useState('')
  const [only, setOnly] = useState<'all' | 'recent' | 'dues'>('all')
  const cutoff = useMemo(() => new Date(Date.now() - 180 * 864e5).toISOString(), [])
  const shown = rows.filter((p) => p.phone && (!q || `${fullName(p)} ${p.phone} ${p.code}`.toLowerCase().includes(q.toLowerCase()))
    && (only === 'all' || (only === 'recent' ? (p.last_visit_at ?? '') >= cutoff : Number(p.balance) > 0)))
  const allOn = shown.length > 0 && shown.every((p) => value.includes(p.id))
  const toggleAll = () => onChange(allOn ? value.filter((id) => !shown.some((p) => p.id === id)) : [...new Set([...value, ...shown.map((p) => p.id)])])
  return (
    <div className="rounded-2xl border hairline">
      <div className="flex flex-wrap items-center gap-2 border-b hairline p-2.5">
        <Input className="h-9 min-w-40 flex-1" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, mobile or code" />
        <Select className="h-9 w-auto" value={only} onChange={(e) => setOnly(e.target.value as typeof only)} options={[{ value: 'all', label: 'All patients' }, { value: 'recent', label: 'Visited in 6 months' }, { value: 'dues', label: 'With dues' }]} />
        <button type="button" onClick={toggleAll} className="text-xs text-accent-text">{allOn ? 'Clear these' : `Select ${shown.length}`}</button>
      </div>
      <div className={cn('overflow-y-auto p-1', height)}>
        {shown.slice(0, 400).map((p: Patient) => (
          <label key={p.id} className="flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-sm hover:bg-[rgb(var(--line)/0.05)]">
            <input type="checkbox" className="size-4 accent-[rgb(var(--accent))]" checked={value.includes(p.id)} onChange={(e) => onChange(e.target.checked ? [...value, p.id] : value.filter((x) => x !== p.id))} />
            <span className="flex-1 truncate">{fullName(p)}</span><span className="text-xs text-muted num">{fmtPhone(p.phone)}</span>
          </label>
        ))}
        {shown.length > 400 && <div className="p-2 text-center text-xs text-muted">Showing 400 of {shown.length}. Search to narrow down, or use "Select {shown.length}".</div>}
        {shown.length === 0 && <div className="p-4 text-center text-xs text-muted">No patients match.</div>}
      </div>
      <div className="border-t hairline px-3 py-2 text-xs text-muted">{value.length} selected</div>
    </div>
  )
}

function SendCoupon({ c, treatments, onClose }: { c: Coupon; treatments: Treatment[]; onClose: () => void }) {
  const { org } = useTenant()
  const [ids, setIds] = useState<string[]>(c.patient_ids ?? [])
  const [msg, setMsg] = useState(`Hi {{name}}, a gift from {{clinic}} 🎁\n{{offer}} on your next visit with code *{{code}}*${c.valid_to ? ' (valid till {{valid}})' : ''}.\nBook your slot: {{link}}`)
  const [busy, setBusy] = useState(false)
  const preview = msg.replace(/\{\{name\}\}/g, 'Priya').replace(/\{\{clinic\}\}/g, org?.name ?? '').replace(/\{\{code\}\}/g, c.code)
    .replace(/\{\{offer\}\}/g, `${offerText(c, treatments, c.treatment_id)}${c.title ? ` (${c.title})` : ''}`).replace(/\{\{valid\}\}/g, fmtDate(c.valid_to, 'd MMM')).replace(/\{\{link\}\}/g, `https://dentosys.in/book/${org?.slug}?coupon=${c.code}`)
  const send = async () => {
    if (!ids.length) return toast.error('Pick at least one patient')
    if (ids.length > 500) return toast.error('Send to at most 500 patients at a time')
    setBusy(true)
    try {
      const r = await db.fn.call<{ sent: number }>('send_coupon', { coupon_id: c.id, patient_ids: ids, message: msg.replace(/\{\{offer\}\}/g, `${offerText(c, treatments, c.treatment_id)}${c.title ? ` (${c.title})` : ''}`) })
      toast.success(`Sending to ${r.sent} patient${r.sent === 1 ? '' : 's'} on WhatsApp`); onClose()
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} size="lg" title={`Send ${c.code}`} subtitle="Sent one by one on WhatsApp through your Messaging API."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" icon={<Send className="size-4" />} loading={busy} onClick={() => void send()}>Send to {ids.length}</Button></>}>
      <div className="space-y-4">
        {c.patient_ids?.length ? <p className="text-sm text-ink-2">This coupon is only for {c.patient_ids.length} selected patient{c.patient_ids.length > 1 ? 's' : ''}; they are pre-selected.</p> : null}
        <PatientChecklist value={ids} onChange={setIds} height="max-h-56" />
        <div><Label help="{{name}} {{clinic}} {{code}} {{offer}} {{valid}} {{link}}">Message</Label><Textarea rows={4} value={msg} onChange={(e) => setMsg(e.target.value)} /></div>
        <div className="rounded-2xl bg-[rgb(var(--line)/0.05)] p-3 text-sm"><div className="label mb-1">Preview</div><p className="whitespace-pre-line text-ink-2">{preview}</p></div>
      </div>
    </Modal>
  )
}
