import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from './core'

function useEscape(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', h); document.body.style.overflow = '' }
  }, [open, onClose])
}

export function Modal({ open, onClose, title, subtitle, children, footer, size = 'md' }: {
  open: boolean; onClose: () => void; title?: ReactNode; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl'
}) {
  useEscape(open, onClose)
  const w = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl' }[size]
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 grid place-items-end sm:place-items-center p-0 sm:p-6">
          <motion.div className="absolute inset-0 bg-black/50 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div role="dialog" aria-modal
            className={cn('relative w-full rounded-t-3xl sm:rounded-3xl bg-surface border hairline shadow-2xl max-h-[92dvh] flex flex-col', w)}
            initial={{ opacity: 0, y: 40, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 30, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}>
            {(title || subtitle) && (
              <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-3">
                <div><div className="text-lg font-medium">{title}</div>{subtitle && <div className="text-sm text-muted mt-0.5">{subtitle}</div>}</div>
                <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close"><X className="size-4" /></Button>
              </div>
            )}
            <div className="overflow-y-auto px-6 pb-5">{children}</div>
            {footer && <div className="flex justify-end gap-2 border-t hairline px-6 py-4">{footer}</div>}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

export function Drawer({ open, onClose, title, subtitle, children, footer, width = 520 }: {
  open: boolean; onClose: () => void; title?: ReactNode; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode; width?: number
}) {
  useEscape(open, onClose)
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50">
          <motion.div className="absolute inset-0 bg-black/45 backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.aside role="dialog" aria-modal="true" className="absolute right-0 top-0 bottom-0 flex w-full flex-col bg-surface border-l hairline shadow-2xl sm:rounded-l-3xl" style={{ maxWidth: width }}
            initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={{ type: 'spring', stiffness: 340, damping: 36 }}>
            <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-4 border-b hairline">
              <div className="min-w-0"><div className="text-lg font-medium truncate">{title}</div>{subtitle && <div className="text-sm text-muted mt-0.5">{subtitle}</div>}</div>
              <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close"><X className="size-4" /></Button>
            </div>
            <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
            {footer && <div className="flex justify-end gap-2 border-t hairline px-6 py-4">{footer}</div>}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

/* ── Confirm dialog (promise based) ─────────────────────────────────────── */
interface ConfirmOpts { title: string; body?: string; confirm?: string; danger?: boolean }
const ConfirmCtx = createContext<(o: ConfirmOpts) => Promise<boolean>>(async () => false)
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<(ConfirmOpts & { resolve: (b: boolean) => void }) | null>(null)
  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setState({ ...o, resolve })), [])
  const close = (v: boolean) => { state?.resolve(v); setState(null) }
  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      <Modal open={!!state} onClose={() => close(false)} title={state?.title} size="sm"
        footer={<><Button variant="ghost" onClick={() => close(false)}>Cancel</Button><Button variant={state?.danger ? 'danger' : 'primary'} onClick={() => close(true)}>{state?.confirm ?? 'Confirm'}</Button></>}>
        {state?.body && <p className="text-sm text-muted">{state.body}</p>}
      </Modal>
    </ConfirmCtx.Provider>
  )
}
export const useConfirm = () => useContext(ConfirmCtx)

/* ── Dropdown menu ──────────────────────────────────────────────────────── */
export function Menu({ trigger, items, align = 'right', className }: {
  trigger: ReactNode; align?: 'left' | 'right'; className?: string
  items: ({ label: ReactNode; icon?: ReactNode; onClick: () => void; danger?: boolean; hidden?: boolean } | 'divider')[]
}) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left?: number; right?: number }>({})
  const ref = useRef<HTMLDivElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const visible = items.filter((i) => i === 'divider' || !i.hidden)
  // Rendered in a portal with fixed coordinates so cards with overflow-hidden never clip it;
  // flips upward when there isn't room below.
  const place = useCallback(() => {
    const r = ref.current?.getBoundingClientRect(); if (!r) return
    const est = Math.min(visible.length * 40 + 16, 420)
    const below = window.innerHeight - r.bottom
    const vert = below < est + 12 && r.top > below ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }
    const horiz = align === 'right' ? { right: Math.max(8, window.innerWidth - r.right) } : { left: Math.max(8, r.left) }
    setPos({ ...vert, ...horiz })
  }, [align, visible.length])
  useEffect(() => {
    if (!open) return
    place()
    const h = (e: MouseEvent) => { const t = e.target as Node; if (!ref.current?.contains(t) && !pop.current?.contains(t)) setOpen(false) }
    const close = () => setOpen(false)
    document.addEventListener('mousedown', h)
    window.addEventListener('resize', close); window.addEventListener('scroll', close, true)
    return () => { document.removeEventListener('mousedown', h); window.removeEventListener('resize', close); window.removeEventListener('scroll', close, true) }
  }, [open, place])
  useEscape(open, () => setOpen(false))
  return (
    <div ref={ref} className={cn('relative', className)}>
      <div onClick={(e) => { e.stopPropagation(); setOpen((o) => !o) }}>{trigger}</div>
      {createPortal(
        <AnimatePresence>
          {open && (
            <motion.div ref={pop} role="menu" initial={{ opacity: 0, y: -6, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -4, scale: 0.98 }} transition={{ duration: 0.14 }}
              style={{ position: 'fixed', ...pos }}
              className="z-[80] max-h-[70vh] min-w-[200px] overflow-y-auto rounded-2xl border hairline bg-surface p-1.5 shadow-xl">
              {visible.map((it, i) => it === 'divider' ? <div key={i} className="my-1 h-px bg-line" /> : (
                <button key={i} role="menuitem" onClick={(e) => { e.stopPropagation(); setOpen(false); it.onClick() }}
                  className={cn('flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm hover:bg-[rgb(var(--line)/0.06)]', it.danger && 'text-rose')}>
                  {it.icon && <span className="text-muted [&>svg]:size-4">{it.icon}</span>}{it.label}
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>, document.body)}
    </div>
  )
}

/* ── Animated pill tabs ─────────────────────────────────────────────────── */
export function Tabs<T extends string>({ value, onChange, items, className, id = 'tabs', size = 'md' }: {
  value: T; onChange: (v: T) => void; items: { value: T; label: ReactNode; count?: number }[]; className?: string; id?: string; size?: 'sm' | 'md'
}) {
  return (
    <div className={cn('glass inline-flex rounded-full p-1 scroll-x max-w-full', className)}>
      {items.map((it) => (
        <button key={it.value} onClick={() => onChange(it.value)}
          className={cn('relative whitespace-nowrap rounded-full font-medium transition-colors', size === 'sm' ? 'px-3 py-1 text-xs' : 'px-4 py-1.5 text-sm', value === it.value ? 'text-accent-ink' : 'text-muted hover:text-ink')}>
          {value === it.value && <motion.span layoutId={`tab-${id}`} className="absolute inset-0 rounded-full bg-accent" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
          <span className="relative flex items-center gap-1.5">{it.label}{it.count != null && <span className={cn('rounded-full px-1.5 text-[10px]', value === it.value ? 'bg-black/10' : 'bg-[rgb(var(--line)/0.08)]')}>{it.count}</span>}</span>
        </button>
      ))}
    </div>
  )
}
