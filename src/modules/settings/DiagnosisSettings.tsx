/* Settings → Diagnoses: the quick-pick list shown while writing a prescription.
   Stored in the Prescriptions feature config (org_features.config.diagnoses). Every clinic starts with
   DEFAULT_DIAGNOSES. Hiding a diagnosis removes it from the list; "Restore" brings a basic one back. */
import { useState } from 'react'
import { Plus, RotateCcw, X } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import { useTenant } from '@/app/tenant'
import { DEFAULT_DIAGNOSES } from '@/config/dental'
import { Button, Card, CardHeader, PageHeader } from '@/components/ui/core'
import { Input } from '@/components/ui/form'

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

export default function DiagnosisSettings() {
  const { org, cfg } = useTenant()
  const saved = cfg<string[] | undefined>('prescriptions', 'diagnoses') ?? DEFAULT_DIAGNOSES
  const [draft, setDraft] = useState<string[] | null>(null)
  const list = draft ?? saved
  const [text, setText] = useState('')
  const [edit, setEdit] = useState<{ i: number; value: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const dirty = JSON.stringify(list) !== JSON.stringify(saved)
  const hidden = DEFAULT_DIAGNOSES.filter((d) => !list.some((x) => same(x, d)))

  const add = (value: string) => {
    const v = value.trim()
    if (!v) return
    if (list.some((x) => same(x, v))) return toast.error(`“${v}” is already in the list`)
    setDraft([...list, v])
  }
  const commitEdit = () => {
    if (!edit) return
    const v = edit.value.trim()
    const original = list[edit.i]
    setEdit(null)
    if (!v || v === original) return
    if (list.some((x, j) => j !== edit.i && same(x, v))) return toast.error(`“${v}” is already in the list`)
    setDraft(list.map((x, j) => (j === edit.i ? v : x)))
  }
  const hide = (i: number) => setDraft(list.filter((_, j) => j !== i))
  const restore = (d: string) => setDraft([...list, d])
  const restoreAll = () => setDraft([...list, ...hidden])

  const save = async () => {
    setBusy(true)
    try {
      // a server function, so Diagnoses follows masters.manage like Medicines (org_features itself needs settings.manage)
      await db.fn.call('save_diagnoses', { org_id: org!.id, diagnoses: list })
      toast.success('Diagnoses saved')
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Diagnoses" subtitle="Quick-pick diagnoses doctors tap while writing a prescription. Tap a diagnosis to rename it, × to hide it." />
      <Card className="pb-5">
        <CardHeader title="Quick-pick list" subtitle={`${list.length} shown · ${hidden.length} hidden basics`} />
        <div className="px-5 pt-4">
          {list.length === 0 && <p className="mb-3 text-sm text-muted">No diagnoses yet. Add some below, or restore the basics.</p>}
          <div className="flex flex-wrap gap-2">
            {list.map((d, i) => edit?.i === i ? (
              <span key={`e${i}`} className="inline-flex max-w-full items-center rounded-full bg-accent/18 px-2.5 py-1 text-xs text-accent-text">
                <input autoFocus value={edit.value} onChange={(e) => setEdit({ i, value: e.target.value })}
                  onBlur={commitEdit} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setEdit(null) }}
                  style={{ width: `${Math.max(8, edit.value.length + 1)}ch` }} className="max-w-full bg-transparent outline-none" aria-label="Edit diagnosis" />
              </span>
            ) : (
              <span key={d} className="inline-flex max-w-full items-center gap-1 rounded-full bg-accent/18 py-1 pl-3 pr-1.5 text-xs text-accent-text">
                <button type="button" onClick={() => setEdit({ i, value: d })} className="truncate text-left hover:underline" title="Click to rename">{d}</button>
                <button type="button" onClick={() => hide(i)} className="grid size-4 place-items-center rounded-full hover:bg-[rgb(var(--line)/0.12)]" aria-label={`Hide ${d}`}><X className="size-3" /></button>
              </span>
            ))}
          </div>
          <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); add(text); setText('') }}>
            <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a diagnosis, e.g. Pulp necrosis — press Enter" />
            <Button type="submit" variant="secondary" icon={<Plus className="size-4" />} disabled={!text.trim()}>Add</Button>
          </form>
        </div>

        {hidden.length > 0 && (
          <div className="mt-6 px-5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="label">Hidden basics</div>
              <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" />} onClick={restoreAll}>Restore all</Button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {hidden.map((d) => (
                <button key={d} type="button" onClick={() => restore(d)} className="rounded-full border hairline px-2.5 py-1 text-xs text-muted hover:text-ink">+ {d}</button>
              ))}
            </div>
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-2 px-5">
          {dirty && <Button variant="ghost" onClick={() => setDraft(null)}>Discard changes</Button>}
          <Button variant="primary" loading={busy} disabled={!dirty} onClick={() => void save()}>Save</Button>
        </div>
      </Card>
    </div>
  )
}
