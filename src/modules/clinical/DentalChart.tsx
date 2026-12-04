/* Interactive odontogram: FDI/Universal numbering, 5 surfaces per tooth, conditions, history. */
import { useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { History, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import type { ChartEntry, Surface, ToothCondition } from '@/data/types'
import { useTenant } from '@/app/tenant'
import { useList } from '@/lib/hooks'
import { cn, fmtDate, isoDate } from '@/lib/utils'
import { ADULT_LOWER, ADULT_UPPER, CHILD_LOWER, CHILD_UPPER, CONDITIONS, conditionByKey, toothLabel, toothName, toothType } from '@/config/dental'
import { Badge, Button, Card, CardHeader } from '@/components/ui/core'
import { Tabs } from '@/components/ui/overlay'
import { Label, Select, Textarea } from '@/components/ui/form'

const SURFACES: Surface[] = ['M', 'O', 'D', 'B', 'L']
const SURF_NAME: Record<Surface, string> = { M: 'Mesial', O: 'Occlusal', D: 'Distal', B: 'Buccal', L: 'Lingual' }

/** Visual tooth with 5-surface diagram + crown silhouette. */
function Tooth({ n, entries, selected, onClick, upper, system }: { n: number; entries: ChartEntry[]; selected: boolean; onClick: () => void; upper: boolean; system: 'fdi' | 'universal' }) {
  const latest = entries.filter((e) => e.status !== 'completed' || ['missing', 'crown', 'implant', 'root_canal', 'filling', 'bridge', 'veneer'].includes(e.condition))
  const whole = latest.find((e) => ['missing', 'crown', 'implant', 'root_canal', 'bridge', 'veneer', 'extraction', 'impacted'].includes(e.condition))
  const surfColor = (s: Surface) => { const e = latest.find((x) => x.surfaces?.includes(s)); return e ? conditionByKey[e.condition]?.color : undefined }
  const planned = entries.some((e) => e.status === 'planned' || e.status === 'in_progress')
  const missing = whole?.condition === 'missing'
  const type = toothType(n)
  const rootH = type === 'molar' ? 16 : 20
  const W = type === 'molar' ? 40 : type === 'premolar' ? 34 : 30
  const wholeColor = whole ? conditionByKey[whole.condition]?.color : undefined

  const crown = (
    <svg width={W} height={30} viewBox="0 0 40 30" className="overflow-visible">
      {/* surfaces: B (outer), L (inner), M/D sides, O centre */}
      <g opacity={missing ? 0.15 : 1}>
        <path d="M4 3 H36 L30 9 H10 Z" fill={surfColor(upper ? 'B' : 'L') ?? 'rgb(var(--surface-2))'} stroke="rgb(var(--line)/0.25)" strokeWidth="0.8" />
        <path d="M4 27 H36 L30 21 H10 Z" fill={surfColor(upper ? 'L' : 'B') ?? 'rgb(var(--surface-2))'} stroke="rgb(var(--line)/0.25)" strokeWidth="0.8" />
        <path d="M4 3 L10 9 V21 L4 27 Z" fill={surfColor(n % 10 && Math.floor(n / 10) % 2 === 1 ? 'D' : 'M') ?? 'rgb(var(--surface-2))'} stroke="rgb(var(--line)/0.25)" strokeWidth="0.8" />
        <path d="M36 3 L30 9 V21 L36 27 Z" fill={surfColor(Math.floor(n / 10) % 2 === 1 ? 'M' : 'D') ?? 'rgb(var(--surface-2))'} stroke="rgb(var(--line)/0.25)" strokeWidth="0.8" />
        <rect x="10" y="9" width="20" height="12" fill={surfColor('O') ?? 'rgb(var(--surface-2))'} stroke="rgb(var(--line)/0.25)" strokeWidth="0.8" />
        {wholeColor && !missing && <rect x="2" y="1" width="36" height="28" rx="6" fill="none" stroke={wholeColor} strokeWidth="2.5" />}
      </g>
      {missing && <path d="M6 4 L34 26 M34 4 L6 26" stroke="rgb(var(--muted))" strokeWidth="2" strokeLinecap="round" />}
    </svg>
  )
  const root = (
    <svg width={W} height={rootH} viewBox={`0 0 40 ${rootH}`} className={cn(upper ? '' : 'rotate-180')}>
      {!missing && (type === 'molar'
        ? <path d={`M8 ${rootH} C8 6 12 2 14 0 M32 ${rootH} C32 6 28 2 26 0 M20 ${rootH} V2`} stroke={whole?.condition === 'root_canal' ? conditionByKey.root_canal.color : 'rgb(var(--line)/0.25)'} strokeWidth={whole?.condition === 'root_canal' ? 3 : 2} fill="none" strokeLinecap="round" />
        : <path d={`M20 ${rootH} C16 10 18 4 20 0`} stroke={whole?.condition === 'root_canal' ? conditionByKey.root_canal.color : 'rgb(var(--line)/0.25)'} strokeWidth={whole?.condition === 'root_canal' ? 3 : 2} fill="none" strokeLinecap="round" />)}
      {whole?.condition === 'implant' && <path d={`M16 ${rootH} V2 M24 ${rootH} V2 M14 ${rootH - 4} H26 M14 ${rootH - 9} H26`} stroke={conditionByKey.implant.color} strokeWidth="2" />}
    </svg>
  )
  return (
    <motion.button type="button" onClick={onClick} whileHover={{ y: upper ? 2 : -2 }} whileTap={{ scale: 0.94 }} title={toothName(n)}
      className={cn('relative flex flex-col items-center gap-0.5 rounded-xl px-0.5 py-1.5 transition-colors', selected ? 'bg-accent/18 ring-1 ring-accent' : 'hover:bg-[rgb(var(--line)/0.05)]')}>
      {upper ? <>{root}{crown}</> : <>{crown}{root}</>}
      <span className={cn('text-[11px] num', selected ? 'text-accent-text font-semibold' : 'text-muted', upper ? 'order-first' : '')}>{toothLabel(n, system)}</span>
      {planned && <span className="absolute right-0.5 top-0.5 size-1.5 rounded-full bg-clay" />}
    </motion.button>
  )
}

export function DentalChart({ patientId, readOnly }: { patientId: string; readOnly?: boolean }) {
  const { org, membership, cfg, can } = useTenant()
  const [dentition, setDentition] = useState<'adult' | 'child'>('adult')
  const [sel, setSel] = useState<number | null>(null)
  const [form, setForm] = useState<{ condition: ToothCondition; status: ChartEntry['status']; surfaces: Surface[]; notes: string }>({ condition: 'caries', status: 'planned', surfaces: [], notes: '' })
  const { rows } = useList('chart_entries', { filters: [{ column: 'patient_id', op: 'eq', value: patientId }], order: [{ column: 'recorded_on', ascending: false }] })
  const byTooth = useMemo(() => rows.reduce((m, e) => { (m[e.tooth] ||= []).push(e); return m }, {} as Record<number, ChartEntry[]>), [rows])
  const system = (org?.settings.tooth_numbering ?? 'fdi') as 'fdi' | 'universal'
  const upper = dentition === 'adult' ? ADULT_UPPER : CHILD_UPPER
  const lower = dentition === 'adult' ? ADULT_LOWER : CHILD_LOWER
  const editable = !readOnly && can('clinical.edit')
  const surfacesOn = cfg('dental_chart', 'surfaces') !== false

  const add = async () => {
    if (!sel) return
    await db.table('chart_entries').insert({ org_id: org!.id, patient_id: patientId, tooth: sel, condition: form.condition, status: form.status, surfaces: form.surfaces, notes: form.notes, doctor_id: membership?.id, recorded_on: isoDate() })
    toast.success(`Tooth ${sel}: ${conditionByKey[form.condition].label} recorded`)
    setForm((f) => ({ ...f, surfaces: [], notes: '' }))
  }
  const setStatus = (e: ChartEntry, status: ChartEntry['status']) => db.table('chart_entries').update(e.id, { status })
  const remove = (e: ChartEntry) => db.table('chart_entries').remove(e.id)

  const legend = CONDITIONS.filter((c) => c.key !== 'healthy' && rows.some((r) => r.condition === c.key))

  return (
    <div className="grid gap-3 xl:grid-cols-[1fr_340px]">
      <Card className="p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div><div className="font-medium">Dental chart</div><div className="text-xs text-muted">Tap a tooth to chart a finding · {system.toUpperCase()} numbering</div></div>
          {cfg('dental_chart', 'show_primary') !== false && <Tabs id="dent" size="sm" value={dentition} onChange={setDentition} items={[{ value: 'adult', label: 'Permanent' }, { value: 'child', label: 'Primary' }]} />}
        </div>
        <div className="scroll-x">
          <div className="mx-auto w-fit min-w-full">
            <div className="flex justify-center gap-0.5">{upper.map((n, i) => <div key={n} className={cn(i === upper.length / 2 && 'ml-3 border-l border-dashed border-[rgb(var(--line)/0.15)] pl-3')}><Tooth n={n} upper entries={byTooth[n] ?? []} selected={sel === n} onClick={() => setSel(n)} system={system} /></div>)}</div>
            <div className="my-2 flex items-center gap-2 text-[11px] text-muted"><span className="h-px flex-1 bg-line" />R · upper / lower · L<span className="h-px flex-1 bg-line" /></div>
            <div className="flex justify-center gap-0.5">{lower.map((n, i) => <div key={n} className={cn(i === lower.length / 2 && 'ml-3 border-l border-dashed border-[rgb(var(--line)/0.15)] pl-3')}><Tooth n={n} upper={false} entries={byTooth[n] ?? []} selected={sel === n} onClick={() => setSel(n)} system={system} /></div>)}</div>
          </div>
        </div>
        {legend.length > 0 && <div className="mt-4 flex flex-wrap gap-3 border-t hairline pt-3 text-[11px] text-muted">{legend.map((c) => <span key={c.key} className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: c.color }} />{c.label}</span>)}<span className="flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-clay" />Planned work</span></div>}
      </Card>

      <Card className="p-5">
        <AnimatePresence mode="wait">
          {sel ? (
            <motion.div key={sel} initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }}>
              <div className="text-3xl font-medium num">{toothLabel(sel, system)}</div>
              <div className="text-sm text-muted">{toothName(sel)}</div>
              {editable && (
                <div className="mt-4 space-y-3">
                  <div><Label>Finding</Label>
                    <div className="flex flex-wrap gap-1.5">{CONDITIONS.filter((c) => c.key !== 'healthy').map((c) => (
                      <button key={c.key} type="button" onClick={() => setForm({ ...form, condition: c.key })} className={cn('flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition', form.condition === c.key ? 'border-transparent bg-ink text-bg' : 'hairline text-ink-2')}>
                        <span className="size-2 rounded-full" style={{ background: c.color }} />{c.label}
                      </button>))}</div>
                  </div>
                  {surfacesOn && <div><Label>Surfaces</Label><div className="flex gap-1.5">{SURFACES.map((s) => (
                    <button key={s} type="button" title={SURF_NAME[s]} onClick={() => setForm({ ...form, surfaces: form.surfaces.includes(s) ? form.surfaces.filter((x) => x !== s) : [...form.surfaces, s] })}
                      className={cn('size-9 rounded-xl text-xs font-semibold transition', form.surfaces.includes(s) ? 'bg-accent text-accent-ink' : 'bg-[rgb(var(--line)/0.07)] text-muted')}>{s}</button>))}</div></div>}
                  <div><Label>Status</Label><Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as ChartEntry['status'] })} options={[{ value: 'planned', label: 'Treatment planned' }, { value: 'existing', label: 'Existing / observed' }, { value: 'in_progress', label: 'In progress' }, { value: 'completed', label: 'Completed today' }]} /></div>
                  <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Notes (optional)" rows={2} />
                  <Button variant="primary" className="w-full justify-center" icon={<Plus className="size-4" />} onClick={() => void add()}>Add to chart</Button>
                </div>
              )}
              <div className="mt-5">
                <div className="label mb-2 flex items-center gap-1.5"><History className="size-3.5" />History</div>
                {(byTooth[sel] ?? []).length === 0 && <div className="text-sm text-muted">No findings — healthy.</div>}
                <div className="space-y-2">
                  {(byTooth[sel] ?? []).map((e) => (
                    <motion.div layout key={e.id} className="rounded-xl border hairline p-2.5 text-sm">
                      <div className="flex items-center gap-2"><span className="size-2.5 rounded-sm" style={{ background: conditionByKey[e.condition]?.color }} /><span className="font-medium">{conditionByKey[e.condition]?.label}</span>{e.surfaces?.length > 0 && <span className="text-xs text-muted">{e.surfaces.join('')}</span>}
                        <Badge tone={e.status === 'completed' ? 'mint' : e.status === 'planned' ? 'clay' : e.status === 'in_progress' ? 'accent' : 'neutral'} className="ml-auto">{e.status.replace('_', ' ')}</Badge></div>
                      {e.notes && <div className="mt-1 text-xs text-ink-2">{e.notes}</div>}
                      <div className="mt-1.5 flex items-center justify-between text-[11px] text-muted"><span>{fmtDate(e.recorded_on)}</span>
                        {editable && <span className="flex gap-2">{e.status !== 'completed' && <button onClick={() => void setStatus(e, 'completed')} className="text-accent-text hover:underline">Mark done</button>}<button onClick={() => void remove(e)} className="hover:text-rose"><Trash2 className="size-3.5" /></button></span>}</div>
                    </motion.div>
                  ))}
                </div>
              </div>
            </motion.div>
          ) : (
            <motion.div key="none" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              <CardHeader className="!p-0" title="Summary" subtitle={`${rows.length} findings across ${Object.keys(byTooth).length} teeth`} />
              <div className="mt-4 space-y-2">
                {Object.entries(byTooth).slice(0, 10).map(([t, list]) => (
                  <button key={t} onClick={() => setSel(Number(t))} className="flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left text-sm hover:bg-[rgb(var(--line)/0.05)]">
                    <span className="w-8 font-medium num">{toothLabel(Number(t), system)}</span>
                    <span className="flex flex-1 flex-wrap gap-1">{list.map((e) => <span key={e.id} className="rounded-full px-2 py-0.5 text-[11px] text-[#15180f]" style={{ background: conditionByKey[e.condition]?.color }}>{conditionByKey[e.condition]?.short || conditionByKey[e.condition]?.label}</span>)}</span>
                  </button>
                ))}
                {rows.length === 0 && <div className="text-sm text-muted">No findings recorded yet. Select a tooth to begin.</div>}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </Card>
    </div>
  )
}
