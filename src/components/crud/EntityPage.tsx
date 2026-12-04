import { fmtPhone, isPhoneKey } from '@/lib/phone'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowDown, ArrowUp, ArrowUpDown, Download, MoreHorizontal, Pencil, Plus, Search, Trash2, Inbox } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import type { Filter } from '@/data/provider'
import type { TableName } from '@/data/types'
import { useList } from '@/lib/hooks'
import { useTenant } from '@/app/tenant'
import { useSession } from '@/app/session'
import { cn, downloadCsv, fmtDate, money } from '@/lib/utils'
import { Badge, Button, EmptyState, PageHeader, Skeleton } from '@/components/ui/core'
import { Drawer, Menu, Tabs, useConfirm } from '@/components/ui/overlay'
import { FieldGrid, Select } from '@/components/ui/form'
import { PeriodPicker, usePeriod } from '@/components/PeriodPicker'
import type { ColumnDef, EntityDef } from './types'

type AnyRow = Record<string, unknown> & { id: string }

export function useRefs(refs?: Partial<Record<string, TableName>>) {
  const { org } = useTenant()
  const [maps, setMaps] = useState<Record<string, Record<string, Record<string, unknown>>>>({})
  const key = JSON.stringify(refs ?? {})
  useEffect(() => {
    if (!refs || !org) return
    let alive = true
    void Promise.all(Object.entries(refs).map(async ([k, t]) => {
      const { rows } = await db.table(t!).list({ filters: t === 'profiles' ? [] : [{ column: 'org_id', op: 'eq', value: org.id }] })
      return [k, Object.fromEntries(rows.map((r) => [r.id, r as unknown as Record<string, unknown>]))] as const
    })).then((entries) => alive && setMaps(Object.fromEntries(entries)))
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, org])
  return maps
}

export function defaultCell(col: ColumnDef, row: AnyRow, def: EntityDef): ReactNode {
  const v = row[col.key]
  const f = def.fields.find((x) => x.key === col.key)
  if (v == null || v === '') return <span className="text-muted">—</span>
  if (f?.type === 'phone' || isPhoneKey(col.key)) return <span className="num whitespace-nowrap">{fmtPhone(v as string)}</span>
  if (f?.type === 'money') return <span className="num">{money(v as number)}</span>
  if (f?.type === 'date') return fmtDate(v as string)
  if (f?.type === 'toggle') return v ? <Badge tone="accent" dot>Yes</Badge> : <Badge>No</Badge>
  if (f?.type === 'select') { const o = f.options?.find((x) => x.value === v); return <Badge tone={(o?.color as never) ?? 'neutral'}>{o?.label ?? String(v)}</Badge> }
  if (Array.isArray(v)) return <span className="text-ink-2">{v.join(', ')}</span>
  return String(v)
}

