/* "Keep me signed in": when on, the session lives in localStorage (survives browser restarts);
   when off, it lives in sessionStorage and ends when the browser/tab is closed. */
const KEY = 'dentosys.remember'
export const getRemember = () => { try { return localStorage.getItem(KEY) !== '0' } catch { return true } }
export const setRemember = (v: boolean) => { try { localStorage.setItem(KEY, v ? '1' : '0') } catch { /* ignore */ } }

/** Storage adapter used for auth sessions (Supabase + demo). */
export const authStorage = {
  getItem: (k: string) => { try { return localStorage.getItem(k) ?? sessionStorage.getItem(k) } catch { return null } },
  setItem: (k: string, v: string) => {
    try {
      if (getRemember()) { localStorage.setItem(k, v); sessionStorage.removeItem(k) }
      else { sessionStorage.setItem(k, v); localStorage.removeItem(k) }
    } catch { /* ignore */ }
  },
  removeItem: (k: string) => { try { localStorage.removeItem(k); sessionStorage.removeItem(k) } catch { /* ignore */ } },
}
