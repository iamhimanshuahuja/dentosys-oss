import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { useSearchParams } from 'react-router-dom'
import { NotebookPen, Pill, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import type { ClinicalNote, Patient } from '@/data/types'
import { useTenant } from '@/app/tenant'
import { useIndex, useList } from '@/lib/hooks'
import { fmtDateTime } from '@/lib/utils'
import { Avatar, Badge, Button, Card, EmptyState } from '@/components/ui/core'
import { Tabs } from '@/components/ui/overlay'
import { Label, Textarea, TeethPicker } from '@/components/ui/form'
import { PROC, PROCEDURE_TEMPLATES, defaultFields, procBody } from '@/config/procedures'
import { ProcedureForm, ProcedureView } from './ProcedureForm'

export function ClinicalNotes({ patient }: { patient: Patient }) {
  const { org, membership, members, can, cfg } = useTenant()
  const { rows } = useList('clinical_notes', { filters: [{ column: 'patient_id', op: 'eq', value: patient.id }], order: [{ column: 'created_at', ascending: false }] })
  const M = useIndex(members)
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<ClinicalNote['kind']>('soap')
  const [n, setN] = useState({ subjective: '', objective: '', assessment: '', plan: '', body: '', teeth: [] as number[] })
  const [tpl, setTpl] = useState('')
  const [fields, setFields] = useState<Record<string, string>>({})
  const [, setParams] = useSearchParams()
  const phrases = cfg<string[]>('clinical_notes', 'quick_phrases') ?? []
  const t = kind === 'procedure' && tpl ? PROC[tpl] : undefined
  const pickTpl = (k: string) => { setTpl(k); setFields(PROC[k] ? defaultFields(PROC[k]) : {}) }

  const save = async () => {
    const body = t ? [procBody(t, fields, n.teeth), n.body].filter(Boolean).join('\n') : n.body
    await db.table('clinical_notes').insert({ org_id: org!.id, patient_id: patient.id, doctor_id: membership?.id, kind, ...n, body, template: t?.key ?? null, fields: t ? fields : {} })
    toast.success('Note saved', t?.rx && can('rx.write') ? { action: { label: 'Write post-op Rx', onClick: () => setParams({ tab: 'rx', tpl: t.rx! }) } } : undefined)
    setOpen(false); setN({ subjective: '', objective: '', assessment: '', plan: '', body: '', teeth: [] }); setTpl(''); setFields({})
  }
  const addPhrase = (p: string) => kind === 'soap' ? setN((s) => ({ ...s, plan: `${s.plan}${s.plan ? '\n' : ''}${p}` })) : setN((s) => ({ ...s, body: `${s.body}${s.body ? '\n' : ''}${p}` }))

  return (
    <div className="space-y-3">
      {can('clinical.edit') && (
        <AnimatePresence mode="wait">
          {open ? (
            <motion.div key="f" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>
              <Card className="space-y-3 p-5">
                <div className="flex items-center justify-between"><Tabs id="note-kind" size="sm" value={kind} onChange={setKind} items={[{ value: 'soap', label: 'SOAP' }, { value: 'procedure', label: 'Procedure' }, { value: 'free', label: 'Free text' }]} /></div>
                {kind === 'soap' ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {(['subjective', 'objective', 'assessment', 'plan'] as const).map((k) => <div key={k}><Label>{k[0].toUpperCase() + k.slice(1)}</Label><Textarea rows={3} value={n[k]} onChange={(e) => setN({ ...n, [k]: e.target.value })} /></div>)}
                  </div>
                ) : kind === 'procedure' ? (
                  <>
                    <div>
                      <Label help="A template asks for the details that matter for that procedure.">Template</Label>
                      <div className="flex flex-wrap gap-1.5">
                        {[{ key: '', short: 'None' }, ...PROCEDURE_TEMPLATES].map((x) => <button key={x.key} type="button" onClick={() => pickTpl(x.key)} className={`rounded-full border px-3 py-1.5 text-xs transition ${tpl === x.key ? 'border-transparent bg-accent text-accent-ink' : 'hairline text-muted hover:text-ink'}`}>{x.short}</button>)}
                      </div>
                    </div>
                    <div><Label>Teeth involved</Label><TeethPicker value={n.teeth} onChange={(v) => setN({ ...n, teeth: v })} /></div>
                    {t ? <ProcedureForm t={t} value={fields} onChange={setFields} /> : <Textarea rows={5} value={n.body} onChange={(e) => setN({ ...n, body: e.target.value })} placeholder="Procedure details…" />}
                  </>
                ) : <Textarea rows={5} value={n.body} onChange={(e) => setN({ ...n, body: e.target.value })} placeholder="Notes…" />}
                <div className="flex flex-wrap gap-1.5">{phrases.map((p) => <button key={p} type="button" onClick={() => addPhrase(p)} className="rounded-full border hairline px-2.5 py-1 text-[11px] text-ink-2 hover:text-ink">+ {p}</button>)}</div>
                {kind !== 'procedure' && <div><Label>Teeth involved</Label><TeethPicker value={n.teeth} onChange={(v) => setN({ ...n, teeth: v })} /></div>}
                <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" onClick={() => void save()}>Save note</Button></div>
              </Card>
            </motion.div>
          ) : <motion.div key="b" className="flex justify-end"><Button size="sm" variant="primary" icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>Add note</Button></motion.div>}
        </AnimatePresence>
      )}
      {rows.length === 0 && !open && <Card><EmptyState icon={<NotebookPen />} title="No clinical notes" /></Card>}
      {rows.map((note, i) => (
        <motion.div key={note.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.03 }}>
          <Card className="p-5">
            <div className="mb-3 flex items-center gap-2.5">
              <Avatar name={M[note.doctor_id ?? '']?.full_name} size={28} color={M[note.doctor_id ?? '']?.color} />
              <div className="flex-1 text-sm"><span className="font-medium">{M[note.doctor_id ?? '']?.full_name ?? 'Doctor'}</span><span className="text-muted"> · {fmtDateTime(note.created_at)}</span></div>
              <Badge tone={note.kind === 'soap' ? 'sky' : note.kind === 'procedure' ? 'accent' : 'neutral'}>{note.template && PROC[note.template] ? PROC[note.template].short : note.kind}</Badge>
              {note.teeth?.length ? <Badge>#{note.teeth.join(', ')}</Badge> : null}
            </div>
            {note.kind === 'soap' ? (
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                {(['subjective', 'objective', 'assessment', 'plan'] as const).filter((k) => note[k]).map((k) => <div key={k}><dt className="label mb-0.5">{k}</dt><dd className="whitespace-pre-line text-ink-2">{note[k]}</dd></div>)}
              </dl>
            ) : note.template && PROC[note.template] && note.fields ? (
              <>
                <ProcedureView t={PROC[note.template]} value={note.fields} />
                {PROC[note.template].rx && can('rx.write') && <div className="mt-3 flex justify-end"><Button size="sm" variant="ghost" icon={<Pill className="size-3.5" />} onClick={() => setParams({ tab: 'rx', tpl: PROC[note.template!].rx! })}>Post-op Rx</Button></div>}
              </>
            ) : <p className="whitespace-pre-line text-sm text-ink-2">{note.body}</p>}
          </Card>
        </motion.div>
      ))}
    </div>
  )
}
