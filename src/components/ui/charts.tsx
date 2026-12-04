/* Lightweight animated SVG charts in the style of the reference (no chart library). */
import { useEffect, useRef, useState } from 'react'
import { animate, motion, useInView } from 'framer-motion'
import { cn } from '@/lib/utils'

export function AnimatedNumber({ value, format = (n) => Math.round(n).toLocaleString('en-IN'), className }: { value: number; format?: (n: number) => string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const prev = useRef(0)
  const inView = useInView(ref, { once: true })
  useEffect(() => {
    if (!inView) return
    const c = animate(prev.current, value, { duration: 1.1, ease: [0.22, 1, 0.36, 1], onUpdate: (v) => { if (ref.current) ref.current.textContent = format(v) } })
    prev.current = value
    return () => c.stop()
  }, [value, inView, format])
  return <span ref={ref} className={cn('num', className)}>{format(0)}</span>
}

export interface BarDatum { label: string; value: number; highlight?: boolean; secondary?: number }

/** Rounded columns with "track" backgrounds and an optional dashed target line — like the reference. */
/** Show about ten axis labels however many points there are (first and last always shown), so daily charts stay readable. */
export function isLabelStep(i: number, n: number) {
  if (n <= 10) return true
  const step = Math.ceil((n - 1) / 9)
  return i === 0 || i === n - 1 || i % step === 0
}

export function BarChart({ data, target, height = 190, format = (n) => String(n), className, color = 'rgb(var(--sky))' }: {
  data: BarDatum[]; target?: number; height?: number; format?: (n: number) => string; className?: string; color?: string
}) {
  const max = Math.max(1, target ?? 0, ...data.map((d) => d.value)) * 1.12
  const [hover, setHover] = useState<number | null>(null)
  return (
    <div className={cn('relative', className)}>
      <div className="relative flex items-end gap-[6px]" style={{ height }}>
        {target != null && (
          <div className="pointer-events-none absolute inset-x-0 z-10 border-t border-dashed border-[rgb(var(--line)/0.35)]" style={{ bottom: `${(target / max) * 100}%` }} />
        )}
        {data.map((d, i) => (
          <div key={d.label + i} className="relative flex h-full flex-1 flex-col justify-end" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            <div className="absolute inset-0 rounded-[10px] bg-[rgb(var(--line)/0.05)]" />
            <motion.div
              className="relative rounded-[10px]"
              style={{ background: d.highlight ? 'rgb(var(--accent))' : color, opacity: hover == null || hover === i ? 1 : 0.55 }}
              initial={{ height: 0 }} animate={{ height: `${(d.value / max) * 100}%` }}
              transition={{ type: 'spring', stiffness: 90, damping: 18, delay: 0.1 + i * 0.035 }}
            />
            {hover === i && (
              <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}
                className="glass absolute -top-2 left-1/2 z-20 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-lg px-2 py-1 text-[11px]">
                <div className="text-muted">{d.label}</div><div className="font-medium num">{format(d.value)}</div>
              </motion.div>
            )}
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-[6px]">
        {data.map((d, i) => <div key={i} className={cn('flex-1 text-center text-[10px] text-muted', d.highlight && 'text-ink font-medium', !isLabelStep(i, data.length) && 'invisible')}>{d.label}</div>)}
      </div>
    </div>
  )
}

/** Horizontal bars ("Pipeline by stage" style). */
export function HBar({ label, sub, value, max, color, right }: { label: string; sub?: string; value: number; max: number; color: string; right: string }) {
  return (
    <div className="grid grid-cols-[minmax(84px,1fr)_2fr_auto] items-center gap-3 py-2">
      <div className="min-w-0"><div className="truncate text-[13px]">{label}</div>{sub && <div className="text-[11px] text-muted">{sub}</div>}</div>
      <div className="h-2 rounded-full bg-[rgb(var(--line)/0.08)] overflow-hidden">
        <motion.div className="h-full rounded-full" style={{ background: color }} initial={{ width: 0 }} animate={{ width: `${max ? (value / max) * 100 : 0}%` }} transition={{ type: 'spring', stiffness: 70, damping: 18, delay: 0.2 }} />
      </div>
      <div className="text-[12px] num text-right">{right}</div>
    </div>
  )
}

export function Donut({ data, size = 140, thickness = 16, center }: { data: { label: string; value: number; color: string }[]; size?: number; thickness?: number; center?: React.ReactNode }) {
  const total = data.reduce((s, d) => s + d.value, 0) || 1
  const r = (size - thickness) / 2
  const c = 2 * Math.PI * r
  let acc = 0
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(var(--line) / 0.07)" strokeWidth={thickness} />
        {data.map((d, i) => {
          const len = (d.value / total) * c
          const el = (
            <motion.circle key={d.label} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={d.color} strokeWidth={thickness} strokeLinecap="round"
              strokeDasharray={`${Math.max(0, len - 4)} ${c}`} initial={{ strokeDashoffset: -acc + c * 0.25, opacity: 0 }} animate={{ strokeDashoffset: -acc, opacity: 1 }}
              transition={{ duration: 0.9, delay: 0.1 + i * 0.08, ease: [0.22, 1, 0.36, 1] }} />
          )
          acc += len
          return el
        })}
      </svg>
      {center && <div className="absolute inset-0 grid place-items-center text-center">{center}</div>}
    </div>
  )
}

export function Sparkline({ values, width = 120, height = 36, color = 'rgb(var(--accent))', fill = true }: { values: number[]; width?: number; height?: number; color?: string; fill?: boolean }) {
  if (values.length < 2) return null
  const max = Math.max(...values), min = Math.min(...values)
  const pts = values.map((v, i) => [(i / (values.length - 1)) * width, height - 3 - ((v - min) / (max - min || 1)) * (height - 6)])
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')
  const gid = `sg${Math.random().toString(36).slice(2, 7)}`
  return (
    <svg width={width} height={height} className="overflow-visible">
      <defs><linearGradient id={gid} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={color} stopOpacity="0.35" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
      {fill && <motion.path d={`${d} L${width},${height} L0,${height} Z`} fill={`url(#${gid})`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.5 }} />}
      <motion.path d={d} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.1, ease: 'easeOut' }} />
    </svg>
  )
}

