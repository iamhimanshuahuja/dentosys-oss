/* Adapter factory. Swap backends with one env var: VITE_DATA_PROVIDER=supabase | demo */
import type { DataProvider } from './provider'
import { createDemoProvider } from './adapters/demo'
import { createSupabaseProvider } from './adapters/supabase'
import { isReadOnlyImpersonation as isImpersonating } from '@/app/impersonation'
import { normPhone, normPhonesIn, phoneSearchTerm } from '@/lib/phone'
import { titleCaseName } from '@/lib/utils'

/** Name columns that are tidied on every write ("himanshu ahuja" → "Himanshu Ahuja"). Same list as migrations 0019 (people) and 0020 (inventory). */
const NAME_COLS: Record<string, string[]> = { patients: ['first_name', 'last_name'], memberships: ['full_name'], profiles: ['full_name'], inventory_items: ['name'] }
function normNamesIn<T>(table: string, obj: T): T {
  const cols = NAME_COLS[table]
  if (!cols || !obj || typeof obj !== 'object') return obj
  const o = { ...(obj as Record<string, unknown>) }
  for (const c of cols) if (typeof o[c] === 'string') o[c] = titleCaseName(o[c] as string)
  return o as T
}

import { DATA_PROVIDER, SUPABASE_KEY, SUPABASE_URL } from '@/lib/env'

function create(): DataProvider {
  if (DATA_PROVIDER === 'supabase') {
    if (!SUPABASE_URL || !SUPABASE_KEY) { console.warn('[dentosys] Supabase env missing — falling back to demo data'); return createDemoProvider() }
    return createSupabaseProvider(SUPABASE_URL, SUPABASE_KEY)
  }
  return createDemoProvider()
}

/** While a super admin is viewing as someone else, every write is blocked (read-only impersonation). */
const READ_ONLY_FNS = new Set(['public_clinic', 'public_portal', 'public_slots', 'public_document', 'public_appointment', 'message_delivery', 'ai_quota', 'public_declaration', 'public_status', 'health', 'check_coupon', 'public_check_coupon', 'public_submit_declaration', 'portal_members', 'public_checkin_info', 'payment_keys_status', 'privacy_notice'])
/** Billing records are kept forever: they are soft-deleted, never removed. */
const NEVER_REMOVE = new Set<string>(['invoices', 'payments'])
const blocked = () => Promise.reject(new Error('Read-only: you are viewing as another user. Exit “view as” to make changes.'))

/* ── Local change bus ─────────────────────────────────────────────
   Every successful write emits the table name, so every useList/useRow
   showing that table refetches instantly — no reload, no dependence on
   the backend's realtime feed (which is a bonus on top, not a requirement). */
type Listener = (table: string) => void
const listeners = new Set<Listener>()
export function onDataChange(cb: Listener) { listeners.add(cb); return () => { listeners.delete(cb) } }
export function emitChange(table: string) { for (const l of [...listeners]) { try { l(table) } catch { /* ignore */ } } }
/** In-flight write counter → drives the thin progress bar at the top of the app. */
let pending = 0
const busyListeners = new Set<(n: number) => void>()
export function onBusy(cb: (n: number) => void) { busyListeners.add(cb); cb(pending); return () => { busyListeners.delete(cb) } }
const setPending = (d: number) => { pending = Math.max(0, pending + d); for (const l of [...busyListeners]) l(pending) }
const after = <T,>(table: string, pr: Promise<T>) => {
  setPending(1)
  return pr.then((v) => { emitChange(table); return v }).finally(() => setPending(-1))
}

/** Normalise phone numbers (+91…) in server-function arguments. */
function normFnArgs(name: string, args: Record<string, unknown>) {
  const a = normPhonesIn(args)
  if (name === 'send_message' && typeof a.to === 'string') a.to = normPhone(a.to)
  if (name === 'submit_lead' && a.lead) a.lead = normPhonesIn(a.lead)
  if (name === 'update_my_membership' && a.patch) a.patch = normPhonesIn(a.patch)
  return a
}

function guard(p: DataProvider): DataProvider {
  return {
    ...p,
    name: p.name,
    auth: {
      ...p.auth,
      signUp: (a) => p.auth.signUp({ ...a, phone: a.phone ? normPhone(a.phone) : a.phone }),
      signInWithOtp: (id) => p.auth.signInWithOtp(id.includes('@') ? id : normPhone(id)),
      verifyOtp: (id, token) => p.auth.verifyOtp(id.includes('@') ? id : normPhone(id), token),
    },
    storage: { ...p.storage, upload: (...a) => (isImpersonating() ? blocked() : p.storage.upload(...a)), remove: (...a) => (isImpersonating() ? blocked() : p.storage.remove(...a)) },
    fn: { call: (name, args) => { args = normFnArgs(name, args); return isImpersonating() && !READ_ONLY_FNS.has(name) ? blocked() : READ_ONLY_FNS.has(name) || name === 'next_number' ? p.fn.call(name, args) : after(name === 'ai' ? 'ai_summaries' : '*', p.fn.call(name, args)) } },
    table: (name) => {
      const r = p.table(name)
      return {
        ...r,
        list: (q = {}) => r.list(q.search?.term ? { ...q, search: { ...q.search, term: phoneSearchTerm(q.search.term) } } : q),
        get: r.get.bind(r), subscribe: r.subscribe?.bind(r),
        insert: (row) => (isImpersonating() ? blocked() : after(name, r.insert(normNamesIn(name, normPhonesIn(row))))),
        insertMany: (rows) => (isImpersonating() ? blocked() : after(name, r.insertMany(rows.map((x) => normNamesIn(name, normPhonesIn(x)))))),
        update: (id, patch) => (isImpersonating() ? blocked() : after(name, r.update(id, normNamesIn(name, normPhonesIn(patch))))),
        // Invoices and payments are never hard-deleted: owners soft-delete them (see soft_delete_invoice / soft_delete_payment).
        remove: (id) => (NEVER_REMOVE.has(name) ? Promise.reject(new Error(`${name} can't be deleted. Use the owner's delete option, which keeps the record in the audit log.`)) : isImpersonating() ? blocked() : after(name, r.remove(id))),
      }
    },
    reset: p.reset,
  }
}

/** Unguarded access — only for logging the start of an impersonation session. */
export const rawDb: DataProvider = create()
export const db: DataProvider = guard(rawDb)
export type { DataProvider } from './provider'
export * from './types'
