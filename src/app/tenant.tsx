/* Tenant context: current organisation, branch, membership, role → permissions, and feature flags. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { db, onDataChange } from '@/data'
import { tagSession } from '@/lib/analytics'
import type { Clinic, ID, Membership, Organization, OrgFeature, Patient, Role } from '@/data/types'
import { FEATURES, featureByKey, defaultFeatureConfig, planAllows } from '@/config/features'
import { ALL_PERMISSIONS, treatsPatients } from '@/config/permissions'
import { setLocale } from '@/lib/utils'
import { clearPortalOrg, getPortalOrg, setPortalOrg } from '@/lib/portalOrg'
import { useSession } from './session'
import { getImpersonation, onImpersonationChange, type Impersonation } from './impersonation'

export type Persona = 'staff' | 'patient' | 'superadmin' | 'none'

interface TenantCtx {
  ready: boolean
  persona: Persona
  org: Organization | null
  clinics: Clinic[]
  clinicId: ID | 'all'
  clinic: Clinic | null
  setClinicId: (id: ID | 'all') => void
  membership: Membership | null
  role: Role | null
  members: Membership[]
  /** patient portal: the patient record being viewed (one login can own several: family, or same email) */
  patient: Patient | null
  /** patient portal: the records this login owns at the chosen clinic (family members, or the same person twice) */
  patients: Patient[]
  /** clinics across every organisation this login is linked to (for labelling profiles; only the patient's own view) */
  linkedClinics: Clinic[]
  /** organisations this login is linked to (patient portal; staff of one clinic never see this) */
  linkedOrgs: Organization[]
  /** patient portal: pick a clinic (null = show the picker again) */
  chooseClinic: (id: ID | null) => Promise<void>
  /** switch the patient record being viewed (remembered per browser) */
  selectPatient: (id: ID) => Promise<void>
  features: Record<string, OrgFeature>
  can: (perm: string) => boolean
  has: (feature: string) => boolean
  cfg: <T = unknown>(feature: string, key: string) => T
  refresh: () => Promise<void>
  updateOrg: (patch: Partial<Organization>) => Promise<void>
  /** set when a super admin is viewing as another user */
  impersonating: Impersonation | null
}

const Ctx = createContext<TenantCtx>(null as unknown as TenantCtx)
const CLINIC_KEY = 'dentosys.clinic'
const PATIENT_KEY = 'dentosys.portal.patient'
const savedPatientId = (): ID | null => { try { return localStorage.getItem(PATIENT_KEY) } catch { return null } }
const rememberPatientId = (id: ID) => { try { localStorage.setItem(PATIENT_KEY, id) } catch { /* private mode: selection just isn't remembered */ } }

