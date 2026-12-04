import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { FileSignature, ImagePlus, PenLine, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import { DocThumb, DocView } from '@/components/DocFile'
import type { ConsentTemplate, Patient, PatientDocument } from '@/data/types'
import { useTenant } from '@/app/tenant'
import { useIndex, useList } from '@/lib/hooks'
import { fmtDate, fmtDateTime, fullName, renderTemplate } from '@/lib/utils'
import { Badge, Button, Card, CardHeader, EmptyState } from '@/components/ui/core'
import { Modal, Tabs } from '@/components/ui/overlay'
import { Select, TeethPicker, Label } from '@/components/ui/form'

export function Documents({ patient }: { patient: Patient }) {
  const { org, can, has, members, membership } = useTenant()
  const docs = useList('patient_documents', { filters: [{ column: 'patient_id', op: 'eq', value: patient.id }], order: [{ column: 'created_at', ascending: false }] }).rows
  const signed = useList('signed_consents', { filters: [{ column: 'patient_id', op: 'eq', value: patient.id }], order: [{ column: 'signed_at', ascending: false }] }, { enabled: has('consents') }).rows
  const templates = useList('consent_templates', { filters: [{ column: 'is_active', op: 'eq', value: true }] }, { enabled: has('consents') }).rows
  const TPL = useIndex(templates)
  const [kind, setKind] = useState<PatientDocument['kind']>('xray')
  const [filter, setFilter] = useState('all')
  const [view, setView] = useState<PatientDocument | null>(null)
  const [consent, setConsent] = useState<ConsentTemplate | null>(null)
  const [teeth, setTeeth] = useState<number[]>([])
  const fileRef = useRef<HTMLInputElement>(null)
  const canEdit = can('documents.manage')

  const upload = async (files: FileList | null) => {
    if (!files) return
    for (const f of Array.from(files)) {
      const { url, path } = await db.storage.upload('patient-files', `${org!.id}/${patient.id}/${Date.now()}-${f.name}`, f)
      await db.table('patient_documents').insert({ org_id: org!.id, patient_id: patient.id, kind, name: f.name, url: url || path })
    }
    toast.success(`${files.length} file${files.length > 1 ? 's' : ''} uploaded`)
  }
  const list = docs.filter((d) => filter === 'all' || d.kind === filter)
  const doctor = members.find((m) => m.id === membership?.id)

  return (
    <div className="grid gap-3 xl:grid-cols-[1.4fr_1fr]">
      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Tabs id="doc-f" size="sm" value={filter} onChange={setFilter} items={[{ value: 'all', label: 'All', count: docs.length }, { value: 'xray', label: 'X-rays' }, { value: 'photo', label: 'Photos' }, { value: 'report', label: 'Reports' }]} />
          {canEdit && <div className="flex gap-2"><Select className="!w-32 !py-1.5" value={kind} onChange={(e) => setKind(e.target.value as PatientDocument['kind'])} options={[{ value: 'xray', label: 'X-ray' }, { value: 'photo', label: 'Photo' }, { value: 'report', label: 'Report' }, { value: 'other', label: 'Other' }]} />
            <Button size="sm" variant="primary" icon={<Upload className="size-4" />} onClick={() => fileRef.current?.click()}>Upload</Button>
            <input ref={fileRef} type="file" multiple accept="image/*,application/pdf" hidden onChange={(e) => void upload(e.target.files)} /></div>}
        </div>
        <div
          onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (canEdit) void upload(e.dataTransfer.files) }}
          className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {list.map((d, i) => (
            <motion.button key={d.id} initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: i * 0.03 }} onClick={() => setView(d)}
              className="group relative aspect-square overflow-hidden rounded-2xl border hairline bg-[rgb(var(--line)/0.04)]">
              <DocThumb name={d.name} url={d.url} className="transition group-hover:scale-105" />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 p-2 text-left text-[11px] text-white"><div className="truncate">{d.name}</div><div className="opacity-70">{fmtDate(d.created_at)}</div></div>
              <Badge className="absolute left-2 top-2 !bg-black/50 !text-white">{d.kind}</Badge>
            </motion.button>
          ))}
          {canEdit && <button onClick={() => fileRef.current?.click()} className="grid aspect-square place-items-center rounded-2xl border border-dashed hairline text-muted transition hover:border-accent hover:text-ink"><div className="text-center"><ImagePlus className="mx-auto size-6" /><div className="mt-1 text-xs">Drop files here</div></div></button>}
        </div>
        {list.length === 0 && !canEdit && <EmptyState title="No documents" />}
      </Card>

      {has('consents') && (
        <Card className="pb-4">
          <CardHeader title="Consent forms" subtitle={`${signed.length} signed`} />
          <div className="space-y-2 px-5 pt-3">
            {canEdit && <div className="flex flex-wrap gap-1.5">{templates.map((t) => <Button key={t.id} size="sm" variant="outline" icon={<PenLine className="size-3.5" />} onClick={() => { setTeeth([]); setConsent(t) }}>{t.name.replace(' consent', '')}</Button>)}</div>}
            {signed.map((s) => (
              <div key={s.id} className="flex items-center gap-3 rounded-xl border hairline p-3">
                <FileSignature className="size-5 text-mint" />
                <div className="min-w-0 flex-1"><div className="truncate text-sm">{s.name}</div><div className="text-[11px] text-muted">Signed {fmtDateTime(s.signed_at)}</div></div>
                {s.signature && <img src={s.signature} alt="signature" className="h-8 rounded bg-white px-1" />}
              </div>
            ))}
            {signed.length === 0 && <div className="py-4 text-sm text-muted">No signed consents yet.</div>}
          </div>
        </Card>
      )}

      <Modal open={!!view} onClose={() => setView(null)} size="xl" title={view?.name} subtitle={view && `${view.kind} · ${fmtDate(view.created_at)}`}
        footer={canEdit && view ? <Button variant="ghost" className="text-rose" icon={<Trash2 className="size-4" />} onClick={() => { void db.table('patient_documents').remove(view.id); setView(null) }}>Delete</Button> : undefined}>
        {view && <DocView name={view.name} url={view.url} />}
      </Modal>

      <ConsentSigner template={consent} onClose={() => setConsent(null)} teeth={teeth} setTeeth={setTeeth}
        vars={{ patient_name: fullName(patient), doctor_name: doctor?.full_name ?? 'the doctor', teeth: teeth.join(', ') || '—' }}
        onSigned={async (signature, body) => {
          await db.table('signed_consents').insert({ org_id: org!.id, patient_id: patient.id, template_id: consent!.id, name: TPL[consent!.id]?.name ?? consent!.name, body, signature, signed_at: new Date().toISOString() })
          toast.success('Consent signed & saved'); setConsent(null)
        }} />
    </div>
  )
}

