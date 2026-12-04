/* Periodontal chart: 6-point probing depth, bleeding on probing, mobility and furcation per tooth (migration 0029).
   Sites per tooth: buccal distal / mid / mesial, then lingual (palatal) distal / mid / mesial. */
import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { Activity, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import type { Patient, PerioTooth } from '@/data/types'
import { useTenant } from '@/app/tenant'
import { useIndex, useList } from '@/lib/hooks'
import { cn, fmtDate, isoDate } from '@/lib/utils'
import { Badge, Button, Card, EmptyState } from '@/components/ui/core'
import { Textarea } from '@/components/ui/form'

const UPPER = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28]
const LOWER = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38]
const MOLARS = new Set([18, 17, 16, 26, 27, 28, 48, 47, 46, 36, 37, 38, 14, 24])

export function perioSummary(data: Record<string, PerioTooth>) {
  let sites = 0, bop = 0, deep = 0, sum = 0
  const mobile: number[] = [], furc: number[] = [], missing: number[] = []
  for (const [t, v] of Object.entries(data)) {
    if (v.missing) { missing.push(Number(t)); continue }
    v.pd?.forEach((d, i) => { if (d != null && !Number.isNaN(d)) { sites++; sum += d; if (d >= 5) deep++; if (v.bop?.[i]) bop++ } })
    if ((v.mob ?? 0) > 0) mobile.push(Number(t))
    if ((v.fur ?? 0) > 0) furc.push(Number(t))
  }
  return { sites, bopPct: sites ? Math.round((bop / sites) * 100) : 0, deep, mean: sites ? Math.round((sum / sites) * 10) / 10 : 0, mobile, furc, missing }
}

const pdTone = (d?: number | null) => d == null ? '' : d >= 6 ? 'bg-rose/25 text-rose' : d >= 4 ? 'bg-clay/25 text-clay' : ''

function ToothColumn({ tooth, v, onChange, upper, ro }: { tooth: number; v: PerioTooth; onChange: (v: PerioTooth) => void; upper: boolean; ro?: boolean }) {
  const set = (patch: Partial<PerioTooth>) => { if (!ro) onChange({ ...v, ...patch }) }
  const pd = v.pd ?? [null, null, null, null, null, null]
  const bop = v.bop ?? [false, false, false, false, false, false]
  const row = (side: 0 | 1) => (
    <div className="grid grid-cols-3 gap-px">
      {[0, 1, 2].map((k) => {
        const i = side * 3 + k
        return (
          <div key={i} className="flex flex-col items-center gap-0.5">
            <input inputMode="numeric" disabled={v.missing} readOnly={ro} tabIndex={ro ? -1 : undefined} aria-label={`${tooth} ${side ? 'lingual' : 'buccal'} ${['distal', 'mid', 'mesial'][k]} depth`}
              value={pd[i] ?? ''} onChange={(e) => {
                const raw = e.target.value.replace(/\D/g, '').slice(0, 2); const next = [...pd]; next[i] = raw === '' ? null : Number(raw); set({ pd: next })
                if (raw.length === 2 || (raw.length === 1 && raw !== '1')) {   // jump to the next site
                  const all = [...(e.target.closest('[data-perio-row]')?.querySelectorAll<HTMLInputElement>('input:not(:disabled)') ?? [])]
                  all[all.indexOf(e.target) + 1]?.focus()
                }
              }}
              className={cn('h-7 w-[19px] rounded-md bg-[rgb(var(--line)/0.06)] text-center text-[12px] outline-none num focus:ring-1 focus:ring-accent disabled:opacity-30', pdTone(pd[i]))} />
            <button type="button" disabled={v.missing || ro} aria-label={`${tooth} site ${i + 1} bleeding`} aria-pressed={!!bop[i]} onClick={() => { const next = [...bop]; next[i] = !next[i]; set({ bop: next }) }}
              className={cn('size-2.5 rounded-full border transition', bop[i] ? 'border-transparent bg-rose' : 'hairline')} />
          </div>
        )
      })}
    </div>
  )
  return (
    <div className={cn('flex w-[64px] shrink-0 flex-col gap-1.5 rounded-xl border p-1.5', v.missing ? 'border-dashed hairline opacity-50' : 'hairline')} data-tooth={tooth}>
      {upper && <button type="button" tabIndex={ro ? -1 : undefined} onClick={() => set({ missing: !v.missing })} className="text-center text-xs font-medium num" title={ro ? undefined : 'Tap to mark missing'}>{tooth}</button>}
      {row(upper ? 0 : 1)}
      <div className="flex items-center justify-between gap-1 text-[10px] text-muted">
        <select aria-label={`${tooth} mobility`} disabled={v.missing || ro} value={v.mob ?? 0} onChange={(e) => set({ mob: Number(e.target.value) })} className={cn('h-5 w-[27px] appearance-none rounded bg-[rgb(var(--line)/0.06)] text-center text-[11px] outline-none', (v.mob ?? 0) > 0 && 'text-clay')}>{[0, 1, 2, 3].map((n) => <option key={n} value={n}>{n ? `M${n}` : 'M'}</option>)}</select>
        {MOLARS.has(tooth) ? <select aria-label={`${tooth} furcation`} disabled={v.missing || ro} value={v.fur ?? 0} onChange={(e) => set({ fur: Number(e.target.value) })} className={cn('h-5 w-[27px] appearance-none rounded bg-[rgb(var(--line)/0.06)] text-center text-[11px] outline-none', (v.fur ?? 0) > 0 && 'text-clay')}>{[0, 1, 2, 3].map((n) => <option key={n} value={n}>{n ? `F${n}` : 'F'}</option>)}</select> : <span className="w-[27px]" />}
      </div>
      {row(upper ? 1 : 0)}
      {!upper && <button type="button" tabIndex={ro ? -1 : undefined} onClick={() => set({ missing: !v.missing })} className="text-center text-xs font-medium num" title={ro ? undefined : 'Tap to mark missing'}>{tooth}</button>}
    </div>
  )
}

