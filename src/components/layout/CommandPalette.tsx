import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowRight, CalendarPlus, Search, UserPlus, ReceiptIndianRupee } from 'lucide-react'
import { db } from '@/data'
import type { Patient } from '@/data/types'
import { useTenant } from '@/app/tenant'
import { SETTINGS_NAV, STAFF_NAV } from '@/config/navigation'
import { cn, fullName } from '@/lib/utils'
import { Avatar, Kbd } from '@/components/ui/core'
import type { QuickKind } from './QuickCreate'
import { fmtPhone } from '@/lib/phone'

export function CommandPalette({ open, onClose, onQuick }: { open: boolean; onClose: () => void; onQuick: (k: QuickKind) => void }) {
  const nav = useNavigate()
  const { org, has, can } = useTenant()
  const [q, setQ] = useState('')
  const [patients, setPatients] = useState<Patient[]>([])
  const [hi, setHi] = useState(0)

  useEffect(() => { if (open) { setQ(''); setHi(0) } }, [open])
  useEffect(() => {
    if (!open || !org) return
    const t = setTimeout(async () => {
      const { rows } = await db.table('patients').list({ filters: [{ column: 'org_id', op: 'eq', value: org.id }], search: q ? { term: q, columns: ['first_name', 'last_name', 'phone', 'code'] } : undefined, order: [{ column: 'last_visit_at', ascending: false }], limit: q ? 6 : 4 })
      setPatients(rows)
    }, 100)
    return () => clearTimeout(t)
  }, [q, open, org])

  const items = useMemo(() => {
    const term = q.toLowerCase()
    const actions = [
      { id: 'a-appt', label: 'New appointment', icon: <CalendarPlus className="size-4" />, run: () => onQuick('appointment'), show: can('appointments.manage') },
      { id: 'a-pat', label: 'Register patient', icon: <UserPlus className="size-4" />, run: () => onQuick('patient'), show: can('patients.edit') },
      { id: 'a-inv', label: 'Create invoice', icon: <ReceiptIndianRupee className="size-4" />, run: () => { onClose(); nav('/app/billing/new') }, show: can('billing.manage') },
    ].filter((a) => a.show && (!term || a.label.toLowerCase().includes(term)))
    const pages = [...STAFF_NAV, ...SETTINGS_NAV].filter((p) => (!p.feature || has(p.feature)) && (!p.permission || can(p.permission)) && (!term || p.label.toLowerCase().includes(term)))
      .slice(0, term ? 8 : 5).map((p) => ({ id: p.to, label: p.label, icon: <span className="[&>svg]:size-4">{p.icon}</span>, run: () => { onClose(); nav(p.to) } }))
    const pats = patients.map((p) => ({ id: p.id, label: fullName(p), sub: `${p.code} · ${fmtPhone(p.phone)}`, icon: <Avatar name={fullName(p)} size={22} />, run: () => { onClose(); nav(`/app/patients/${p.id}`) } }))
    return [
      ...(pats.length ? [{ group: term ? 'Patients' : 'Recent patients', items: pats }] : []),
      ...(actions.length ? [{ group: 'Actions', items: actions }] : []),
      ...(pages.length ? [{ group: 'Go to', items: pages }] : []),
    ]
  }, [q, patients, has, can, nav, onClose, onQuick])
  const flat = items.flatMap((g) => g.items)

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[60] flex items-start justify-center p-4 pt-[12vh]">
          <motion.div className="absolute inset-0 bg-black/50 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div initial={{ opacity: 0, scale: 0.96, y: -10 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.97 }} transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="relative w-full max-w-xl overflow-hidden rounded-3xl border hairline bg-surface shadow-2xl">
            <div className="flex items-center gap-3 border-b hairline px-5">
              <Search className="size-4 text-muted" />
              <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setHi(0) }} placeholder="Search patients, pages, actions…" className="h-14 flex-1 bg-transparent outline-none"
                onKeyDown={(e) => {
                  if (e.key === 'Escape') onClose()
                  if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, flat.length - 1)) }
                  if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)) }
                  if (e.key === 'Enter') flat[hi]?.run()
                }} />
              <Kbd>esc</Kbd>
            </div>
            <div className="max-h-[55vh] overflow-y-auto p-2">
              {flat.length === 0 && <div className="py-10 text-center text-sm text-muted">No results for “{q}”</div>}
              {items.map((g) => (
                <div key={g.group} className="mb-1">
                  <div className="label px-3 pb-1 pt-2">{g.group}</div>
                  {g.items.map((it) => {
                    const idx = flat.indexOf(it)
                    return (
                      <button key={it.id} onMouseEnter={() => setHi(idx)} onClick={it.run} className={cn('flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm', hi === idx && 'bg-[rgb(var(--line)/0.07)]')}>
                        <span className="text-muted">{it.icon}</span>
                        <span className="flex-1 truncate">{it.label}{'sub' in it && <span className="ml-2 text-xs text-muted">{(it as { sub: string }).sub}</span>}</span>
                        {hi === idx && <ArrowRight className="size-4 text-muted" />}
                      </button>
                    )
                  })}
                </div>
              ))}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