function ConsentSigner({ template, onClose, vars, onSigned, teeth, setTeeth }: { template: ConsentTemplate | null; onClose: () => void; vars: Record<string, string>; onSigned: (sig: string, body: string) => Promise<void>; teeth: number[]; setTeeth: (t: number[]) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const [hasInk, setHasInk] = useState(false)
  useEffect(() => { if (template) { setHasInk(false); setTimeout(() => { const c = canvas.current; if (c) { c.width = c.offsetWidth * 2; c.height = 320; const x = c.getContext('2d')!; x.lineWidth = 4; x.lineCap = 'round'; x.strokeStyle = '#111' } }, 50) } }, [template])
  const pos = (e: React.PointerEvent) => { const r = canvas.current!.getBoundingClientRect(); return [(e.clientX - r.left) * 2, (e.clientY - r.top) * 2] as const }
  const body = template ? renderTemplate(template.body, vars) : ''
  return (
    <Modal open={!!template} onClose={onClose} size="lg" title={template?.name} subtitle="Hand the device to the patient to read and sign"
      footer={<><Button variant="ghost" onClick={() => { const c = canvas.current; c?.getContext('2d')?.clearRect(0, 0, c.width, c.height); setHasInk(false) }}>Clear</Button><Button variant="primary" disabled={!hasInk} onClick={() => void onSigned(canvas.current!.toDataURL('image/png'), body)}>I agree & sign</Button></>}>
      <div className="space-y-4">
        <div><Label>Teeth</Label><TeethPicker value={teeth} onChange={setTeeth} /></div>
        <p className="whitespace-pre-line rounded-2xl bg-[rgb(var(--line)/0.04)] p-4 text-sm leading-relaxed">{body}</p>
        <div>
          <Label>Patient signature</Label>
          <canvas ref={canvas} className="h-40 w-full touch-none rounded-2xl bg-white"
            onPointerDown={(e) => { drawing.current = true; const [x, y] = pos(e); const c = canvas.current!.getContext('2d')!; c.beginPath(); c.moveTo(x, y) }}
            onPointerMove={(e) => { if (!drawing.current) return; const [x, y] = pos(e); const c = canvas.current!.getContext('2d')!; c.lineTo(x, y); c.stroke(); setHasInk(true) }}
            onPointerUp={() => (drawing.current = false)} onPointerLeave={() => (drawing.current = false)} />
        </div>
      </div>
    </Modal>
  )
}