function Arch({ teeth, data, setTooth, upper, ro }: { teeth: number[]; data: Record<string, PerioTooth>; setTooth: (t: number, v: PerioTooth) => void; upper: boolean; ro?: boolean }) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-[11px] text-muted"><span>{upper ? 'Upper · buccal on top, palatal below' : 'Lower · lingual on top, buccal below'}</span><span>R ← → L</span></div>
      <div className="-mx-1 overflow-x-auto px-1 pb-2" data-perio-row>
        <div className="flex gap-1">{teeth.map((t) => <ToothColumn key={t} tooth={t} upper={upper} ro={ro} v={data[t] ?? {}} onChange={(v) => setTooth(t, v)} />)}</div>
      </div>
    </div>
  )
}

export function PerioChartTab({ patient }: { patient: Patient }) {
  const { org, membership, members, can } = useTenant()
  const M = useIndex(members)
  const charts = useList('perio_charts', { filters: [{ column: 'patient_id', op: 'eq', value: patient.id }], order: [{ column: 'charted_on', ascending: false }] }).rows
  const [editing, setEditing] = useState<{ id?: string; data: Record<string, PerioTooth>; notes: string } | null>(null)
  const [viewId, setViewId] = useState<string | null>(null)
  const view = charts.find((c) => c.id === viewId) ?? charts[0]
  const startNew = () => {
    const last = charts[0]
    const data: Record<string, PerioTooth> = {}
    if (last) for (const [t, v] of Object.entries(last.data)) if (v.missing) data[t] = { missing: true }   // keep missing teeth
    setEditing({ data, notes: '' })
  }
  const save = async () => {
    if (!editing) return
    const row = { data: editing.data, notes: editing.notes || null }
    if (editing.id) await db.table('perio_charts').update(editing.id, row)
    else await db.table('perio_charts').insert({ org_id: org!.id, patient_id: patient.id, doctor_id: membership?.id, charted_on: isoDate(), ...row })
    toast.success('Perio chart saved'); setEditing(null)
  }
  const sm = useMemo(() => perioSummary(editing?.data ?? view?.data ?? {}), [editing, view])
  const prev = view ? charts[charts.indexOf(view) + 1] : undefined
  const prevSm = prev ? perioSummary(prev.data) : null

  const Summary = () => (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-perio-summary>
      {[
        { k: 'Bleeding (BOP)', v: `${sm.bopPct}%`, was: prevSm && `${prevSm.bopPct}%`, bad: sm.bopPct > 30 },
        { k: 'Sites ≥ 5 mm', v: String(sm.deep), was: prevSm && String(prevSm.deep), bad: sm.deep > 0 },
        { k: 'Mean depth', v: `${sm.mean} mm`, was: prevSm && `${prevSm.mean} mm`, bad: sm.mean >= 4 },
        { k: 'Mobility / furcation', v: `${sm.mobile.length} / ${sm.furc.length}`, was: prevSm && `${prevSm.mobile.length} / ${prevSm.furc.length}`, bad: sm.mobile.length + sm.furc.length > 0 },
      ].map((x) => (
        <div key={x.k} className="rounded-2xl bg-[rgb(var(--line)/0.04)] px-3 py-2.5">
          <div className="text-[11px] text-muted">{x.k}</div>
          <div className={cn('text-lg font-medium num', x.bad && 'text-clay')}>{x.v}</div>
          {!editing && x.was && <div className="text-[11px] text-muted">was {x.was}</div>}
        </div>
      ))}
    </div>
  )

  if (editing) {
    const setTooth = (t: number, v: PerioTooth) => setEditing((e) => e && ({ ...e, data: { ...e.data, [t]: v } }))
    return (
      <Card className="space-y-4 p-4 sm:p-5" data-perio-editor>
        <div className="flex flex-wrap items-center justify-between gap-2"><div className="font-medium">{editing.id ? 'Edit perio chart' : 'New perio chart'} <span className="text-xs font-normal text-muted">· type depths in mm, tap a dot for bleeding, tap a tooth number to mark it missing</span></div></div>
        <Summary />
        <Arch teeth={UPPER} data={editing.data} setTooth={setTooth} upper />
        <Arch teeth={LOWER} data={editing.data} setTooth={setTooth} upper={false} />
        <Textarea rows={2} value={editing.notes} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} placeholder="Diagnosis and plan, e.g. Stage III Grade B periodontitis. SRP in 2 visits, review in 6 weeks." />
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button><Button variant="primary" onClick={() => void save()}>Save chart</Button></div>
      </Card>
    )
  }
  if (!charts.length) return <Card><EmptyState icon={<Activity />} title="No perio chart yet" body="Record 6-point probing depths, bleeding, mobility and furcation, and compare at every review." action={can('clinical.edit') ? <Button variant="primary" icon={<Plus className="size-4" />} onClick={startNew}>New perio chart</Button> : undefined} /></Card>
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">{charts.map((c) => <button key={c.id} type="button" onClick={() => setViewId(c.id)} className={cn('rounded-full border px-3 py-1.5 text-xs', c.id === view?.id ? 'border-transparent bg-accent text-accent-ink' : 'hairline text-muted')}>{fmtDate(c.charted_on, 'd MMM yyyy')}</button>)}</div>
        {can('clinical.edit') && <div className="flex gap-2">{view && <Button size="sm" variant="ghost" onClick={() => setEditing({ id: view.id, data: structuredClone(view.data), notes: view.notes ?? '' })}>Edit</Button>}<Button size="sm" variant="primary" icon={<Plus className="size-4" />} onClick={startNew}>New charting</Button></div>}
      </div>
      {view && (
        <motion.div key={view.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
          <Card className="space-y-4 p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-2 text-sm"><span className="font-medium">Charted {fmtDate(view.charted_on)}</span><span className="text-muted">· {M[view.doctor_id ?? '']?.full_name ?? ''}</span>{sm.missing.length > 0 && <Badge className="!normal-case">Missing {sm.missing.join(', ')}</Badge>}</div>
            <Summary />
            <div className="space-y-2"><Arch ro teeth={UPPER} data={view.data} setTooth={() => undefined} upper /><Arch ro teeth={LOWER} data={view.data} setTooth={() => undefined} upper={false} /></div>
            {view.notes && <p className="rounded-xl bg-[rgb(var(--line)/0.04)] px-3 py-2 text-sm text-ink-2">{view.notes}</p>}
          </Card>
        </motion.div>
      )}
    </div>
  )
}
