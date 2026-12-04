import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Search, UserPlus, X } from 'lucide-react'
import { db } from '@/data'
import type { Patient } from '@/data/types'
import { useTenant } from '@/app/tenant'
import { cn, fullName } from '@/lib/utils'
import { Avatar } from './ui/core'
import { fmtPhone } from '@/lib/phone'

export function PatientPicker({ value, onChange, onCreate, autoFocus }: { value: Patient | null; onChange: (p: Patient | null) => void; onCreate?: (term: string) => void; autoFocus?: boolean }) {
  const { org } = useTenant()
  const [term, setTerm] = useState('')
  const [open, setOpen] = useState(false)
  const [results, setResults] = useState<Patient[]>([])
  const [hi, setHi] = useState(0)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!org) return
    const t = setTimeout(async () => {
      const { rows } = await db.table('patients').list({
        filters: [{ column: 'org_id', op: 'eq', value: org.id }],
        search: term ? { term, columns: ['first_name', 'last_name', 'phone', 'code', 'email'] } : undefined,
        order: [{ column: 'last_visit_at', ascending: false }], limit: 8,
      })
      setResults(rows); setHi(0)
    }, 120)
    return () => clearTimeout(t)
  }, [term, org])

  useEffect(() => {
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h)
  }, [])

  if (value) return (
    <div className="field flex items-center gap-3 !py-2">
      <Avatar name={fullName(value)} size={30} />
      <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{fullName(value)}</div><div className="text-[11px] text-muted">{value.code} · {fmtPhone(value.phone)}</div></div>
      <button type="button" onClick={() => onChange(null)} aria-label="Clear patient" className="-m-2 grid size-9 place-items-center text-muted hover:text-ink"><X className="size-4" /></button>
    </div>
  )

  return (
    <div ref={ref} className="relative">
      <Search className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
      <input autoFocus={autoFocus} value={term} onChange={(e) => { setTerm(e.target.value); setOpen(true) }} onFocus={() => setOpen(true)} placeholder="Search by name, phone or ID…" className="field pl-10"
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, results.length)) }
          if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)) }
          if (e.key === 'Enter') { e.preventDefault(); if (hi < results.length) { onChange(results[hi]); setOpen(false) } else onCreate?.(term) }
        }} />
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="absolute z-50 mt-2 w-full overflow-hidden rounded-2xl border hairline bg-surface p-1.5 shadow-xl">
            {results.map((p, i) => (
              <button type="button" key={p.id} onMouseEnter={() => setHi(i)} onClick={() => { onChange(p); setOpen(false) }}
                className={cn('flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left', hi === i && 'bg-[rgb(var(--line)/0.07)]')}>
                <Avatar name={fullName(p)} size={28} />
                <div className="min-w-0 flex-1"><div className="truncate text-sm">{fullName(p)}</div><div className="text-[11px] text-muted">{p.code} · {fmtPhone(p.phone)}</div></div>
                {p.allergies?.length > 0 && <span className="rounded-full bg-rose/15 px-2 text-[11px] text-rose">allergy</span>}
              </button>
            ))}
            {onCreate && (
              <button type="button" onMouseEnter={() => setHi(results.length)} onClick={() => onCreate(term)}
                className={cn('flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-sm text-accent-text', hi === results.length && 'bg-[rgb(var(--line)/0.07)]')}>
                <span className="grid size-7 place-items-center rounded-full bg-accent/15"><UserPlus className="size-3.5" /></span>New patient{term && <> “{term}”</>}
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
