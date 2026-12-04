import type { PlanKey } from '@/data/types'

export interface PlanDef {
  key: PlanKey
  name: string
  tagline: string
  monthly: number
  yearly: number          // per month, billed yearly
  limits: { clinics: number | null; staff: number | null; patients: number | null; messages: number | null; ai: number }
  highlights: string[]
  featured?: boolean
}

export const PLANS: PlanDef[] = [
  { key: 'starter', name: 'Starter', tagline: 'For a single-chair or solo practice', monthly: 1499, yearly: 1199,
    limits: { clinics: 1, staff: 3, patients: 2000, messages: 300, ai: 5 },
    highlights: ['Calendar, queue & online booking', 'Dental chart, plans & Rx', 'Invoices, payments & expenses', 'WhatsApp reminders (300/mo)', 'AI assistant: 5 questions/day', 'Email support'] },
  { key: 'growth', name: 'Growth', tagline: 'For busy multi-doctor clinics', monthly: 3499, yearly: 2799, featured: true,
    limits: { clinics: 3, staff: 15, patients: null, messages: 2000, ai: 10 },
    highlights: ['Everything in Starter', 'Up to 3 branches', 'Patient portal & consent forms', 'Inventory & lab tracking', 'Commissions, audit log, online payments', 'AI assistant: 10 questions/day', 'Priority WhatsApp support'] },
  { key: 'enterprise', name: 'Enterprise', tagline: 'For chains and dental groups', monthly: 7999, yearly: 6399,
    limits: { clinics: null, staff: null, patients: null, messages: null, ai: 30 },
    highlights: ['Everything in Growth', 'Unlimited branches & staff', 'AI assistant: 30 questions/day', 'Custom roles & SSO', 'Data export & API access', 'Dedicated success manager', 'Custom domain booking page'] },
]

export const planByKey = Object.fromEntries(PLANS.map((p) => [p.key, p])) as Record<PlanKey, PlanDef>

/** AI requests per day during a free trial (any plan). Mirrors app.ai_limit() in migration 0007. */
export const TRIAL_AI_LIMIT = 3