/** Line/area chart for reports. */
export function AreaChart({ series, labels, height = 220, format = (n) => String(n) }: { series: { name: string; values: number[]; color: string }[]; labels: string[]; height?: number; format?: (n: number) => string }) {
  const w = 640
  const max = Math.max(1, ...series.flatMap((s) => s.values)) * 1.1
  const x = (i: number) => (i / Math.max(1, labels.length - 1)) * w
  const y = (v: number) => height - (v / max) * (height - 10)
  const [hover, setHover] = useState<number | null>(null)
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${w} ${height}`} className="w-full overflow-visible" preserveAspectRatio="none" style={{ height }}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => { const r = (e.currentTarget as SVGElement).getBoundingClientRect(); setHover(Math.round(((e.clientX - r.left) / r.width) * (labels.length - 1))) }}>
        {[0.25, 0.5, 0.75, 1].map((t) => <line key={t} x1="0" x2={w} y1={height - t * (height - 10)} y2={height - t * (height - 10)} stroke="rgb(var(--line) / 0.07)" />)}
        {series.map((s, si) => {
          const d = s.values.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join(' ')
          return (
            <g key={s.name}>
              <motion.path d={`${d} L${w},${height} L0,${height} Z`} fill={s.color} fillOpacity={0.1} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.4 + si * 0.1 }} />
              <motion.path d={d} fill="none" stroke={s.color} strokeWidth={2.2} vectorEffect="non-scaling-stroke" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.15 + si * 0.12, ease: [0.22, 1, 0.36, 1] }} />
            </g>
          )
        })}
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={0} y2={height} stroke="rgb(var(--line) / 0.25)" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />}
      </svg>
      {hover != null && labels[hover] && (
        <div className="glass pointer-events-none absolute top-0 rounded-lg px-2.5 py-1.5 text-[11px]" style={{ left: `calc(${(hover / Math.max(1, labels.length - 1)) * 100}% + 8px)` }}>
          <div className="text-muted">{labels[hover]}</div>
          {series.map((s) => <div key={s.name} className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: s.color }} />{s.name}: <span className="num font-medium">{format(s.values[hover])}</span></div>)}
        </div>
      )}
      <div className="mt-2 flex justify-between text-[10px] text-muted">{labels.map((l, i) => <span key={i} className={cn(!isLabelStep(i, labels.length) && 'hidden')}>{l}</span>)}</div>
    </div>
  )
}
