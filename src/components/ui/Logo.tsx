import { cn } from '@/lib/utils'

export const TOOTH_PATH = 'M7.2 3.2c-2.4 0-4.1 2-3.9 4.7.2 2.5 1.2 4.2 1.7 6.6.4 2.1.6 6.7 2.5 6.7 1.5 0 1.6-2.7 2.1-4.7.3-1.3 1-2.1 2.4-2.1s2.1.8 2.4 2.1c.5 2 .6 4.7 2.1 4.7 1.9 0 2.1-4.6 2.5-6.7.5-2.4 1.5-4.1 1.7-6.6.2-2.7-1.5-4.7-3.9-4.7-2 0-3.1 1.2-4.8 1.2S9.2 3.2 7.2 3.2Z'

/** DentoSys mark: tooth in an accent squircle with a "spark" cut-out (clean + smart). */
export function LogoMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className={cn('shrink-0', className)} aria-hidden>
      <rect width="32" height="32" rx="9" fill="rgb(var(--accent))" />
      <g transform="translate(4 4)">
        <path d={TOOTH_PATH} fill="rgb(var(--accent-ink))" />
        <path d="M15.6 6.1l.55 1.35 1.35.55-1.35.55-.55 1.35-.55-1.35-1.35-.55 1.35-.55z" fill="rgb(var(--accent))" />
      </g>
    </svg>
  )
}

export function Logo({ collapsed, className, tag = true }: { collapsed?: boolean; className?: string; tag?: boolean }) {
  return (
    <div className={cn('flex items-center gap-2.5 select-none', className)}>
      <LogoMark />
      {!collapsed && (
        <div className="flex items-baseline gap-1.5 leading-none">
          <span className="text-[19px] font-semibold tracking-tight">Dento<span className="font-light">sys</span></span>
          {tag && <span className="text-[9px] font-semibold tracking-[0.18em] text-muted">CLINIC OS</span>}
        </div>
      )}
    </div>
  )
}
