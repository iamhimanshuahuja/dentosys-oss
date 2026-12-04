/* Super admin: create a ready-to-use trial clinic for a lead. The owner is invited by email/phone
   (membership with user_id = null) and is linked automatically when they sign up. */
import { db } from '@/data'
import type { AccentKey, Lead, Organization, PlanKey } from '@/data/types'
import { FEATURES, defaultFeatureConfig, planAllows } from '@/config/features'
import { DEFAULT_ROLES } from '@/config/permissions'
import { DEFAULT_MEDICINES, DEFAULT_TREATMENTS } from '@/config/dental'
import { DEFAULT_SETTINGS } from '@/data/adapters/demo/seed'

const HOURS = { open: true, from: '10:00', to: '20:00' }
export const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30)

export async function createTrialOrg(input: { clinic_name: string; owner_name: string; email: string; phone?: string; city?: string; plan: PlanKey; days: number; accent?: AccentKey; lead?: Lead }) {
  let slug = slugify(input.clinic_name) || `clinic-${Date.now()}`
  if ((await db.table('organizations').list({ filters: [{ column: 'slug', op: 'eq', value: slug }] })).rows.length) slug = `${slug}-${Math.random().toString(36).slice(2, 6)}`
  const trial_ends_at = new Date(Date.now() + input.days * 864e5).toISOString().slice(0, 10)
  const org = await db.table('organizations').insert({
    name: input.clinic_name, slug, plan: input.plan, status: 'trial', trial_ends_at,
    settings: { ...DEFAULT_SETTINGS, brand: { accent: input.accent ?? 'mint', theme: 'light' }, patient_prefix: `${slug.slice(0, 3).toUpperCase()}-` },
  } as Partial<Organization>)
  const clinic = await db.table('clinics').insert({ org_id: org.id, name: input.clinic_name, code: slug.slice(0, 3).toUpperCase(), city: input.city, phone: input.phone, color: 'lime', is_active: true,
    working_hours: { mon: HOURS, tue: HOURS, wed: HOURS, thu: HOURS, fri: HOURS, sat: { open: true, from: '10:00', to: '18:00' }, sun: { open: false, from: '10:00', to: '14:00' } } })
  const roles = await db.table('roles').insertMany(DEFAULT_ROLES.map((r) => ({ org_id: org.id, key: r.key, name: r.name, description: r.description, permissions: r.permissions, color: r.color, is_system: true })))
  const owner = roles.find((r) => r.key === 'owner')!
  await db.table('memberships').insert({ org_id: org.id, user_id: null as unknown as string, role_id: owner.id, clinic_ids: null, is_active: true, is_clinician: true, title: 'Owner', full_name: input.owner_name, email: input.email.trim().toLowerCase(), phone: input.phone })
  await db.table('org_features').insertMany(FEATURES.map((f) => ({ org_id: org.id, feature_key: f.key, enabled: (f.core || f.defaultOn) && planAllows(input.plan, f.minPlan), config: defaultFeatureConfig(f) })))
  await db.table('treatments').insertMany(DEFAULT_TREATMENTS.map((t) => ({ ...t, org_id: org.id, tax_rate: 0, is_active: true })))
  await db.table('medicines').insertMany(DEFAULT_MEDICINES.map((m) => ({ ...(m as object), org_id: org.id, is_active: true })) as never)
  await db.table('chairs').insertMany([1, 2].map((i) => ({ org_id: org.id, clinic_id: clinic.id, name: `Chair ${i}`, color: ['#D2F26B', '#8DB0E3'][i - 1], is_active: true })))
  await db.table('appointment_types').insertMany([
    { org_id: org.id, name: 'Consultation', duration: 20, color: '#D2F26B', price: 500, is_active: true, online_bookable: true },
    { org_id: org.id, name: 'Cleaning', duration: 30, color: '#7FE3C3', price: 1500, is_active: true, online_bookable: true },
    { org_id: org.id, name: 'Treatment', duration: 45, color: '#8DB0E3', is_active: true, online_bookable: false },
  ])
  if (input.lead) await db.table('leads').update(input.lead.id, { status: 'trial', org_id: org.id })
  return org
}

/** Link the owner opens to create their login and land in their clinic. */
export const inviteLink = (o: { name: string }, owner: { email: string; name?: string; phone?: string }) =>
  `${window.location.origin}/app/onboarding?invite=1&email=${encodeURIComponent(owner.email)}&name=${encodeURIComponent(owner.name ?? '')}&phone=${encodeURIComponent(owner.phone ?? '')}&clinic=${encodeURIComponent(o.name)}`
