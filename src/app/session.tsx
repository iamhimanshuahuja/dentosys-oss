import { setHostBadgeHidden } from '@/lib/hostBadge'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { db } from '@/data'
import { stopImpersonation } from './impersonation'
import type { Session } from '@/data/provider'

interface SessionCtx { session: Session | null; loading: boolean; signOut: () => Promise<void> }
const sameSession = (a: Session | null, b: Session | null) =>
  a === b || (!!a && !!b && JSON.stringify(a.user) === JSON.stringify(b.user))

const Ctx = createContext<SessionCtx>({ session: null, loading: true, signOut: async () => {} })

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let alive = true
    void db.auth.getSession().then((s) => { if (alive) { setSession(s); setLoading(false) } })
    // Supabase re-announces the same sign-in on tab focus and on every token refresh. Keep the same object when it is the
    // same person, or everything that depends on the session reloads and the app flashes its loading screen.
    const off = db.auth.onChange((s) => setSession((prev) => (sameSession(prev, s) ? prev : s)))
    return () => { alive = false; off() }
  }, [])
  useEffect(() => { if (!loading) setHostBadgeHidden(!!session) }, [session, loading])
  return <Ctx.Provider value={{ session, loading, signOut: () => { stopImpersonation(); return db.auth.signOut() } }}>{children}</Ctx.Provider>
}

export const useSession = () => useContext(Ctx)
