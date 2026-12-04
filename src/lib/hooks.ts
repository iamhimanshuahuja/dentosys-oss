/* Tiny data hooks over the DataProvider (no extra dependency). Live-updates via subscribe(). */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { db, onDataChange } from '@/data'
import type { Filter, ListQuery } from '@/data/provider'
import type { ID, TableName, Tables } from '@/data/types'
import { useTenant } from '@/app/tenant'

/** Refetch triggers shared by useList/useRow: local writes (instant), backend realtime,
 *  tab focus / coming back online, and a gentle background poll so screens left open
 *  (front desk, queue) stay current even when realtime is unavailable. */
const POLL_MS = 45_000
function useLiveRefresh(table: string, refetch: () => void, enabled = true) {
  const ref = useRef(refetch)
  ref.current = refetch
  useEffect(() => {
    if (!enabled) return
    let t: ReturnType<typeof setTimeout> | undefined
    const kick = () => { clearTimeout(t); t = setTimeout(() => ref.current(), 60) } // coalesce bursts
    const offBus = onDataChange((tb) => { if (tb === table || tb === '*') kick() })
    const offRt = db.table(table as TableName).subscribe?.(kick)
    const onVis = () => { if (document.visibilityState === 'visible') kick() }
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('focus', onVis)
    window.addEventListener('online', kick)
    const poll = setInterval(() => { if (document.visibilityState === 'visible') ref.current() }, POLL_MS)
    return () => {
      clearTimeout(t); clearInterval(poll); offBus(); offRt?.()
      document.removeEventListener('visibilitychange', onVis); window.removeEventListener('focus', onVis); window.removeEventListener('online', kick)
    }
  }, [table, enabled])
}

/** Tables that are NOT scoped by org_id */
const GLOBAL_TABLES: TableName[] = ['organizations', 'profiles', 'leads', 'platform_settings', 'lead_messages']

export function useList<K extends TableName>(table: K, query: ListQuery = {}, opts: { enabled?: boolean; scope?: 'org' | 'clinic' | 'none' } = {}) {
  const { org, clinicId } = useTenant()
  const [rows, setRows] = useState<Tables[K][]>([])
  const [count, setCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)
  const enabled = opts.enabled ?? true
  const scope = opts.scope ?? (GLOBAL_TABLES.includes(table) ? 'none' : 'org')
  const key = JSON.stringify([table, query, org?.id, clinicId, scope, enabled])
  const keyRef = useRef(key)
  keyRef.current = key

  const fetcher = useCallback(async () => {
    if (!enabled) { setLoading(false); return }
    const filters: Filter[] = [...(query.filters ?? [])]
    if (scope !== 'none' && org) filters.push({ column: 'org_id', op: 'eq', value: org.id })
    if (scope === 'clinic' && clinicId !== 'all') filters.push({ column: 'clinic_id', op: 'eq', value: clinicId })
    try {
      const k = keyRef.current
      const res = await db.table(table).list({ ...query, filters })
      if (k !== keyRef.current) return
      setRows(res.rows); setCount(res.count); setError(null)
    } catch (e) { setError(e as Error) } finally { setLoading(false) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  useEffect(() => { setLoading(true); void fetcher() }, [fetcher])
  useLiveRefresh(table, () => void fetcher(), enabled)

  return { rows, count, loading, error, refresh: fetcher }
}

export function useRow<K extends TableName>(table: K, id: ID | null | undefined) {
  const [row, setRow] = useState<Tables[K] | null>(null)
  const [loading, setLoading] = useState(true)
  const fetcher = useCallback(async () => {
    if (!id) { setRow(null); setLoading(false); return }
    setRow(await db.table(table).get(id)); setLoading(false)
  }, [table, id])
  useEffect(() => { setLoading(true); void fetcher() }, [fetcher])
  useLiveRefresh(table, () => void fetcher(), !!id)
  return { row, loading, refresh: fetcher, setRow }
}

/** Index rows by id for quick lookups (patients, doctors…) */
export function useIndex<T extends { id: ID }>(rows: T[]) {
  return useMemo(() => Object.fromEntries(rows.map((r) => [r.id, r])) as Record<ID, T>, [rows])
}

export function useLocalState<T>(key: string, initial: T) {
  const [v, setV] = useState<T>(() => {
    try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : initial } catch { return initial }
  })
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(v)) } catch { /* ignore */ } }, [key, v])
  return [v, setV] as const
}

export function useMediaQuery(q: string) {
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches)
  useEffect(() => { const mq = window.matchMedia(q); const h = () => setM(mq.matches); mq.addEventListener('change', h); return () => mq.removeEventListener('change', h) }, [q])
  return m
}

export function useHotkey(combo: string, cb: (e: KeyboardEvent) => void) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const parts = combo.toLowerCase().split('+')
      const key = parts.at(-1)
      const mod = parts.includes('mod') ? e.metaKey || e.ctrlKey : true
      if (mod && e.key.toLowerCase() === key) { e.preventDefault(); cb(e) }
    }
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h)
  }, [combo, cb])
}
