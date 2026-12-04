/* Settings → Health declaration: edit the self-declaration questions (English + Hindi) and consent text.
   Every clinic starts with the default form and must keep one active (enforced in the database). */
import { useEffect, useState } from 'react'
import { Reorder } from 'framer-motion'
import { GripVertical, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import { useTenant } from '@/app/tenant'
import type { DeclarationQuestion } from '@/data/types'
import { DEFAULT_DECLARATION } from '@/config/declaration'
import { uid } from '@/lib/utils'
import { Button, Card, CardHeader, PageHeader } from '@/components/ui/core'
import { Input, Label, Select, Textarea } from '@/components/ui/form'
import { Modal } from '@/components/ui/overlay'
import { DeclarationForm } from '@/components/declaration/DeclarationForm'
import { useDeclarationTemplate } from '@/components/declaration/useDeclaration'

export default function DeclarationSettings() {
  const { org } = useTenant()
  const tpl = useDeclarationTemplate()
  const [name, setName] = useState('')
  const [body, setBody] = useState('')
  const [qs, setQs] = useState<DeclarationQuestion[]>([])
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState(false)
  useEffect(() => { if (tpl) { setName(tpl.name); setBody(tpl.body); setQs(tpl.questions ?? []) } }, [tpl])
  const setQ = (id: string, p: Partial<DeclarationQuestion>) => setQs((l) => l.map((q) => (q.id === id ? { ...q, ...p } : q)))

  const save = async () => {
    if (!name.trim() || !body.trim()) return toast.error('Add a title and the consent text')
    if (!qs.length || qs.some((q) => !q.en.trim())) return toast.error('Every question needs English text')
    setBusy(true)
    try {
      const patch = { name: name.trim(), body: body.trim(), questions: qs.map((q) => ({ ...q, en: q.en.trim(), hi: q.hi?.trim() || undefined })), is_active: true }
      if (tpl) await db.table('consent_templates').update(tpl.id, patch)
      else await db.table('consent_templates').insert({ org_id: org!.id, kind: 'declaration', is_default: true, ...patch })
      toast.success('Health declaration saved')
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  const reset = () => { setName(DEFAULT_DECLARATION.name); setBody(DEFAULT_DECLARATION.body); setQs(DEFAULT_DECLARATION.questions); toast('Default form loaded. Save to keep it.') }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Health declaration" subtitle="Questions and consent the patient answers at check-in or after booking online. Answers are saved with the date and time on the patient's record."
        actions={<><Button variant="ghost" icon={<RotateCcw className="size-4" />} onClick={reset}>Reset to default</Button><Button onClick={() => setPreview(true)}>Preview</Button></>} />
      <Card className="mb-3 space-y-4 p-5">
        <div><Label required>Title</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div><Label required help="Shown above the patient's tick box">Consent text</Label><Textarea rows={7} value={body} onChange={(e) => setBody(e.target.value)} /></div>
      </Card>
      <Card className="pb-5">
        <CardHeader title="Questions" subtitle="Drag to reorder. Yes / No questions ask for details when the answer is Yes." action={<Button size="sm" icon={<Plus className="size-4" />} onClick={() => setQs((l) => [...l, { id: `q_${uid().slice(0, 6)}`, en: '', hi: '', type: 'yesno_detail' }])}>Add question</Button>} />
        <Reorder.Group axis="y" values={qs} onReorder={setQs} className="space-y-2 px-5 pt-4">
          {qs.map((q, i) => (
            <Reorder.Item key={q.id} value={q} className="flex gap-2 rounded-2xl border hairline bg-[rgb(var(--surface))] p-3">
              <GripVertical className="mt-2.5 size-4 shrink-0 cursor-grab text-muted" />
              <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[1fr_1fr_150px]">
                <Textarea rows={2} value={q.en} onChange={(e) => setQ(q.id, { en: e.target.value })} placeholder={`Question ${i + 1} (English)`} />
                <Textarea rows={2} value={q.hi ?? ''} onChange={(e) => setQ(q.id, { hi: e.target.value })} placeholder="हिंदी (optional)" />
                <Select value={q.type} onChange={(e) => setQ(q.id, { type: e.target.value as DeclarationQuestion['type'] })} options={[{ value: 'yesno_detail', label: 'Yes / No + details' }, { value: 'text', label: 'Text answer' }]} />
              </div>
              <button onClick={() => setQs((l) => l.filter((x) => x.id !== q.id))} className="p-2 text-muted hover:text-rose" aria-label="Remove question"><Trash2 className="size-4" /></button>
            </Reorder.Item>
          ))}
        </Reorder.Group>
        <div className="flex justify-end px-5 pt-4"><Button variant="primary" loading={busy} onClick={() => void save()}>Save</Button></div>
      </Card>
      <Modal open={preview} onClose={() => setPreview(false)} size="lg" title={name || 'Preview'} subtitle="What the patient sees">
        <DeclarationForm questions={qs} body={body} onSubmit={() => { setPreview(false); toast('Preview only, nothing saved') }} submitLabel="Submit (preview)" compact />
      </Modal>
    </div>
  )
}