export function TenantProvider({ children }: { children: ReactNode }) {
  const { session } = useSession()
  const [state, setState] = useState<Omit<TenantCtx, 'can' | 'has' | 'cfg' | 'setClinicId' | 'refresh' | 'clinic' | 'clinicId' | 'updateOrg' | 'impersonating' | 'selectPatient' | 'chooseClinic'> & { loadedFor?: string | null }>({
    ready: false, persona: 'none', org: null, clinics: [], membership: null, role: null, members: [], patient: null, patients: [], linkedClinics: [], linkedOrgs: [], features: {},
  })
  const [clinicId, setClinicIdState] = useState<ID | 'all'>(() => (localStorage.getItem(CLINIC_KEY) as ID) || 'all')

  const [imp, setImp] = useState<Impersonation | null>(() => getImpersonation())
  useEffect(() => onImpersonationChange(() => setImp(getImpersonation())), [])
  const impersonating = session?.user.is_superadmin && imp ? imp : null

  // preferPatientId: the profile the portal user just picked (otherwise the remembered one, else the first)
  const load = useCallback(async (preferPatientId?: ID) => {
    if (!session) { setState((s) => ({ ...s, ready: true, persona: 'none', org: null, patients: [], linkedOrgs: [], loadedFor: null })); return }
    // a super admin "viewing as" loads the target user's tenant context instead of their own
    const user = impersonating ? { ...session.user, id: impersonating.user_id, is_superadmin: false } : session.user
    const loadKey = impersonating ? `${session.user.id}>${impersonating.user_id}` : session.user.id
    if (user.is_superadmin) {
      setState({ ready: true, persona: 'superadmin', org: null, clinics: [], membership: null, role: null, members: [], patient: null, patients: [], linkedClinics: [], linkedOrgs: [], features: {}, loadedFor: loadKey })
      return
    }
    const { rows: mems } = await db.table('memberships').list({ filters: [{ column: 'user_id', op: 'eq', value: user.id }, { column: 'is_active', op: 'eq', value: true }] })
    let membership = mems[0] ?? null
    let orgId = membership?.org_id
    let patient: Patient | null = null
    let patients: Patient[] = []
    let linkedClinics: Clinic[] = []
    let linkedOrgs: Organization[] = []
    if (!membership) {
      // Portal logins see every patient record RLS allows (app.my_patient_ids: linked, same phone, or same email),
      // across every clinic they're linked to. Impersonation has no auth session of its own, so it sticks to the
      // records linked to that user. Staff never see these links: their policies are org-scoped.
      const { rows } = await db.table('patients').list({
        filters: impersonating ? [{ column: 'user_id', op: 'eq', value: user.id }] : undefined,
        order: [{ column: 'created_at', ascending: true }],
      })
      const orgIds = [...new Set(rows.map((p) => p.org_id))]
      if (!impersonating && rows.length > 0) {
        const [cl, og] = await Promise.all([db.table('clinics').list(), db.table('organizations').list()])
        linkedClinics = cl.rows; linkedOrgs = og.rows.filter((o) => orgIds.includes(o.id))
      }
      // One login can be linked to several clinics (same number at each). A clinic link or the picker sets the choice;
      // with exactly one clinic there is nothing to ask.
      const wantedOrg = getPortalOrg()
      const chosenOrg = wantedOrg && orgIds.includes(wantedOrg) ? wantedOrg : orgIds.length === 1 ? orgIds[0] : null
      if (orgIds.length > 1 && !chosenOrg) {
        setState((s) => ({ ...s, ready: true, persona: 'patient', org: null, patient: null, patients: [], membership: null, role: null, linkedClinics, linkedOrgs, loadedFor: loadKey })); return
      }
      patients = rows.filter((p) => p.org_id === chosenOrg)
      const wanted = preferPatientId ?? savedPatientId()
      patient = patients.find((p) => p.id === wanted) ?? patients[0] ?? null
      orgId = patient?.org_id
      if (patient) rememberPatientId(patient.id)
    }
    if (!orgId) { setState((s) => ({ ...s, ready: true, persona: 'none', patients, linkedClinics, linkedOrgs, loadedFor: loadKey })); return }
    const [org, clinics, roles, feats, members] = await Promise.all([
      db.table('organizations').get(orgId),
      db.table('clinics').list({ filters: [{ column: 'org_id', op: 'eq', value: orgId }], order: [{ column: 'name' }] }),
      db.table('roles').list({ filters: [{ column: 'org_id', op: 'eq', value: orgId }] }),
      db.table('org_features').list({ filters: [{ column: 'org_id', op: 'eq', value: orgId }] }),
      // staff read the team; a patient only gets names and titles (pay, phone and signatures stay private, migration 0025)
      membership
        ? db.table('memberships').list({ filters: [{ column: 'org_id', op: 'eq', value: orgId }] })
        : db.fn.call<Membership[]>('portal_members', { org_id: orgId }).then((rows) => ({ rows: rows ?? [], count: rows?.length ?? 0 })).catch(() => ({ rows: [] as Membership[], count: 0 })),
    ])
    if (org) setLocale(org.settings?.currency ?? 'INR', org.settings?.locale ?? 'en-IN')
    const role = membership ? roles.rows.find((r) => r.id === membership!.role_id) ?? null : null
    // "sees patients" only counts for owner and clinical roles (DB trigger 0032 keeps the data right; this covers rows
    // saved before it), so front desk marked by mistake never shows up as a doctor anywhere in the app
    const asDoctor = <M extends Membership>(m: M): M => ({ ...m, is_clinician: treatsPatients(m, roles.rows.find((r) => r.id === m.role_id)) })
    members.rows = members.rows.map(asDoctor)
    if (membership) membership = asDoctor(membership)
    setState({
      ready: true, persona: membership ? 'staff' : 'patient', org, clinics: clinics.rows, membership, role, members: members.rows, patient, patients, linkedClinics, linkedOrgs,
      features: Object.fromEntries(feats.rows.map((f) => [f.feature_key, f])), loadedFor: loadKey,
    })
  }, [session, impersonating])

  // Show the loading screen only when a different person (or view-as target) is loading, never for a reload of the same one.
  const loadKey = session ? (impersonating ? `${session.user.id}>${impersonating.user_id}` : session.user.id) : null
  useEffect(() => { setState((s) => (s.ready && s.loadedFor === loadKey ? s : { ...s, ready: false })); void load() }, [load]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!state.ready || !session) return
    tagSession({ userId: session.user.id, persona: state.persona, org: state.org?.name, role: state.role?.name, plan: state.org?.plan })
  }, [state.ready, state.persona, state.org, state.role, session])
  useEffect(() => {
    const watched = ['org_features', 'roles', 'clinics', 'memberships', 'organizations'] as const
    const offs = watched.map((t) => db.table(t).subscribe?.(() => void load()))
    const offBus = onDataChange((t) => { if ((watched as readonly string[]).includes(t)) void load() })
    return () => { offs.forEach((o) => o?.()); offBus() }
  }, [load])

  const perms = useMemo(() => new Set(state.role?.key === 'owner' ? ALL_PERMISSIONS : state.role?.permissions ?? []), [state.role])

  const has = useCallback((key: string): boolean => {
    const def = featureByKey[key]; if (!def) return false
    if (state.org && !planAllows(state.org.plan, def.minPlan)) return false
    if (def.core) return true
    const row = state.features[key]
    const on = row ? row.enabled : def.defaultOn
    return on && (def.requires ?? []).every((r) => has(r))
  }, [state.features, state.org])

  // restrict clinic choice to the member's allowed clinics. With "Multiple branches" switched off the clinic runs
  // as one branch: only the main (first) branch is used, so the switcher, filters and new records all point at it.
  const multi = has('multi_clinic')
  const allowedClinics = useMemo(() => {
    const ids = state.membership?.clinic_ids
    const mine = ids ? state.clinics.filter((c) => ids.includes(c.id)) : state.clinics
    if (multi || state.persona === 'patient' || mine.length <= 1) return mine
    const main = [...state.clinics].sort((a, b) => String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')))[0]
    return mine.some((c) => c.id === main?.id) ? [main] : mine.slice(0, 1)
  }, [state.clinics, state.membership, state.persona, multi])

  const effectiveClinicId: ID | 'all' = useMemo(() => {
    if (state.persona === 'patient') return state.patient?.clinic_id ?? 'all'
    if (clinicId !== 'all' && allowedClinics.some((c) => c.id === clinicId)) return clinicId
    if (allowedClinics.length === 1) return allowedClinics[0].id
    if (state.membership?.clinic_ids) return allowedClinics[0]?.id ?? 'all'
    return 'all'
  }, [clinicId, allowedClinics, state.persona, state.patient, state.membership])

  const cfg = useCallback(<T,>(feature: string, key: string): T => {
    const row = state.features[feature]
    const def = featureByKey[feature]
    const dflt = def ? defaultFeatureConfig(def) : {}
    return ((row?.config ?? {})[key] ?? dflt[key]) as T
  }, [state.features])

  const { loadedFor, ...rest } = state
  const value: TenantCtx = {
    ...rest,
    ready: state.ready && (session ? loadedFor === (impersonating ? `${session.user.id}>${impersonating.user_id}` : session.user.id) : true),
    impersonating,
    clinics: allowedClinics,
    clinicId: effectiveClinicId,
    clinic: effectiveClinicId === 'all' ? null : allowedClinics.find((c) => c.id === effectiveClinicId) ?? null,
    setClinicId: (id) => { localStorage.setItem(CLINIC_KEY, id); setClinicIdState(id) },
    can: (p) => p.split('|').some((x) => perms.has(x)),   // 'a|b' = either permission
    has, cfg,
    refresh: () => load(),
    selectPatient: (id) => load(id),
    chooseClinic: (id) => { if (id) setPortalOrg(id); else clearPortalOrg(); return load() },
    updateOrg: async (patch) => { if (state.org) { await db.table('organizations').update(state.org.id, patch); await load() } },
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export const useTenant = () => useContext(Ctx)
export { FEATURES }
