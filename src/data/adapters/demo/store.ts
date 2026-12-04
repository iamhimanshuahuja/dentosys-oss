/* In-browser table store used by the demo adapter. Persists to localStorage. */
import type { Filter, ListQuery, ListResult } from '../../provider'
import type { TableName } from '../../types'

type AnyRow = Record<string, unknown> & { id: string }
export type DB = Partial<Record<TableName, AnyRow[]>> & { __meta?: { seededOn: string; version: number } }

const KEY = 'dentosys.demo.v3'
const listeners = new Map<string, Set<() => void>>()

let db: DB | null = null
let saveTimer: number | undefined

export function load(): DB | null {
  if (db) return db
  try { const raw = localStorage.getItem(KEY); db = raw ? (JSON.parse(raw) as DB) : null } catch { db = null }
  return db
}
export function replace(next: DB) { db = next; persistNow(); emitAll() }
export function clear() { db = null; try { localStorage.removeItem(KEY) } catch { /* ignore */ } }

function persistNow() { try { localStorage.setItem(KEY, JSON.stringify(db)) } catch { /* quota – keep in memory */ } }
function persist() { window.clearTimeout(saveTimer); saveTimer = window.setTimeout(persistNow, 150) }

export function rows(t: TableName): AnyRow[] { const d = load()!; return (d[t] ||= []) }

export function emit(t: TableName) { listeners.get(t)?.forEach((cb) => cb()); persist() }
function emitAll() { listeners.forEach((s) => s.forEach((cb) => cb())) }
export function on(t: TableName, cb: () => void) {
  if (!listeners.has(t)) listeners.set(t, new Set())
  listeners.get(t)!.add(cb)
  return () => { listeners.get(t)!.delete(cb) }
}

function match(row: AnyRow, f: Filter) {
  const v = row[f.column] as unknown
  const x = f.value as unknown
  switch (f.op) {
    case 'eq': return v === x
    case 'neq': return v !== x
    case 'gt': return (v as never) > (x as never)
    case 'gte': return (v as never) >= (x as never)
    case 'lt': return (v as never) < (x as never)
    case 'lte': return (v as never) <= (x as never)
    case 'in': return Array.isArray(x) && x.includes(v)
    case 'contains': return Array.isArray(v) && Array.isArray(x) ? x.every((i) => (v as unknown[]).includes(i)) : false
    case 'is': return v == null ? x == null : v === x
    case 'notnull': return v != null
  }
}

export function query(t: TableName, q: ListQuery = {}): ListResult<AnyRow> {
  let out = rows(t).filter((r) => (q.filters ?? []).every((f) => match(r, f)))
  if (q.search?.term) {
    const term = q.search.term.toLowerCase()
    out = out.filter((r) => q.search!.columns.some((c) => String(r[c] ?? '').toLowerCase().includes(term)))
  }
  for (const o of [...(q.order ?? [])].reverse()) {
    const dir = o.ascending === false ? -1 : 1
    out = [...out].sort((a, b) => {
      const av = a[o.column] as never, bv = b[o.column] as never
      if (av == null && bv == null) return 0
      const nullsFirst = o.nulls === 'first'
      if (av == null) return nullsFirst ? -1 : 1
      if (bv == null) return nullsFirst ? 1 : -1
      return av > bv ? dir : av < bv ? -dir : 0
    })
  }
  const count = out.length
  if (q.limit != null) out = out.slice(q.offset ?? 0, (q.offset ?? 0) + q.limit)
  return { rows: out.map((r) => structuredClone(r)), count }
}

/** Shift all date-ish fields by N days so seeded data always looks current. */
const DATE_KEYS = ['starts_at', 'ends_at', 'issued_on', 'due_on', 'received_on', 'spent_on', 'sent_on', 'recorded_on', 'follow_up_on',
  'moved_on', 'sent_at', 'at', 'created_at', 'updated_at', 'last_visit_at', 'next_visit_at', 'accepted_on', 'signed_at', 'expires_on', 'current_period_end', 'trial_ends_at']
export function shiftDates(d: DB, days: number) {
  if (!days) return
  const ms = days * 86400000
  for (const [k, list] of Object.entries(d)) {
    if (k === '__meta' || !Array.isArray(list)) continue
    for (const r of list as AnyRow[]) {
      for (const key of DATE_KEYS) {
        const v = r[key]
        if (typeof v !== 'string' || !v) continue
        const t = Date.parse(v); if (Number.isNaN(t)) continue
        const n = new Date(t + ms)
        r[key] = v.length === 10 ? n.toISOString().slice(0, 10) : n.toISOString()
      }
    }
  }
}
