/* Super-admin "view as" (impersonation). Stored per browser tab (sessionStorage) so it never leaks
   into other tabs. Read-only by default (enforced in src/data/index.ts); the super admin can switch
   on editing for the session — every change is still audited under the super admin's own account. */

export interface Impersonation {
  user_id: string
  name: string
  role: string
  org_id: string
  org_name: string
  kind: 'staff' | 'patient'
  started_at: string
  /** super admin unlocked editing for this view-as session */
  edit?: boolean
}

const KEY = 'dentosys.impersonate'
const listeners = new Set<() => void>()

export function getImpersonation(): Impersonation | null {
  try { const raw = sessionStorage.getItem(KEY); return raw ? (JSON.parse(raw) as Impersonation) : null } catch { return null }
}
export function startImpersonation(i: Omit<Impersonation, 'started_at'>) {
  sessionStorage.setItem(KEY, JSON.stringify({ ...i, started_at: new Date().toISOString() }))
  listeners.forEach((l) => l())
}
export function stopImpersonation() { sessionStorage.removeItem(KEY); listeners.forEach((l) => l()) }
export function onImpersonationChange(cb: () => void) { listeners.add(cb); return () => { listeners.delete(cb) } }
export const isImpersonating = () => getImpersonation() != null
/** Writes are blocked only while viewing as someone in read-only mode. */
export const isReadOnlyImpersonation = () => { const i = getImpersonation(); return !!i && !i.edit }
export function setImpersonationEdit(edit: boolean) {
  const i = getImpersonation(); if (!i) return
  sessionStorage.setItem(KEY, JSON.stringify({ ...i, edit }))
  listeners.forEach((l) => l())
}
