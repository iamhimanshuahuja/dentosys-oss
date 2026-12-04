import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ArrowDown, ArrowUp, ArrowUpDown, Download, Search, UserPlus, Users } from 'lucide-react'
import { format, isTomorrow, isToday, startOfMonth } from 'date-fns'
import type { Filter } from '@/data/provider'
import { useTenant } from '@/app/tenant'
import { useList } from '@/lib/hooks'
import { age, ago, downloadCsv, fmtDateTime, fullName, money } from '@/lib/utils'
import { Avatar, Badge, Button, EmptyState, PageHeader, Skeleton } from '@/components/ui/core'
import { Tabs } from '@/components/ui/overlay'
import { Select } from '@/components/ui/form'
import { PatientForm } from './PatientForm'
import { fmtPhone } from '@/lib/phone'

const FILTERS: { label: string; filters: Filter[] }[] = [
  { label: 'All', filters: [] },
  { label: 'With dues', filters: [{ column: 'balance', op: 'gt', value: 0 }] },
  { label: 'VIP', filters: [{ column: 'is_vip', op: 'eq', value: true }] },
  { label: 'New this month', filters: [{ column: 'created_at', op: 'gte', value: startOfMonth(new Date()).toISOString() }] },
]

/* Sorting runs on the server (the list is paginated), so every sort is a column the database can order by. */
type SortField = 'name' | 'last_visit' | 'balance' | 'next_visit'
type SortDir = 'asc' | 'desc'
const DEFAULT_DIR: Record<SortField, SortDir> = { name: 'asc', last_visit: 'desc', balance: 'desc', next_visit: 'asc' }
const SORTS: { value: string; label: string; field: SortField; dir: SortDir }[] = [
  { value: 'last_visit:desc', label: 'Last visit · most recent', field: 'last_visit', dir: 'desc' },
  { value: 'last_visit:asc', label: 'Last visit · oldest', field: 'last_visit', dir: 'asc' },
  { value: 'next_visit:asc', label: 'Next appointment · soonest', field: 'next_visit', dir: 'asc' },
  { value: 'next_visit:desc', label: 'Next appointment · latest', field: 'next_visit', dir: 'desc' },
  { value: 'balance:desc', label: 'Balance · highest first', field: 'balance', dir: 'desc' },
  { value: 'balance:asc', label: 'Balance · lowest first', field: 'balance', dir: 'asc' },
  { value: 'name:asc', label: 'Name · A to Z', field: 'name', dir: 'asc' },
  { value: 'name:desc', label: 'Name · Z to A', field: 'name', dir: 'desc' },
]
const orderFor = (field: SortField, dir: SortDir) => {
  const asc = dir === 'asc'
  if (field === 'name') return [{ column: 'first_name', ascending: asc }, { column: 'last_name', ascending: asc }]
  if (field === 'last_visit') return [{ column: 'last_visit_at', ascending: asc, nulls: 'last' as const }, { column: 'created_at', ascending: false }]
  if (field === 'balance') return [{ column: 'balance', ascending: asc }, { column: 'first_name', ascending: true }]
  return [{ column: 'next_visit_at', ascending: asc, nulls: 'last' as const }, { column: 'first_name', ascending: true }]
}
const nextLabel = (iso?: string | null) => {
  if (!iso) return '—'
  const d = new Date(iso)
  if (isToday(d)) return `Today, ${format(d, 'h:mm a')}`
  if (isTomorrow(d)) return `Tomorrow, ${format(d, 'h:mm a')}`
  return fmtDateTime(d)
}

