import { forwardRef, type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode } from 'react'
import { motion, type HTMLMotionProps } from 'framer-motion'
import { Loader2 } from 'lucide-react'
import { cn, initials } from '@/lib/utils'

/* ── Button ─────────────────────────────────────────────────────────────── */
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline'
type Size = 'sm' | 'md' | 'lg' | 'icon'
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> { variant?: Variant; size?: Size; loading?: boolean; icon?: ReactNode }

const variants: Record<Variant, string> = {
  primary: 'bg-accent text-accent-ink hover:brightness-105 shadow-[0_6px_20px_-8px_rgb(var(--accent)/0.7)]',
  secondary: 'glass hover:bg-[rgb(var(--line)/0.06)]',
  outline: 'border hairline hover:bg-[rgb(var(--line)/0.05)]',
  ghost: 'hover:bg-[rgb(var(--line)/0.06)]',
  danger: 'bg-rose/90 text-white hover:bg-rose',
}
const sizes: Record<Size, string> = {
  sm: 'h-10 md:h-8 px-3 text-xs gap-1.5', md: 'h-10 px-4 text-sm gap-2', lg: 'h-12 px-6 text-base gap-2', icon: 'h-10 w-10 md:h-9 md:w-9 justify-center',
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant = 'secondary', size = 'md', loading, icon, className, children, disabled, ...rest }, ref) {
  return (
    <button ref={ref} disabled={disabled || loading}
      className={cn('inline-flex items-center rounded-full font-medium whitespace-nowrap transition-[background-color,color,border-color,box-shadow,transform,opacity] duration-150 active:scale-[0.97] disabled:opacity-50 disabled:pointer-events-none', variants[variant], sizes[size], className)} {...rest}>
      {loading ? <Loader2 className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  )
})

/* ── Card ───────────────────────────────────────────────────────────────── */
export type Tint = 'plain' | 'blue' | 'olive' | 'clay' | 'accent'
const tints: Record<Tint, string> = {
  plain: '',
  blue: 'bg-gradient-to-br from-tint-blue/90 to-tint-blue/50',
  olive: 'bg-gradient-to-br from-tint-olive/90 to-tint-olive/50',
  clay: 'bg-gradient-to-br from-tint-clay/90 to-tint-clay/50',
  accent: 'bg-gradient-to-br from-accent/25 to-accent/5',
}
export function Card({ tint = 'plain', className, hover, ...rest }: HTMLMotionProps<'div'> & { tint?: Tint; hover?: boolean }) {
  return (
    <motion.div
      variants={fadeUp}
      whileHover={hover ? { y: -3, transition: { type: 'spring', stiffness: 400, damping: 25 } } : undefined}
      className={cn('card relative overflow-hidden', tints[tint], className)} {...rest} />
  )
}
export function CardHeader({ title, subtitle, action, className }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-start justify-between gap-3 px-5 pt-4', className)}>
      <div className="min-w-0"><div className="text-[15px] font-medium">{title}</div>{subtitle && <div className="text-xs text-muted mt-0.5">{subtitle}</div>}</div>
      {action}
    </div>
  )
}

/* ── Motion presets ─────────────────────────────────────────────────────── */
export const fadeUp = { hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0, transition: { type: 'spring', stiffness: 260, damping: 26 } } } as const
export const stagger = { hidden: {}, show: { transition: { staggerChildren: 0.05, delayChildren: 0.04 } } } as const
export function Stagger({ className, children, ...rest }: HTMLMotionProps<'div'>) {
  return <motion.div variants={stagger} initial="hidden" animate="show" className={className} {...rest}>{children}</motion.div>
}

