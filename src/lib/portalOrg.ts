/* Which clinic the portal user is viewing. A login can be linked to several clinics (same phone / email at each).
   - sessionStorage: the clinic chosen (or opened via a clinic link) in this browser session; until set, a multi-clinic login is asked.
   - localStorage: the last clinic used on this device, only to highlight a default in the picker. */
const SESSION = 'dentosys.portal.org'
const LAST = 'dentosys.portal.org.last'

export const getPortalOrg = (): string | null => { try { return sessionStorage.getItem(SESSION) } catch { return null } }
export const lastPortalOrg = (): string | null => { try { return localStorage.getItem(LAST) } catch { return null } }
export const setPortalOrg = (id: string) => {
  try { sessionStorage.setItem(SESSION, id) } catch { /* storage blocked: the picker just appears again */ }
  try { localStorage.setItem(LAST, id) } catch { /* ignore */ }
}
export const clearPortalOrg = () => { try { sessionStorage.removeItem(SESSION) } catch { /* ignore */ } }
