/* Settings → Prints & letterhead: logo, header/footer, pre-printed pad margins, language, live A4 preview. */
import { useEffect, useMemo, useState } from 'react'
import { ImagePlus, Save, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useTenant } from '@/app/tenant'
import type { Invoice, PrintSettings as PS, Prescription } from '@/data/types'
import { Button, Card, CardHeader, PageHeader } from '@/components/ui/core'
import { Tabs } from '@/components/ui/overlay'
import { Input, Label, Select, Textarea, Toggle } from '@/components/ui/form'
import { fileToDataUrl } from '@/lib/image'
import { InvoiceDocument, RxDocument, type DocBundle } from '@/modules/print/Documents'
import { DEFAULT_PRINT } from '@/modules/print/rxText'

export default function PrintSettings() {
  const { org, updateOrg, clinic, clinics, members, membership, cfg } = useTenant()
  const [ps, setPs] = useState<PS>({ ...DEFAULT_PRINT, ...(org?.settings.print ?? {}) })
  const [logo, setLogo] = useState<string | null>(org?.logo_url ?? null)
  const [appUrl, setAppUrl] = useState(String(org?.settings.app_url ?? ''))
  const [tab, setTab] = useState<'rx' | 'invoice'>('rx')
  const [busy, setBusy] = useState(false)
  useEffect(() => { setLogo(org?.logo_url ?? null) }, [org?.logo_url])
  const set = (p: Partial<PS>) => setPs((s) => ({ ...s, ...p }))

  const save = async () => {
    setBusy(true)
    try { await updateOrg({ logo_url: logo, settings: { ...org!.settings, print: ps, app_url: appUrl.trim() || undefined } }); toast.success('Print settings saved') }
    catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }

  const doctor = (membership?.is_clinician ? membership : members.find((m) => m.is_clinician)) ?? null
  const sample = useMemo<DocBundle | null>(() => {
    if (!org) return null
    const base = { org: { ...org, logo_url: logo, settings: { ...org.settings, print: ps } }, clinic: clinic ?? clinics[0], doctor,
      patient: { id: 'p', code: `${org.settings.patient_prefix ?? 'P-'}1024`, first_name: 'Rekha', last_name: 'Sharma', gender: 'female' as const, dob: '1979-04-12', phone: '98XXXXXX26', allergies: ['Penicillin'] },
      billing: { tax_enabled: !!cfg('billing', 'tax_enabled'), upi_id: cfg('billing', 'upi_id'), invoice_footer: cfg('billing', 'invoice_footer') }, rx_cfg: { footer: cfg('prescriptions', 'footer') } }
    const now = new Date().toISOString()
    const rx = { id: 'rx', org_id: org.id, patient_id: 'p', status: 'active', created_at: now, complaints: 'Pain in lower left back tooth for 3 days, sensitive to cold', diagnosis: 'Irreversible pulpitis — 36', teeth: [36],
      items: [
        { name: 'Augmentin 625 mg', composition: 'Amoxicillin 500 mg + Clavulanic acid 125 mg', frequency: 'BD (1-0-1)', timing: 'After food', duration: '5 days' },
        { name: 'Zerodol-SP', composition: 'Aceclofenac + Paracetamol + Serratiopeptidase', frequency: 'BD (1-0-1)', timing: 'After food', duration: '3 days' },
        { name: 'Pan 40', composition: 'Pantoprazole 40 mg', frequency: '1-0-0', timing: 'Empty stomach', duration: '5 days' },
        { name: 'Hexidine mouthwash', frequency: '1-0-1', timing: 'Rinse & spit', duration: '7 days', dose: '10 ml' },
      ], advice: 'Avoid chewing on the left side. Warm saline rinses after meals.', follow_up_on: new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10) } as Prescription
    const inv = { id: 'inv', org_id: org.id, clinic_id: '', patient_id: 'p', number: `${org.settings.invoice_prefix ?? 'INV-'}1042`, issued_on: now.slice(0, 10), status: 'partial', subtotal: 9500, discount: 500, tax: 0, total: 9000, paid: 5000, balance: 4000, created_at: now } as Invoice
    return tab === 'rx' ? { ...base, kind: 'rx', doc: rx } : { ...base, kind: 'invoice', doc: inv,
      items: [{ id: 'a', description: 'Root canal treatment — molar', tooth: 36, qty: 1, unit_price: 6500, discount: 500, tax_rate: 0, amount: 6000 }, { id: 'b', description: 'Digital X-ray (IOPA)', tooth: 36, qty: 2, unit_price: 250, discount: 0, tax_rate: 0, amount: 500 }, { id: 'c', description: 'Consultation', tooth: null, qty: 1, unit_price: 2500, discount: 0, tax_rate: 0, amount: 2500 }] as never,
      payments: [{ id: 'p1', received_on: now.slice(0, 10), method: 'upi', kind: 'payment', amount: 5000, reference: 'UTR 4521' }] as never }
  }, [org, logo, ps, clinic, clinics, doctor, tab, cfg])

  return (
    <div>
      <PageHeader title="Prints & letterhead" subtitle="How prescriptions and invoices look on A4 paper and in the WhatsApp links patients open." actions={<Button variant="primary" loading={busy} icon={<Save className="size-4" />} onClick={() => void save()}>Save</Button>} />
      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
        <div className="min-w-0 space-y-3">
          <Card className="pb-5">
            <CardHeader title="Clinic logo" subtitle="PNG with a transparent or white background works best" />
            <div className="flex flex-wrap items-center gap-4 px-5 pt-4">
              <div className="grid size-20 place-items-center rounded-2xl border hairline bg-white p-2">{logo ? <img src={logo} alt="Clinic logo" className="max-h-16 max-w-16 object-contain" /> : <ImagePlus className="size-6 text-black/30" />}</div>
              <label className="cursor-pointer"><input type="file" accept="image/*" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setLogo(await fileToDataUrl(f, 480)) }} /><span className="inline-flex h-9 items-center gap-2 rounded-full border hairline px-4 text-sm hover:border-accent"><ImagePlus className="size-4" />{logo ? 'Replace logo' : 'Upload logo'}</span></label>
              {logo && <Button size="sm" variant="ghost" className="text-rose" icon={<Trash2 className="size-4" />} onClick={() => setLogo(null)}>Remove</Button>}
            </div>
          </Card>
          <Card className="pb-5">
            <CardHeader title="Paper" />
            <div className="space-y-4 px-5 pt-4">
              <div>
                <Label>Letterhead</Label>
                <Tabs id="lh-mode" value={ps.mode} onChange={(v) => set({ mode: v })} items={[{ value: 'full', label: 'Our letterhead' }, { value: 'preprinted', label: 'Pre-printed pad' }]} />
              </div>
              {ps.mode === 'preprinted' && <div className="grid grid-cols-2 gap-3">
                <div><Label help="space your printed header takes">Top margin (mm)</Label><Input type="number" min={0} max={120} value={ps.top_mm} onChange={(e) => set({ top_mm: Number(e.target.value) || 0 })} /></div>
                <div><Label>Bottom margin (mm)</Label><Input type="number" min={0} max={80} value={ps.bottom_mm} onChange={(e) => set({ bottom_mm: Number(e.target.value) || 0 })} /></div>
              </div>}
              {ps.mode === 'full' && <>
                <div><Label help="defaults to your clinic name">Name on letterhead</Label><Input value={ps.title ?? ''} onChange={(e) => set({ title: e.target.value })} placeholder={org?.name} /></div>
                <div><Label>Tagline</Label><Input value={ps.tagline ?? ''} onChange={(e) => set({ tagline: e.target.value })} placeholder="Dental & Aesthetic Clinic" /></div>
                <div><Label>Contact band</Label><Input value={ps.contact_band ?? ''} onChange={(e) => set({ contact_band: e.target.value })} placeholder="Appointments: 98110 00000  |  www.yourclinic.in" /></div>
                <div><Label>Footer</Label><Textarea rows={2} value={ps.footer ?? ''} onChange={(e) => set({ footer: e.target.value })} placeholder={'Mon–Sat 10 am – 8 pm · Sunday by appointment'} /></div>
                <div className="flex items-center gap-3"><span className="text-sm">Print colour</span><input type="color" aria-label="Print colour" value={ps.color || '#1f6f5c'} onChange={(e) => set({ color: e.target.value })} className="h-9 w-14 cursor-pointer rounded-lg border hairline bg-transparent" />{ps.color && <button className="text-xs text-muted hover:text-ink" onClick={() => set({ color: '' })}>Use brand accent</button>}</div>
              </>}
            </div>
          </Card>
          <Card className="pb-5">
            <CardHeader title="Watermark" subtitle="A faint image behind prescriptions and invoices, such as your full logo" />
            <div className="space-y-4 px-5 pt-4">
              <div className="flex flex-wrap items-center gap-4">
                <div className="grid h-20 w-28 place-items-center rounded-2xl border hairline bg-white p-2">{ps.watermark_url ? <img src={ps.watermark_url} alt="Watermark" className="max-h-16 max-w-24 object-contain" style={{ opacity: Math.max(0.25, ps.watermark_opacity ?? 0.07) }} /> : <ImagePlus className="size-6 text-black/30" />}</div>
                <label className="cursor-pointer"><input type="file" accept="image/*" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) set({ watermark_url: await fileToDataUrl(f, 700) }) }} /><span className="inline-flex h-9 items-center gap-2 rounded-full border hairline px-4 text-sm hover:border-accent"><ImagePlus className="size-4" />{ps.watermark_url ? 'Replace' : 'Upload image'}</span></label>
                {!ps.watermark_url && logo && <Button size="sm" variant="ghost" onClick={() => set({ watermark_url: logo })}>Use logo</Button>}
                {ps.watermark_url && <Button size="sm" variant="ghost" className="text-rose" icon={<Trash2 className="size-4" />} onClick={() => set({ watermark_url: null })}>Remove</Button>}
              </div>
              {ps.watermark_url && <>
                <div><Label>Strength — {Math.round((ps.watermark_opacity ?? 0.07) * 100)}%</Label><input type="range" min={2} max={25} value={Math.round((ps.watermark_opacity ?? 0.07) * 100)} onChange={(e) => set({ watermark_opacity: Number(e.target.value) / 100 })} className="w-full accent-[rgb(var(--accent))]" aria-label="Watermark strength" /></div>
                <div><Label>Show on</Label><Select value={ps.watermark_on ?? 'both'} onChange={(e) => set({ watermark_on: e.target.value as PS['watermark_on'] })} options={[{ value: 'both', label: 'Prescriptions and invoices' }, { value: 'rx', label: 'Prescriptions only' }, { value: 'invoice', label: 'Invoices only' }]} /></div>
              </>}
            </div>
          </Card>
          <Card className="pb-5">
            <CardHeader title="Content" />
            <div className="space-y-3 px-5 pt-4">
              <div><Label>Prescription language</Label><Select value={ps.rx_language} onChange={(e) => set({ rx_language: e.target.value as PS['rx_language'] })} options={[{ value: 'en', label: 'English' }, { value: 'en_hi', label: 'English + Hindi (timing, frequency, duration)' }]} /></div>
              <Row label="Print doctor's signature" hint="Each doctor adds theirs in My profile" checked={ps.show_signature} onChange={(v) => set({ show_signature: v })} />
              <Row label="“Not valid for medico-legal purposes” line" checked={ps.show_medico_legal} onChange={(v) => set({ show_medico_legal: v })} />
              <div><Label help="used in WhatsApp links">Public link address</Label><Input value={appUrl} onChange={(e) => setAppUrl(e.target.value)} placeholder={window.location.origin} /></div>
            </div>
          </Card>
        </div>
        <Card className="min-w-0 overflow-hidden pb-5">
          <CardHeader title="Live preview" action={<Tabs id="pv" size="sm" value={tab} onChange={setTab} items={[{ value: 'rx', label: 'Prescription' }, { value: 'invoice', label: 'Invoice' }]} />} />
          <div className="mt-4 overflow-hidden px-3"><ScaledPaper>{sample && (sample.kind === 'rx' ? <RxDocument b={sample} /> : <InvoiceDocument b={sample} />)}</ScaledPaper></div>
        </Card>
      </div>
    </div>
  )
}

function Row({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <div className="flex items-center justify-between gap-3 rounded-xl border hairline px-3.5 py-2.5"><span className="text-sm">{label}{hint && <span className="block text-xs text-muted">{hint}</span>}</span><Toggle checked={checked} onChange={onChange} /></div>
}

function ScaledPaper({ children }: { children: React.ReactNode }) {
  const [w, setW] = useState(600)
  const [el, setEl] = useState<HTMLDivElement | null>(null)
  useEffect(() => { if (!el) return; const ro = new ResizeObserver(() => setW(el.clientWidth)); ro.observe(el); return () => ro.disconnect() }, [el])
  const s = w / (210 * 96 / 25.4)
  return <div ref={setEl} style={{ height: 297 * 96 / 25.4 * s }}><div style={{ transform: `scale(${s})`, transformOrigin: 'top left', width: '210mm' }}>{children}</div></div>
}
