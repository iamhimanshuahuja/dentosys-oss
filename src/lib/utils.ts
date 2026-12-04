import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { format, formatDistanceToNowStrict, parseISO, isValid } from 'date-fns'

export const cn = (...c: ClassValue[]) => twMerge(clsx(c))

export const uid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
      })

let _currency = 'INR'
let _locale = 'en-IN'
export function setLocale(currency: string, locale: string) { _currency = currency; _locale = locale }

export function money(n: number | null | undefined, opts: { compact?: boolean; decimals?: boolean } = {}) {
  const v = Number(n ?? 0)
  if (opts.compact && Math.abs(v) >= 1000) {
    const sym = new Intl.NumberFormat(_locale, { style: 'currency', currency: _currency, maximumFractionDigits: 0 })
      .formatToParts(0).find((p) => p.type === 'currency')?.value ?? ''
    if (_currency === 'INR') {
      if (Math.abs(v) >= 1e7) return `${sym}${(v / 1e7).toFixed(2).replace(/\.?0+$/, '')}Cr`
      if (Math.abs(v) >= 1e5) return `${sym}${(v / 1e5).toFixed(2).replace(/\.?0+$/, '')}L`
      return `${sym}${(v / 1e3).toFixed(1).replace(/\.0$/, '')}K`
    }
    return new Intl.NumberFormat(_locale, { style: 'currency', currency: _currency, notation: 'compact', maximumFractionDigits: 1 }).format(v)
  }
  return new Intl.NumberFormat(_locale, {
    style: 'currency', currency: _currency, maximumFractionDigits: opts.decimals ? 2 : 0, minimumFractionDigits: opts.decimals ? 2 : 0,
  }).format(v)
}

export const num = (n: number) => new Intl.NumberFormat(_locale).format(n)

const toDate = (d: string | Date | null | undefined) => {
  if (!d) return null
  const x = typeof d === 'string' ? parseISO(d) : d
  return isValid(x) ? x : null
}
export const fmtDate = (d?: string | Date | null, f = 'd MMM yyyy') => { const x = toDate(d); return x ? format(x, f) : '—' }
export const fmtTime = (d?: string | Date | null) => { const x = toDate(d); return x ? format(x, 'h:mm a') : '—' }
export const fmtDateTime = (d?: string | Date | null) => { const x = toDate(d); return x ? format(x, 'd MMM, h:mm a') : '—' }
export const ago = (d?: string | Date | null) => { const x = toDate(d); return x ? `${formatDistanceToNowStrict(x)} ago` : '—' }
export const isoDate = (d: Date = new Date()) => format(d, 'yyyy-MM-dd')

export function age(dob?: string | null) {
  const d = toDate(dob); if (!d) return null
  const n = new Date(); let a = n.getFullYear() - d.getFullYear()
  if (n.getMonth() < d.getMonth() || (n.getMonth() === d.getMonth() && n.getDate() < d.getDate())) a--
  return a
}

export const initials = (name?: string | null) => (name ?? '').replace(/^(dr|mr|mrs|ms|prof)\.?\s+/i, '').split(/\s+/).filter(Boolean).slice(0, 2).map((s) => s[0]?.toUpperCase()).join('') || '?'
/** "himanshu ahuja" / "HIMANSHU AHUJA" → "Himanshu Ahuja". Mixed case ("McDonald", "de Souza") was typed on purpose and is left alone.
 *  Mirrors app.title_name() in SQL (migration 0019). */
export function titleCaseName(s?: string | null): string {
  const t = (s ?? '').trim().replace(/\s+/g, ' ')
  if (!t || (t !== t.toLowerCase() && t !== t.toUpperCase())) return t
  return t.toLowerCase().replace(/(^|[\s\-'’.])(\p{L})/gu, (_m, sep: string, ch: string) => sep + ch.toUpperCase())
}
export const fullName = (p?: { first_name?: string; last_name?: string } | null) => p ? [titleCaseName(p.first_name), titleCaseName(p.last_name)].filter(Boolean).join(' ') : ''

export function greeting(d = new Date()) {
  const h = d.getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

export function groupBy<T, K extends string | number>(arr: T[], key: (t: T) => K) {
  return arr.reduce((m, t) => { const k = key(t); (m[k] ||= []).push(t); return m }, {} as Record<K, T[]>)
}
export const sum = (arr: number[]) => arr.reduce((a, b) => a + (Number(b) || 0), 0)

export function downloadCsv(filename: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return
  const cols = Object.keys(rows[0])
  const esc = (v: unknown) => { const s = v == null ? '' : Array.isArray(v) ? v.join('; ') : typeof v === 'object' ? JSON.stringify(v) : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
  const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`
  a.click()
  URL.revokeObjectURL(a.href)
}

/** Render {{variable}} placeholders */
export const renderTemplate = (body: string, vars: Record<string, string | number | undefined>) =>
  body.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => String(vars[k] ?? `{{${k}}}`))