/* ── Badge ──────────────────────────────────────────────────────────────── */
export type BadgeTone = 'neutral' | 'accent' | 'sky' | 'mint' | 'rose' | 'cream' | 'clay' | 'violet'
const tones: Record<BadgeTone, string> = {
  neutral: 'bg-[rgb(var(--line)/0.07)] text-ink-2',
  accent: 'bg-accent/18 text-accent-text',
  sky: 'bg-sky/18 text-sky',
  mint: 'bg-mint/18 text-mint',
  rose: 'bg-rose/18 text-rose',
  cream: 'bg-cream/20 text-cream',
  clay: 'bg-clay/20 text-clay',
  violet: 'bg-violet/18 text-violet',
}
export function Badge({ tone = 'neutral', dot, className, children }: { tone?: BadgeTone; dot?: boolean; className?: string; children: ReactNode }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium capitalize whitespace-nowrap', tones[tone], className)}>
      {dot && <span className="size-1.5 rounded-full bg-current" />}{children}
    </span>
  )
}

/* ── Avatar ─────────────────────────────────────────────────────────────── */
const AV_COLORS = ['#D2F26B', '#8DB0E3', '#B9A3F7', '#7FE3C3', '#E9D8A6', '#F59E86', '#F4848C']
export function Avatar({ name, src, size = 32, color, className }: { name?: string | null; src?: string | null; size?: number; color?: string; className?: string }) {
  const c = color ?? AV_COLORS[(name ?? '').split('').reduce((a, ch) => a + ch.charCodeAt(0), 0) % AV_COLORS.length]
  return src ? (
    <img src={src} alt={name ?? ''} width={size} height={size} className={cn('rounded-full object-cover ring-2 ring-[rgb(var(--line)/0.1)]', className)} style={{ width: size, height: size }} />
  ) : (
    <div className={cn('grid place-items-center rounded-full font-semibold text-[#15180f] shrink-0', className)} style={{ width: size, height: size, background: c, fontSize: size * 0.38 }}>{initials(name)}</div>
  )
}

/* ── Misc ───────────────────────────────────────────────────────────────── */
export function Skeleton({ className }: { className?: string }) { return <div className={cn('shimmer rounded-xl', className)} /> }

export function EmptyState({ icon, title, body, action, className }: { icon?: ReactNode; title: string; body?: string; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center text-center py-14 px-6', className)}>
      {icon && <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 18 }}
        className="mb-4 grid size-14 place-items-center rounded-2xl bg-accent/15 text-accent-text">{icon}</motion.div>}
      <div className="font-medium">{title}</div>
      {body && <div className="mt-1 max-w-sm text-sm text-muted">{body}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-md border hairline px-1.5 py-0.5 font-mono text-[10px] text-muted">{children}</kbd>
}

export function Progress({ value, color = 'rgb(var(--accent))', className, height = 6 }: { value: number; color?: string; className?: string; height?: number }) {
  return (
    <div className={cn('w-full overflow-hidden rounded-full bg-[rgb(var(--line)/0.08)]', className)} style={{ height }}>
      <motion.div className="h-full rounded-full" style={{ background: color }} initial={{ width: 0 }} animate={{ width: `${Math.max(0, Math.min(100, value))}%` }} transition={{ type: 'spring', stiffness: 80, damping: 20, delay: 0.15 }} />
    </div>
  )
}

export function Divider({ className }: { className?: string }) { return <div className={cn('h-px w-full bg-line', className)} /> }

export function PageHeader({ title, subtitle, actions, className }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      className={cn('mb-5 flex flex-wrap items-end justify-between gap-3', className)}>
      <div className="min-w-0">
        <h1 className="text-2xl md:text-[28px] font-medium tracking-tight"><span className="accent-underline">{title}</span></h1>
        {subtitle && <div className="mt-1.5 text-sm text-muted">{subtitle}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </motion.div>
  )
}

export function Section({ title, action, children, className }: { title: string; action?: ReactNode; children: ReactNode; className?: string } & HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={className}>
      <div className="mb-2.5 flex items-center justify-between"><div className="label">{title}</div>{action}</div>
      {children}
    </div>
  )
}

export function Stat({ label, value, hint, className }: { label: string; value: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <div className="text-xs text-muted">{label}</div>
      <div className="mt-0.5 text-lg font-medium num">{value}</div>
      {hint && <div className="text-[11px] text-muted">{hint}</div>}
    </div>
  )
}