export default function Patients() {
  const nav = useNavigate()
  const { can } = useTenant()
  const [q, setQ] = useState('')
  const [f, setF] = useState('0')
  const [page, setPage] = useState(0)
  const [creating, setCreating] = useState(false)
  const [sort, setSort] = useState<{ field: SortField; dir: SortDir }>({ field: 'last_visit', dir: 'desc' })
  const PAGE = 25
  const { rows, count, loading } = useList('patients', {
    filters: FILTERS[Number(f)].filters,
    search: q ? { term: q, columns: ['first_name', 'last_name', 'phone', 'code', 'email', 'city'] } : undefined,
    order: orderFor(sort.field, sort.dir),
    limit: PAGE, offset: page * PAGE,
  }, { scope: 'clinic' })

  const pickSort = (field: SortField) => {
    setPage(0)
    setSort((cur) => (cur.field === field ? { field, dir: cur.dir === 'asc' ? 'desc' : 'asc' } : { field, dir: DEFAULT_DIR[field] }))
  }
  const sortValue = `${sort.field}:${sort.dir}`
  const SortIcon = ({ field }: { field: SortField }) => sort.field !== field ? <ArrowUpDown className="size-3 opacity-40" /> : sort.dir === 'asc' ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />
  const sortBtn = (field: SortField, label: string, right = false) => (
    <button type="button" onClick={() => pickSort(field)} className={`flex items-center gap-1 hover:text-ink ${right ? 'justify-end' : ''} ${sort.field === field ? 'text-ink' : ''}`}>
      {label}<SortIcon field={field} />
    </button>
  )

  return (
    <div>
      <PageHeader title="Patients" subtitle={`${count.toLocaleString('en-IN')} patient${count === 1 ? '' : 's'}`}
        actions={<>
          {can('patients.export') && <Button variant="ghost" size="sm" icon={<Download className="size-4" />} onClick={() => downloadCsv('patients', rows.map((p) => ({ code: p.code, name: fullName(p), phone: p.phone, email: p.email, city: p.city, source: p.source, balance: p.balance })))}>Export</Button>}
          {can('patients.edit') && <Button variant="primary" icon={<UserPlus className="size-4" />} onClick={() => setCreating(true)}>New patient</Button>}
        </>} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input value={q} onChange={(e) => { setQ(e.target.value); setPage(0) }} placeholder="Name, phone, ID, city…" className="field !rounded-full pl-10" />
        </div>
        <Tabs id="pat-f" size="sm" value={f} onChange={(v) => { setF(v); setPage(0) }} items={FILTERS.map((x, i) => ({ value: String(i), label: x.label }))} />
        <div className="w-full sm:ml-auto sm:w-auto">
          <Select aria-label="Sort patients" value={sortValue} onChange={(e) => { const o = SORTS.find((x) => x.value === e.target.value); if (o) { setPage(0); setSort({ field: o.field, dir: o.dir }) } }}
            options={SORTS.map((o) => ({ value: o.value, label: o.label }))} />
        </div>
      </div>

      <div className="card overflow-hidden">
        {loading ? <div className="space-y-2 p-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
          : rows.length === 0 ? <EmptyState icon={<Users />} title="No patients found" action={can('patients.edit') ? <Button variant="primary" onClick={() => setCreating(true)}>Register patient</Button> : undefined} />
          : (
            <motion.div initial="h" animate="s" variants={{ s: { transition: { staggerChildren: 0.02 } } }} className="divide-y divide-[rgb(var(--line)/0.07)]">
              <div className="hidden grid-cols-[2.2fr_1fr_1.2fr_1fr_1fr_1fr] gap-4 px-5 py-3 text-xs text-muted md:grid"><span>{sortBtn('name', 'Patient')}</span><span>Phone</span><span>Tags</span><span>{sortBtn('last_visit', 'Last visit')}</span><span>{sortBtn('next_visit', 'Next appt')}</span><span className="text-right">{sortBtn('balance', 'Balance', true)}</span></div>
              {rows.map((p) => (
                <motion.button key={p.id} variants={{ h: { opacity: 0, y: 6 }, s: { opacity: 1, y: 0 } }} onClick={() => nav(`/app/patients/${p.id}`)}
                  className="grid w-full grid-cols-[1fr_auto] items-center gap-4 px-5 py-3 text-left transition hover:bg-[rgb(var(--line)/0.035)] md:grid-cols-[2.2fr_1fr_1.2fr_1fr_1fr_1fr]">
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar name={fullName(p)} size={36} />
                    <div className="min-w-0">
                      <div className="truncate font-medium">{fullName(p)} {p.is_vip && <span className="text-accent-text">★</span>}</div>
                      <div className="truncate text-xs text-muted">{p.code} · {p.gender ? p.gender[0].toUpperCase() : ''}{age(p.dob) != null ? `, ${age(p.dob)}y` : ''}{p.city ? ` · ${p.city}` : ''}</div>
                    </div>
                  </div>
                  <span className="hidden text-sm text-ink-2 num md:block">{fmtPhone(p.phone)}</span>
                  <div className="hidden flex-wrap gap-1 md:flex">
                    {p.allergies?.length > 0 && <Badge tone="rose">allergy</Badge>}
                    {p.tags?.slice(0, 2).map((t) => <Badge key={t} tone="violet">{t}</Badge>)}
                    {p.source && <Badge>{p.source}</Badge>}
                  </div>
                  <span className="hidden text-sm text-muted md:block">{p.last_visit_at ? ago(p.last_visit_at) : 'Never'}</span>
                  <span className={`hidden text-sm md:block ${p.next_visit_at ? 'text-ink-2' : 'text-muted'}`}>{nextLabel(p.next_visit_at)}</span>
                  <span className={`text-right text-sm num ${(p.balance ?? 0) > 0 ? 'text-clay font-medium' : 'text-muted'}`}>{(p.balance ?? 0) > 0 ? money(p.balance) : '—'}</span>
                </motion.button>
              ))}
            </motion.div>
          )}
      </div>
      {count > PAGE && (
        <div className="mt-4 flex items-center justify-between text-sm text-muted">
          <span>{page * PAGE + 1}–{Math.min(count, (page + 1) * PAGE)} of {count}</span>
          <div className="flex gap-2"><Button size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button><Button size="sm" disabled={(page + 1) * PAGE >= count} onClick={() => setPage(page + 1)}>Next</Button></div>
        </div>
      )}
      <PatientForm open={creating} onClose={() => setCreating(false)} onSaved={(p) => nav(`/app/patients/${p.id}`)} />
    </div>
  )
}
