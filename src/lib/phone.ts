/* Every phone number is stored as +91XXXXXXXXXX (E.164) and shown as "+91 98110 12345".
   Indian numbers typed as 98110 12345, 098110 12345 or 91 98110 12345 all become +919811012345.
   A number typed with another country code (+1 …, +971 …) is kept as typed, digits only. */
export const COUNTRY_CODE = '91'

export function normPhone(v?: string | null): string {
  if (v == null) return ''
  const raw = String(v).trim()
  if (!raw) return ''
  const d = raw.replace(/\D/g, '')
  if (!d) return ''
  if (raw.startsWith('+')) return `+${d}`                                   // already international (+91… or another country): keep
  if (d.length === 10) return `+${COUNTRY_CODE}${d}`
  if (d.length === 11 && d.startsWith('0')) return `+${COUNTRY_CODE}${d.slice(1)}`
  if (d.length === 12 && d.startsWith(COUNTRY_CODE)) return `+${d}`
  if (d.length === 13 && d.startsWith(`0${COUNTRY_CODE}`)) return `+${d.slice(1)}`
  return raw.startsWith('+') ? `+${d}` : d.length > 10 ? `+${d}` : `+${COUNTRY_CODE}${d}`
}

export function fmtPhone(v?: string | null): string {
  const p = normPhone(v)
  if (!p) return ''
  const m = p.match(/^\+91(\d{5})(\d{5})$/)
  return m ? `+91 ${m[1]} ${m[2]}` : p
}

/** The 10-digit part for the input box next to the fixed "+91". */
export const localPart = (v?: string | null) => { const p = normPhone(v); return p.startsWith(`+${COUNTRY_CODE}`) ? p.slice(3) : p }

/** What to keep in the box next to the fixed "+91" while someone types or pastes:
    drops a leading +91 / 91 / 0 (autofill and paste often include it) and keeps at most 10 digits.
    A number starting with + and another country code is left as typed. */
export function cleanLocalInput(raw: string): string {
  const t = raw.trimStart()
  let d = t.replace(/\D/g, '')
  if (t.startsWith('+')) {
    if (!d.startsWith(COUNTRY_CODE)) return t            // other country (+1, +971…): keep
    d = d.slice(COUNTRY_CODE.length)                       // "+91 98110…" → "98110…"
  } else if (d.length > 10 && d.startsWith(COUNTRY_CODE)) d = d.slice(COUNTRY_CODE.length)
  if (d.length > 10 && d.startsWith('0')) d = d.slice(1)
  else if (d.startsWith('0') && d.length <= 11) d = d.replace(/^0+/, '')
  return d.slice(0, 10)
}

/** Keys in table rows / function args that hold a phone number. */
export const isPhoneKey = (k: string) => k === 'phone' || k.endsWith('_phone')

export function normPhonesIn<T>(obj: T): T {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return obj
  const o = { ...(obj as Record<string, unknown>) }
  for (const [k, v] of Object.entries(o)) {
    if (isPhoneKey(k) && typeof v === 'string') o[k] = normPhone(v)
    else if (k === 'emergency_contact' && v && typeof v === 'object') o[k] = normPhonesIn(v)
  }
  return o as T
}

/** "98110 12345" / "+91 98110…" typed into a search box → digits that match the stored form. */
export function phoneSearchTerm(term: string) {
  const t = term.trim()
  if (!/^[+\d\s()-]{6,}$/.test(t)) return term
  const d = t.replace(/\D/g, '')
  return d.length > 10 && d.startsWith(COUNTRY_CODE) ? d.slice(COUNTRY_CODE.length) : d.replace(/^0/, '')
}