export function EntityPage({ def, headerExtra, onRowClick }: { def: EntityDef; headerExtra?: ReactNode; onRowClick?: (row: AnyRow) => void }) {
  const { org, clinicId, can, cfg } = useTenant()
  const { session } = useSession()
  const confirm = useConfirm()
  const [search, setSearch] = useState('')
  const [qf, setQf] = useState(0)
  const [editing, setEditing] = useState<AnyRow | null>(null)
  const [values, setValues] = useState<Record<string, unknown>>({})
  const [saving, setSaving] = useState(false)
  const canEdit = def.permission ? can(def.permission) : true
  const [params, setParams] = useSearchParams()

  const period = usePeriod(org?.settings.week_starts_on ?? 1)
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(null)
  const quick = def.quickFilters?.[qf]
  const inPeriod = !!def.periodField && !quick?.ignorePeriod
  const filters: Filter[] = [
    ...(quick?.filters ?? []),
    ...(inPeriod ? [{ column: def.periodField!, op: 'gte' as const, value: period.range.from }, { column: def.periodField!, op: 'lte' as const, value: period.range.to }] : []),
  ]
  const order = sort ? [{ column: sort.key, ascending: sort.dir === 'asc' }, ...(def.order ?? []).filter((o) => o.column !== sort.key)] : def.order
  const { rows, loading } = useList(def.table, { filters, search: search ? { term: search, columns: def.searchColumns } : undefined, order }, { scope: def.scope ?? 'org' })
  const sortables = def.columns.filter((c) => c.sortable)
  const pickSort = (key: string) => setSort((s) => (s?.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === def.periodField || key === 'amount' || key === 'cost' ? 'desc' : 'asc' }))
  const refs = useRefs(def.refs)
  const anyRows = rows as unknown as AnyRow[]

  const openNew = () => {
    const base = Object.fromEntries(def.fields.map((f) => [f.key, f.default ?? (f.type === 'tags' || f.type === 'multiselect' || f.type === 'teeth' ? [] : f.type === 'toggle' ? false : null)]))
    setValues({ ...base, ...(def.defaults?.({ clinicId: clinicId === 'all' ? '' : clinicId, orgId: org?.id ?? '', userId: session?.user.id }) ?? {}) })
    setEditing({ id: '' })
  }
  useEffect(() => { if (params.get('new') === '1' && canEdit && org) { openNew(); setParams({}, { replace: true }) } }, [params, org]) // eslint-disable-line react-hooks/exhaustive-deps
  const openEdit = (r: AnyRow) => { setValues({ ...r }); setEditing(r) }

  const save = async () => {
    const missing = def.fields.filter((f) => f.required && (values[f.key] == null || values[f.key] === '') && (!f.showIf || f.showIf(values)))
    if (missing.length) { toast.error(`Please fill ${missing.map((m) => m.label).join(', ')}`); return }
    setSaving(true)
    try {
      let payload: Record<string, unknown> = Object.fromEntries(def.fields.map((f) => [f.key, values[f.key]]))
      if (def.beforeSave) payload = def.beforeSave({ ...values, ...payload })
      if (editing?.id) { await db.table(def.table).update(editing.id, payload as never); toast.success(`${def.singular} updated`) }
      else {
        if ((def.scope ?? 'org') === 'clinic' && !payload.clinic_id) payload.clinic_id = clinicId === 'all' ? undefined : clinicId
        await db.table(def.table).insert({ org_id: org?.id, ...payload } as never); toast.success(`${def.singular} added`)
      }
      setEditing(null)
    } catch (e) { toast.error((e as Error).message) } finally { setSaving(false) }
  }

  const remove = async (r: AnyRow) => {
    if (!(await confirm({ title: `Delete this ${def.singular.toLowerCase()}?`, body: 'This cannot be undone.', confirm: 'Delete', danger: true }))) return
    await db.table(def.table).remove(r.id); toast.success('Deleted'); setEditing(null)
  }

  const titleCol = def.columns.find((c) => c.mobile === 'title') ?? def.columns[0]
  const subCol = def.columns.find((c) => c.mobile === 'subtitle')
  const metaCols = def.columns.filter((c) => c.mobile === 'meta')
  const cell = (c: ColumnDef, r: AnyRow) => (c.render ? c.render(r as never, { refs, cfg }) : defaultCell(c, r, def))
  const exportRows = useMemo(() => anyRows.map((r) => Object.fromEntries(def.columns.map((c) => [c.label, r[c.key]]))), [anyRows, def.columns])

  return (
    <div>
      <PageHeader title={def.title} subtitle={def.subtitle ?? [inPeriod ? period.range.label : '', `${rows.length} ${rows.length === 1 ? def.singular.toLowerCase() : def.title.toLowerCase()}`, def.sumField ? `total ${money(anyRows.reduce((s, r) => s + (Number(r[def.sumField!]) || 0), 0))}` : ''].filter(Boolean).join(' · ')}
        actions={<>
          {headerExtra}
          <Button variant="ghost" size="sm" icon={<Download className="size-4" />} onClick={() => downloadCsv(def.table, exportRows)}>Export</Button>
          {canEdit && <Button variant="primary" icon={<Plus className="size-4" />} onClick={openNew}>New {def.singular.toLowerCase()}</Button>}
        </>} />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`Search ${def.title.toLowerCase()}…`} className="field !rounded-full pl-10" />
        </div>
        {def.quickFilters && <Tabs id={`qf-${def.table}`} size="sm" value={String(qf)} onChange={(v) => setQf(Number(v))} items={def.quickFilters.map((q, i) => ({ value: String(i), label: q.label }))} />}
        {inPeriod && <PeriodPicker p={period} />}
        {sortables.length > 0 && (
          <div className="flex items-center gap-1 md:hidden">
            <Select aria-label="Sort by" className="!w-auto !py-1.5" value={sort?.key ?? ''} onChange={(e) => e.target.value ? setSort({ key: e.target.value, dir: sort?.dir ?? 'asc' }) : setSort(null)} placeholder="Sort: default" options={sortables.map((c) => ({ value: c.key, label: `Sort: ${c.label}` }))} />
            {sort && <Button variant="ghost" size="icon" className="size-8" aria-label={sort.dir === 'asc' ? 'Ascending, switch to descending' : 'Descending, switch to ascending'} onClick={() => pickSort(sort.key)}>{sort.dir === 'asc' ? <ArrowUp className="size-4" /> : <ArrowDown className="size-4" />}</Button>}
          </div>
        )}
      </div>

      <div className="card overflow-hidden">
        {loading ? (
          <div className="space-y-2 p-4">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-11" />)}</div>
        ) : rows.length === 0 ? (
          <EmptyState icon={def.icon ?? <Inbox />} title={search ? 'Nothing matches your search' : inPeriod ? `No ${def.title.toLowerCase()} in this period` : `No ${def.title.toLowerCase()} yet`} body={def.emptyBody}
            action={canEdit && !search ? <Button variant="primary" icon={<Plus className="size-4" />} onClick={openNew}>Add {def.singular.toLowerCase()}</Button> : undefined} />
        ) : (
          <>
            {/* desktop table */}
            <table className="hidden w-full text-sm md:table">
              <thead><tr className="border-b hairline text-left">{def.columns.map((c) => <th key={c.key} className={cn('px-4 py-3 text-xs font-medium text-muted', c.align === 'right' && 'text-right')} aria-sort={sort?.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                {c.sortable
                  ? <button type="button" onClick={() => pickSort(c.key)} className={cn('inline-flex items-center gap-1 hover:text-ink', sort?.key === c.key && 'text-ink', c.align === 'right' && 'flex-row-reverse')}>{c.label}{sort?.key === c.key ? (sort.dir === 'asc' ? <ArrowUp className="size-3.5" /> : <ArrowDown className="size-3.5" />) : <ArrowUpDown className="size-3.5 opacity-40" />}</button>
                  : c.label}</th>)}<th className="w-10" /></tr></thead>
              <motion.tbody initial="hidden" animate="show" variants={{ show: { transition: { staggerChildren: 0.02 } } }}>
                {anyRows.map((r) => (
                  <motion.tr key={r.id} variants={{ hidden: { opacity: 0, y: 6 }, show: { opacity: 1, y: 0 } }}
                    onClick={() => (onRowClick ? onRowClick(r) : canEdit && openEdit(r))}
                    className="group cursor-pointer border-b hairline last:border-0 transition-colors hover:bg-[rgb(var(--line)/0.035)]">
                    {def.columns.map((c) => <td key={c.key} className={cn('px-4 py-3', c.align === 'right' && 'text-right', c.className)}>{cell(c, r)}</td>)}
                    <td className="px-2" onClick={(e) => e.stopPropagation()}>
                      {canEdit && <Menu trigger={<Button variant="ghost" size="icon" className="opacity-0 group-hover:opacity-100"><MoreHorizontal className="size-4" /></Button>}
                        items={[{ label: 'Edit', icon: <Pencil />, onClick: () => openEdit(r) }, { label: 'Delete', icon: <Trash2 />, danger: true, onClick: () => void remove(r), hidden: def.deletable === false }]} />}
                    </td>
                  </motion.tr>
                ))}
              </motion.tbody>
            </table>
            {/* mobile cards */}
            <div className="divide-y divide-[rgb(var(--line)/0.08)] md:hidden">
              {anyRows.map((r) => (
                <button key={r.id} onClick={() => (onRowClick ? onRowClick(r) : canEdit && openEdit(r))} className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left active:bg-[rgb(var(--line)/0.04)]">
                  <div className="min-w-0"><div className="truncate font-medium">{cell(titleCol, r)}</div>{subCol && <div className="truncate text-xs text-muted">{cell(subCol, r)}</div>}</div>
                  <div className="flex shrink-0 flex-col items-end gap-1 text-xs">{metaCols.map((c) => <div key={c.key}>{cell(c, r)}</div>)}</div>
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      <Drawer open={!!editing} onClose={() => setEditing(null)} title={editing?.id ? `Edit ${def.singular.toLowerCase()}` : `New ${def.singular.toLowerCase()}`}
        footer={<>
          {editing?.id && def.deletable !== false && <Button variant="ghost" className="mr-auto text-rose" icon={<Trash2 className="size-4" />} onClick={() => editing && void remove(editing)}>Delete</Button>}
          <Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
          <Button variant="primary" loading={saving} onClick={() => void save()}>Save</Button>
        </>}>
        <AnimatePresence mode="wait">
          <FieldGrid fields={def.fields} values={values} onChange={(k, v) => setValues((s) => ({ ...s, [k]: v }))} />
        </AnimatePresence>
      </Drawer>
    </div>
  )
}
