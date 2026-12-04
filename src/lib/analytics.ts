/* Microsoft Clarity helpers (snippet lives in index.html / app.html). No patient data is ever sent. */
type ClarityFn = (...args: unknown[]) => void
const clarity = (...args: unknown[]) => { try { (window as unknown as { clarity?: ClarityFn }).clarity?.(...args) } catch { /* ignore */ } }

export function tagSession(t: { userId?: string; persona?: string; org?: string; role?: string; plan?: string }) {
  if (t.userId) clarity('identify', t.userId)
  if (t.persona) clarity('set', 'persona', t.persona)
  if (t.org) clarity('set', 'clinic', t.org)
  if (t.role) clarity('set', 'role', t.role)
  if (t.plan) clarity('set', 'plan', t.plan)
}
export const trackEvent = (name: string) => clarity('event', name)
