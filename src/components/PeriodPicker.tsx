/* Day / week / month / custom date range with prev/next steps. Defaults to the current month. */
import { useMemo, useState } from 'react'
import { addDays, addMonths, addYears, endOfMonth, endOfQuarter, endOfWeek, endOfYear, format, isSameDay, isSameMonth, isSameQuarter, isSameWeek, isSameYear, parseISO, startOfMonth, startOfQuarter, startOfWeek, startOfYear } from 'date-fns'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/core'
import { Tabs } from '@/components/ui/overlay'

export type PeriodMode = 'day' | 'week' | 'month' | 'quarter' | 'year' | 'fy' | 'custom'
const ISO = 'yyyy-MM-dd'
/** Indian financial year: 1 April to 31 March. Returns the year it starts in. */
const fyStartYear = (d: Date) => (d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1)
const fyLabel = (y: number) => `FY ${y}–${String((y + 1) % 100).padStart(2, '0')}`

export function usePeriod(weekStartsOn: 0 | 1 = 1) {
  const [mode, setMode] = useState<PeriodMode>('month')
  const [anchor, setAnchor] = useState(() => new Date())
  const [custom, setCustom] = useState(() => ({ from: format(startOfMonth(new Date()), ISO), to: format(new Date(), ISO) }))

  const range = useMemo(() => {
    const now = new Date()
    if (mode === 'day') return { from: format(anchor, ISO), to: format(anchor, ISO), label: format(anchor, 'EEE, d MMM yyyy'), short: isSameDay(anchor, now) ? 'today' : format(anchor, 'd MMM'), current: isSameDay(anchor, now) }
    if (mode === 'week') {
      const a = startOfWeek(anchor, { weekStartsOn }), b = endOfWeek(anchor, { weekStartsOn })
      const label = `${format(a, 'd MMM')} – ${format(b, 'd MMM yyyy')}`
      return { from: format(a, ISO), to: format(b, ISO), label, short: isSameWeek(anchor, now, { weekStartsOn }) ? 'this week' : label, current: isSameWeek(anchor, now, { weekStartsOn }) }
    }
    if (mode === 'month') {
      const label = format(anchor, 'MMMM yyyy')
      return { from: format(startOfMonth(anchor), ISO), to: format(endOfMonth(anchor), ISO), label, short: isSameMonth(anchor, now) ? 'this month' : label, current: isSameMonth(anchor, now) }
    }
    if (mode === 'quarter') {
      const a = startOfQuarter(anchor), b = endOfQuarter(anchor), cur = isSameQuarter(anchor, now)
      const label = `${format(a, 'MMM')} – ${format(b, 'MMM yyyy')}`
      return { from: format(a, ISO), to: format(b, ISO), label, short: cur ? 'this quarter' : label, current: cur }
    }
    if (mode === 'year') {
      const label = format(anchor, 'yyyy'), cur = isSameYear(anchor, now)
      return { from: format(startOfYear(anchor), ISO), to: format(endOfYear(anchor), ISO), label, short: cur ? 'this year' : label, current: cur }
    }
    if (mode === 'fy') {
      const y = fyStartYear(anchor), cur = y === fyStartYear(now), label = fyLabel(y)
      return { from: `${y}-04-01`, to: `${y + 1}-03-31`, label, short: cur ? 'this financial year' : label, current: cur }
    }
    const [from, to] = custom.from <= custom.to ? [custom.from, custom.to] : [custom.to, custom.from]
    const label = `${format(parseISO(from), 'd MMM yyyy')} – ${format(parseISO(to), 'd MMM yyyy')}`
    return { from, to, label, short: label, current: false }
  }, [mode, anchor, custom, weekStartsOn])

  const step = (dir: 1 | -1) => setAnchor((a) => (mode === 'day' ? addDays(a, dir) : mode === 'week' ? addDays(a, 7 * dir) : mode === 'month' ? addMonths(a, dir) : mode === 'quarter' ? addMonths(a, 3 * dir) : addYears(a, dir)))
  const reset = () => setAnchor(new Date())
  return { mode, setMode, custom, setCustom, range, step, reset }
}
export type Period = ReturnType<typeof usePeriod>

export function PeriodPicker({ p }: { p: Period }) {
  const { mode, range } = p
  const nowLabel = { day: 'Today', week: 'This week', month: 'This month', quarter: 'This quarter', year: 'This year', fy: 'This FY', custom: '' }[mode]
  return (
    <div className="flex max-w-full flex-wrap items-center gap-2">
      <Tabs id="bill-period" size="sm" value={mode} onChange={(m) => { p.setMode(m); p.reset() }} items={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }, { value: 'quarter', label: 'Quarter' }, { value: 'year', label: 'Year' }, { value: 'fy', label: 'FY' }, { value: 'custom', label: 'Custom' }]} />
      {mode !== 'custom' ? (
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" className="size-8" aria-label={`Previous ${mode}`} onClick={() => p.step(-1)}><ChevronLeft className="size-4" /></Button>
          <span className="min-w-[8.5rem] text-center text-sm font-medium" aria-live="polite">{range.label}</span>
          <Button variant="ghost" size="icon" className="size-8" aria-label={`Next ${mode}`} onClick={() => p.step(1)}><ChevronRight className="size-4" /></Button>
          {!range.current && <Button variant="ghost" size="sm" onClick={p.reset}>{nowLabel}</Button>}
        </div>
      ) : (
        <div className="flex items-center gap-2 text-sm">
          <input type="date" aria-label="From date" className="field !w-auto !rounded-full !py-1.5" value={p.custom.from} max={p.custom.to} onChange={(e) => e.target.value && p.setCustom({ ...p.custom, from: e.target.value })} />
          <span className="text-muted">to</span>
          <input type="date" aria-label="To date" className="field !w-auto !rounded-full !py-1.5" value={p.custom.to} min={p.custom.from} onChange={(e) => e.target.value && p.setCustom({ ...p.custom, to: e.target.value })} />
        </div>
      )}
    </div>
  )
}
