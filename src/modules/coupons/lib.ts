import { fmtDate, isoDate, money } from '@/lib/utils'
import type { Coupon, Treatment } from '@/data/types'

export function offerText(c: Pick<Coupon, 'kind' | 'value'>, treatments: Treatment[] = [], treatmentId?: string | null) {
  if (c.kind === 'percent') return `${Number(c.value)}% off`
  if (c.kind === 'amount') return `${money(c.value)} off`
  return `Free ${treatments.find((t) => t.id === treatmentId)?.name ?? 'service'}`
}
export const couponStatus = (c: Coupon) => {
  const today = isoDate()
  if (!c.is_active) return { label: 'Paused', tone: 'neutral' as const }
  if (c.valid_to && c.valid_to < today) return { label: 'Expired', tone: 'rose' as const }
  if (c.valid_from && c.valid_from > today) return { label: 'Starts ' + fmtDate(c.valid_from, 'd MMM'), tone: 'sky' as const }
  if (c.max_uses != null && c.uses >= c.max_uses) return { label: 'Used up', tone: 'clay' as const }
  return { label: 'Live', tone: 'mint' as const }
}

