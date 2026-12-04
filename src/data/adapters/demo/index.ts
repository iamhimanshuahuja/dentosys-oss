/* Demo adapter — full DataProvider implemented in the browser. Same contract as Supabase. */
import { addDays as addDaysD, addMinutes, differenceInCalendarDays, subMonths as subMonthsD, format, parseISO, setHours, setMinutes, startOfDay } from 'date-fns'
import type { AuthPort, DataProvider, FunctionsPort, ListQuery, Repository, Session, StoragePort } from '../../provider'
import type { Appointment, ID, Organization, Profile, TableName, Tables } from '../../types'
import { uid } from '@/lib/utils'
import { ALL_PERMISSIONS, treatsPatients } from '@/config/permissions'
import { defaultFeatureConfig, featureByKey } from '@/config/features'
import { authStorage } from '@/lib/remember'
import { buildSeed, DEMO_ORG_ID, PERSONAS } from './seed'
import * as store from './store'
import { slugify } from '@/site/clinicPage'

const SESSION_KEY = 'dentosys.demo.session'
/** demo only: payment keys live in memory, like integrations on the server (never in the browser store) */
const demoPayKeys: Record<string, { provider: unknown; key_id: string; key_secret: unknown; webhook_secret: unknown }> = {}

function ensureSeeded() {
  const d = store.load()
  if (!d || d.__meta?.version !== 11) { store.replace(buildSeed()); return }
  // keep data "live": shift dates forward by days elapsed since seeding
  const seededOn = d.__meta?.seededOn
  const today = format(new Date(), 'yyyy-MM-dd')
  if (seededOn && seededOn !== today) {
    const days = Math.round((parseISO(today).getTime() - parseISO(seededOn).getTime()) / 86400000)
    store.shiftDates(d, days)
    d.__meta = { seededOn: today, version: 11 }
    store.replace(d)
  }
}

/** Leads captured by the static marketing site (demo mode) are merged into the leads table. */
function mergePendingLeads() {
  try {
    const pending = JSON.parse(localStorage.getItem('dentosys.pendingLeads') ?? '[]') as Record<string, unknown>[]
    if (!pending.length) return
    for (const l of pending) store.rows('leads').unshift({ id: uid(), status: 'new', ...l })
    store.emit('leads'); localStorage.removeItem('dentosys.pendingLeads')
  } catch { /* ignore */ }
}

export function createDemoProvider(): DataProvider {
  ensureSeeded()
  mergePendingLeads()
  const listeners = new Set<(s: Session | null) => void>()

  const currentSession = (): Session | null => {
    try {
      const uidStr = authStorage.getItem(SESSION_KEY); if (!uidStr) return null
      const user = store.rows('profiles').find((p) => p.id === uidStr) as unknown as Profile | undefined
      return user ? { user } : null
    } catch { return null }
  }
  const setSession = (userId: string | null) => {
    if (userId) authStorage.setItem(SESSION_KEY, userId); else authStorage.removeItem(SESSION_KEY)
    const s = currentSession(); listeners.forEach((cb) => cb(s)); return s
  }
  const findUser = (idOrEmail: string) => store.rows('profiles').find((p) => p.email === idOrEmail || p.phone === idOrEmail || (p.phone as string)?.endsWith(idOrEmail.replace(/\D/g, '').slice(-10)))

  const auth: AuthPort = {
    async getSession() { return currentSession() },
    onChange(cb) { listeners.add(cb); return () => listeners.delete(cb) },
    async signInWithPassword(email) {
      const u = findUser(email.trim().toLowerCase())
      if (!u) throw new Error('No account with that email in the demo. Use a persona below.')
      return setSession(u.id)!
    },
    async signInWithOtp(id) { if (!findUser(id)) throw new Error('Not found in demo data. Try +91 98990 11223 (patient Aarav).') },
    async verifyOtp(id, token) {
      if (token !== '123456') throw new Error('Demo OTP is 123456')
      const u = findUser(id); if (!u) throw new Error('Not found'); return setSession(u.id)!
    },
    async signUp({ email, full_name, phone }) {
      const id = `usr_${uid().slice(0, 8)}`
      store.rows('profiles').push({ id, email, full_name, phone, created_at: new Date().toISOString() }); store.emit('profiles')
      return setSession(id)
    },
    async resetPassword() { /* no-op in demo */ },
    async updatePassword() { /* no-op in demo */ },
    async signOut() { setSession(null) },
    personas: () => PERSONAS,
    async signInAsPersona(key) { return setSession(`usr_${key}`)! },
  }

  const storage: StoragePort = {
    async upload(_bucket, path, file) {
      const url = await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(file) })
      return { path, url }
    },
    async getUrl(_b, path) { return path },
    async remove() { /* no-op */ },
    publicUrl() { return '' },
  }

  // Demo has no RLS: a patient login only sees the patient records linked to it (mirrors app.my_patient_ids).
  function scopePatients(q?: ListQuery): ListQuery | undefined {
    const s = currentSession()
    if (!s || s.user.is_superadmin || store.rows('memberships').some((m) => m.user_id === s.user.id && m.is_active)) return q
    return { ...q, filters: [...(q?.filters ?? []), { column: 'user_id', op: 'eq', value: s.user.id }] }
  }

  /* Read rules for pay and money tables (mirrors the RLS in migration 0025). */
  type Row = Record<string, unknown>
  /** Settings → Online booking → Minimum notice (hours), at least 15 minutes (same as app.booking_notice) */
  function noticeMs(clinicId: string) {
    const org = store.rows('clinics').find((c) => c.id === clinicId)?.org_id
    const c = (store.rows('org_features').find((f) => f.org_id === org && f.feature_key === 'online_booking')?.config ?? {}) as Record<string, unknown>
    return Math.max(Math.round(Number(c.lead_hours ?? 2) * 60), 15) * 60000
  }

  /** Settings → Expenses → Needs approval above (₹): same rule as trigger app.guard_expense_approval (migration 0026) */
  // only DentoSys HQ switches these modules on or off for a clinic (same rule as app.guard_hq_features, 0028)
  function guardHqFeature(row: Record<string, unknown>, old?: Record<string, unknown>) {
    if (row.feature_key !== 'online_payments') return
    if (old ? old.enabled === row.enabled : !row.enabled) return
    if (!currentSession()?.user.is_superadmin) throw new Error('Online payments are switched on by DentoSys. Please contact DentoSys support.')
  }
  function guardExpense(row: Record<string, unknown>, old?: Record<string, unknown>) {
    if (row.member_id || !['approved', 'paid'].includes(String(row.status))) return
    if (old && old.status === row.status && Number(old.amount) >= Number(row.amount)) return
    const c = (store.rows('org_features').find((f) => f.org_id === row.org_id && f.feature_key === 'expenses')?.config ?? {}) as Record<string, unknown>
    const limit = Number(c.approval_above ?? 5000)
    const s = currentSession(); if (!s || s.user.is_superadmin) return
    const me = store.rows('memberships').find((m) => m.user_id === s.user.id && m.is_active && m.org_id === row.org_id)
    const role = store.rows('roles').find((r) => r.id === me?.role_id)
    const ok = role?.key === 'owner' || ((role?.permissions as string[]) ?? []).includes('expenses.approve')
    if (Number(row.amount) > limit && !ok) throw new Error(`Expenses above ₹${limit.toLocaleString('en-IN')} need approval. Save it as Pending and the owner can approve it.`)
  }

  /* Same rules as app.consultant_payout (migration 0029): terms come from member_pay unless accounts override them. */
  function consultantPayout(rec: Record<string, unknown>, old?: Record<string, unknown>) {
    const s = currentSession(); const me = store.rows('memberships').find((m) => m.user_id === s?.user.id && m.is_active)
    const role = store.rows('roles').find((r) => r.id === me?.role_id)
    const perms = new Set<string>(role?.key === 'owner' || s?.user.is_superadmin ? ALL_PERMISSIONS : ((role?.permissions as string[]) ?? []))
    const admin = perms.has('staff.manage') || perms.has('expenses.manage')
    if (old?.status === 'paid' && !admin) throw new Error('This case is already paid out')
    if (rec.status === 'paid' && old?.status !== 'paid' && !admin) throw new Error('Only accounts can mark a payout as paid')
    if (!admin || (!old && !Number(rec.payout_rate))) {
      const mp = store.rows('member_pay').find((p) => p.member_id === rec.consultant_id)
      rec.payout_mode = mp?.payout_mode ?? 'percent'
      rec.payout_rate = rec.payout_mode === 'per_case' ? Number(mp?.per_case_fee ?? 0) : Number(mp?.commission_pct ?? 0)
    }
    rec.payout = rec.payout_mode === 'per_case' ? Number(rec.payout_rate) : Math.round(Number(rec.fee_charged ?? 0) * Number(rec.payout_rate)) / 100
  }

  // Mirrors app.apply_consent (migration 0029): withdrawing reminders stops all messages, withdrawing offers stops promotions.
  function applyConsent(rec: Record<string, unknown>) {
    const p = store.rows('patients').find((x) => x.id === rec.patient_id); if (!p) return
    const ps = (rec.purposes as string[]) ?? []; const off = rec.action === 'withdrawn'
    if (ps.includes('reminders')) p.dnd_all = off
    if (ps.includes('offers')) p.dnd_promo = off
    store.emit('patients')
  }
  function readRule(name: TableName): ((r: Row) => boolean) | null {
    if (!['consultant_cases', 'data_requests', 'privacy_incidents', 'member_pay', 'invoices', 'invoice_items', 'payments', 'expenses', 'vendor_payments', 'memberships', 'treatment_plans', 'attendance'].includes(name)) return null
    const s = currentSession()
    if (!s || s.user.is_superadmin) return null
    const me = store.rows('memberships').find((m) => m.user_id === s.user.id && m.is_active)
    if (!me) {   // patient portal: own records only, never drafts, no staff rows
      if (['memberships', 'member_pay', 'expenses', 'vendor_payments', 'attendance', 'consultant_cases', 'privacy_incidents'].includes(name)) return () => false
      if (name === 'data_requests') { const mine = new Set(store.rows('patients').filter((p) => p.user_id === s.user.id).map((p) => p.id)); return (r) => mine.has(String(r.patient_id)) }
      if (name === 'invoices') return (r) => r.status !== 'draft'
      if (name === 'treatment_plans') return (r) => r.status !== 'draft'
      return null
    }
    if (name === 'memberships' || name === 'treatment_plans') return null
    const role = store.rows('roles').find((r) => r.id === me.role_id)
    const perms = new Set<string>(role?.key === 'owner' ? ALL_PERMISSIONS : ((role?.permissions as string[]) ?? []))
    const has = (...k: string[]) => k.some((x) => perms.has(x))
    const money = has('billing.manage', 'revenue.view', 'reports.financial')
    const myInv = () => new Set(store.rows('invoices').filter((i) => i.doctor_id === me.id).map((i) => String(i.id)))
    switch (name) {
      case 'consultant_cases': return money || has('expenses.manage', 'staff.manage') ? null : (r) => r.consultant_id === me.id
      case 'data_requests': return has('patients.edit', 'settings.manage') ? null : () => false
      case 'privacy_incidents': return has('settings.manage') ? null : () => false
      case 'attendance': return has('attendance.manage', 'staff.manage', 'expenses.manage') ? null : (r) => r.member_id === me.id
      case 'member_pay': return has('staff.manage', 'expenses.manage', 'revenue.view', 'reports.financial') ? null : (r) => r.member_id === me.id
      case 'expenses': case 'vendor_payments': return has('expenses.manage', 'expenses.approve', 'revenue.view', 'reports.financial') ? null : () => false
      case 'invoices': return money ? null : has('billing.view') ? (r) => r.doctor_id === me.id : () => false
      case 'invoice_items': case 'payments': {
        if (money) return null
        if (!has('billing.view')) return () => false
        const mine = myInv(); return (r) => mine.has(String(r.invoice_id))
      }
    }
    return null
  }

  function table<K extends TableName>(name: K): Repository<Tables[K]> {
    type T = Tables[K]
    return {
      async list(q) {
        const rule = readRule(name)
        if (!rule) { const r = store.query(name, name === 'patients' ? scopePatients(q) : q); return { rows: r.rows.filter(notDeleted(name)) as unknown as T[], count: r.count } }
        // apply the read rule before paging so limits and counts match what the user may see
        const all = store.query(name, { ...q, limit: undefined, offset: undefined }).rows.filter(notDeleted(name)).filter((r) => rule(r as Row))
        const from = q?.offset ?? 0
        return { rows: (q?.limit != null ? all.slice(from, from + q.limit) : all.slice(from)) as unknown as T[], count: all.length }
      },
      async get(id: ID) { const r = store.rows(name).find((x) => x.id === id && notDeleted(name)(x) && (readRule(name)?.(x as Row) ?? true)); return r ? (structuredClone(r) as unknown as T) : null },
      async insert(row) {
        const now = new Date().toISOString()
        const rec = { id: uid(), created_at: now, updated_at: now, ...row } as Record<string, unknown> & { id: string }
        if (name === 'expenses') guardExpense(rec)
        if (name === 'org_features') guardHqFeature(rec)
        if (name === 'consultant_cases') consultantPayout(rec)
        if (name === 'privacy_consents') rec.at ??= now
        store.rows(name).push(rec); store.emit(name); audit(name, rec.id, 'insert')
        if (name === 'privacy_consents') applyConsent(rec)
        return structuredClone(rec) as unknown as T
      },
      async insertMany(rows) { const out: T[] = []; for (const r of rows) out.push(await this.insert(r)); return out },
      async update(id, patch) {
        const list = store.rows(name); const i = list.findIndex((x) => x.id === id)
        if (i < 0) throw new Error(`${name}/${id} not found`)
        if (name === 'expenses') guardExpense({ ...list[i], ...patch }, list[i])
        if (name === 'org_features') guardHqFeature({ ...list[i], ...patch }, list[i])
        if (name === 'consultant_cases') { const next = { ...list[i], ...patch }; consultantPayout(next, list[i]); Object.assign(patch, { payout_mode: next.payout_mode, payout_rate: next.payout_rate, payout: next.payout }) }
        list[i] = { ...list[i], ...patch, id, updated_at: new Date().toISOString() } as typeof list[number]
        store.emit(name); audit(name, id, 'update')
        return structuredClone(list[i]) as unknown as T
      },
      async remove(id) {
        const list = store.rows(name); const i = list.findIndex((x) => x.id === id)
        if (i >= 0) { list.splice(i, 1); store.emit(name); audit(name, id, 'delete') }
      },
      subscribe(cb) { return store.on(name, cb) },
    }
  }

  function audit(t: TableName, record_id: string, action: 'insert' | 'update' | 'delete' | 'soft_delete') {
    if (t === 'audit_logs' || t === 'message_logs') return
    const s = currentSession()
    store.rows('audit_logs').unshift({ id: uid(), org_id: DEMO_ORG_ID, actor_id: s?.user.id, actor_name: s?.user.full_name ?? 'System', table_name: t, record_id, action, at: new Date().toISOString() })
    if (store.rows('audit_logs').length > 400) store.rows('audit_logs').length = 400
  }

  const fillVars = (t: string, v: Record<string, string>) => t.replace(/\{\{(\w+)\}\}/g, (m, k: string) => (k in v ? v[k] : m))
  function demoCoupon(orgId: string, code: string, patientId: string | null): { ok: boolean; reason?: string; coupon?: Record<string, unknown> } {
    const c = store.rows('coupons').find((x) => x.org_id === orgId && String(x.code).toUpperCase() === code.trim().toUpperCase())
    const today = format(new Date(), 'yyyy-MM-dd')
    if (!c || !c.is_active) return { ok: false, reason: 'This coupon code is not valid' }
    if (c.valid_from && today < String(c.valid_from)) return { ok: false, reason: `This coupon starts on ${format(parseISO(String(c.valid_from)), 'dd MMM')}` }
    if (c.valid_to && today > String(c.valid_to)) return { ok: false, reason: `This coupon expired on ${format(parseISO(String(c.valid_to)), 'dd MMM')}` }
    if (c.max_uses != null && Number(c.uses ?? 0) >= Number(c.max_uses)) return { ok: false, reason: 'This coupon has been fully used' }
    if (Array.isArray(c.patient_ids) && (!patientId || !c.patient_ids.includes(patientId))) return { ok: false, reason: 'This coupon is not for this patient' }
    if (c.per_patient && patientId && store.rows('coupon_redemptions').filter((r) => r.coupon_id === c.id && r.patient_id === patientId).length >= Number(c.per_patient)) return { ok: false, reason: 'Already used by this patient' }
    const { patient_ids: _p, ...rest } = c; void _p
    return { ok: true, coupon: structuredClone(rest) }
  }

  /* Owner soft delete (migration 0021): the row stays, marked deleted. An invoice also marks its payments. */
  function demoSoftDelete(kind: 'invoice' | 'payment', id: string, reason: string) {
    const s = currentSession()
    const m = store.rows('memberships').find((x) => x.user_id === s?.user.id && x.is_active)
    const role = store.rows('roles').find((r) => r.id === m?.role_id)
    if (!s?.user.is_superadmin && role?.key !== 'owner') throw new Error(`Only the clinic owner can delete ${kind === 'invoice' ? 'invoices' : 'payments'}`)
    const why = reason.trim()
    if (!why) throw new Error(`Give a reason for deleting this ${kind}`)
    const now = new Date().toISOString()
    const mark = (t: 'invoices' | 'payments', row: Record<string, unknown>, note: string) => {
      Object.assign(row, { deleted_at: now, deleted_by: s?.user.id, delete_reason: note })
      store.emit(t); audit(t, String(row.id), 'soft_delete')
    }
    if (kind === 'invoice') {
      const inv = store.rows('invoices').find((x) => x.id === id)
      if (!inv || inv.deleted_at) throw new Error('Invoice not found')
      for (const p of store.rows('payments').filter((x) => x.invoice_id === id && !x.deleted_at)) mark('payments', p, `Invoice ${inv.number} deleted: ${why}`)
      mark('invoices', inv, why)
    } else {
      const pay = store.rows('payments').find((x) => x.id === id)
      if (!pay || pay.deleted_at) throw new Error('Payment not found')
      mark('payments', pay, why)
      if (pay.invoice_id) demoRecalc(String(pay.invoice_id))
    }
  }
  /* Same rules as app.recalc_invoice: paid = live payments, balance and status follow. */
  function demoRecalc(invId: string) {
    const inv = store.rows('invoices').find((x) => x.id === invId); if (!inv) return
    const paid = live('payments').filter((p) => p.invoice_id === invId).reduce((t, p) => t + (p.kind === 'refund' ? -1 : 1) * Number(p.amount), 0)
    const balance = Math.max(0, Number(inv.total) - paid)
    const status = inv.status === 'void' ? 'void' : inv.status === 'draft' ? 'draft' : balance <= 0 ? 'paid' : paid > 0 ? 'partial' : 'issued'
    Object.assign(inv, { paid, balance: inv.status === 'void' ? 0 : balance, status }); store.emit('invoices')
  }

  const fn: FunctionsPort = {
    async call(name, args) {
      const a = args as Record<string, unknown>
      switch (name) {
        case 'soft_delete_invoice': demoSoftDelete('invoice', String(a.p_invoice_id), String(a.p_reason ?? '')); return null as never
        case 'soft_delete_payment': demoSoftDelete('payment', String(a.p_payment_id), String(a.p_reason ?? '')); return null as never
        case 'next_number': {
          const qcfg = (store.rows('org_features').find((f) => f.org_id === (a.org_id ?? store.rows('clinics').find((c) => c.id === a.clinic_id)?.org_id) && f.feature_key === 'queue')?.config ?? {}) as Record<string, unknown>
          if (a.kind === 'token' && qcfg.reset_daily === false) {   // running token number per branch
            return (store.rows('appointments').filter((r) => r.clinic_id === a.clinic_id).reduce((m, r) => Math.max(m, Number(r.token_no) || 0), 0) + 1) as never
          }
          const kind = a.kind as 'invoice' | 'patient' | 'token'
          if (kind === 'invoice') {
            const max = store.rows('invoices').reduce((m, r) => Math.max(m, Number(String(r.number).replace(/\D/g, '')) || 0), 0)
            return `${a.prefix ?? 'INV-'}${max + 1}` as never
          }
          if (kind === 'patient') {
            const max = store.rows('patients').reduce((m, r) => Math.max(m, Number(String(r.code).replace(/\D/g, '')) || 0), 1000)
            return `${a.prefix ?? 'P-'}${max + 1}` as never
          }
          const today = startOfDay(new Date()).toISOString()
          const max = store.rows('appointments').filter((r) => String(r.starts_at) >= today && r.clinic_id === a.clinic_id).reduce((m, r) => Math.max(m, Number(r.token_no) || 0), 0)
          return (max + 1) as never
        }
        case 'public_clinic': {
          const org = store.rows('organizations').find((o) => o.slug === a.slug)
          if (!org) return null as never
          return {
            org, clinics: store.rows('clinics').filter((c) => c.org_id === org.id && c.is_active),
            types: store.rows('appointment_types').filter((t) => t.org_id === org.id && t.is_active && t.online_bookable),
            doctors: store.rows('memberships').filter((m) => m.org_id === org.id && m.is_clinician).map((m) => ({ id: m.id, full_name: m.full_name, title: m.title, color: m.color, clinic_ids: m.clinic_ids })),
            feature: store.rows('org_features').find((f) => f.org_id === org.id && f.feature_key === 'online_booking'),
          } as never
        }
        case 'public_portal': {
          const org = store.rows('organizations').find((o) => o.portal_key === a.key)
          if (!org) return null as never
          return {
            org: { id: org.id, name: org.name, slug: org.slug, logo_url: org.logo_url, settings: { brand: (org as unknown as Organization).settings.brand } },
            clinics: store.rows('clinics').filter((c) => c.org_id === org.id && c.is_active).map((c) => ({ id: c.id, name: c.name, city: c.city, address: c.address, phone: c.phone })),
            portal_enabled: store.rows('org_features').find((f) => f.org_id === org.id && f.feature_key === 'patient_portal')?.enabled ?? true,
          } as never
        }
        case 'public_slots': {
          const orgOf = String(store.rows('clinics').find((c) => c.id === a.clinic_id)?.org_id ?? '')
          const bcfg = (store.rows('org_features').find((f) => f.org_id === orgOf && f.feature_key === 'online_booking')?.config ?? {}) as Record<string, unknown>
          if (differenceInCalendarDays(parseISO(String(a.date)), new Date()) > Math.min(Math.max(Number(bcfg.days_ahead ?? 30), 1), 90)) return [] as never
          const blocks = store.rows('time_blocks').filter((b) => !b.clinic_id || b.clinic_id === a.clinic_id)
          const blocked = (t: Date, end: Date, doc?: unknown) => blocks.some((b) => (!b.doctor_id || !doc || b.doctor_id === doc) && (doc || !b.doctor_id) && parseISO(String(b.starts_at)) < end && parseISO(String(b.ends_at)) > t)
          const date = parseISO(String(a.date)); const dur = Number(a.duration ?? 20)
          const busy = store.rows('appointments').filter((r) => r.clinic_id === a.clinic_id && (!a.doctor_id || r.doctor_id === a.doctor_id) && String(r.starts_at).slice(0, 10) === a.date && !['cancelled', 'no_show'].includes(String(r.status)))
          const slots: string[] = []
          for (let t = setMinutes(setHours(date, 10), 0); t.getHours() < 19; t = addMinutes(t, 30)) {
            const end = addMinutes(t, dur)
            if (t.getTime() < Date.now() + noticeMs(String(a.clinic_id))) continue
            const clash = busy.filter((b) => parseISO(String(b.starts_at)) < end && parseISO(String(b.ends_at)) > t).length
            if (blocked(t, end) || (a.doctor_id && blocked(t, end, a.doctor_id))) continue
            if (clash < (a.doctor_id ? 1 : 2)) slots.push(t.toISOString())
          }
          return slots as never
        }
        case 'save_diagnoses': {
          const list = (a.diagnoses as string[]).map((x) => String(x).trim().slice(0, 120)).filter(Boolean)
          const f = store.rows('org_features').find((x) => x.org_id === a.org_id && x.feature_key === 'prescriptions')
          if (f) await table('org_features').update(String(f.id), { config: { ...((f.config as object) ?? {}), diagnoses: list } })
          else await table('org_features').insert({ org_id: String(a.org_id), feature_key: 'prescriptions', enabled: true, config: { diagnoses: list } })
          return list as never
        }
        case 'payment_link': {
          // demo: no provider is called; a sample link is kept on the invoice like the real Edge Function does
          const inv = live('invoices').find((r) => (a.invoice_id && r.id === a.invoice_id) || (a.token && r.share_token === a.token))
          if (!inv) throw new Error('Invoice not found')
          if (!store.rows('org_features').find((f) => f.org_id === inv.org_id && f.feature_key === 'online_payments' && f.enabled)) throw new Error('Online payments are switched off for this clinic')
          if (!['issued', 'partial'].includes(String(inv.status)) || Number(inv.balance) <= 0) throw new Error('Nothing is due on this invoice')
          if (inv.pay_link && inv.pay_link_amount === inv.balance) return { url: inv.pay_link, reused: true } as never
          const url = `https://rzp.io/i/demo${String(inv.id).replace(/-/g, '').slice(0, 8)}`
          await table('invoices').update(String(inv.id), { pay_link: url, pay_link_id: 'plink_demo', pay_link_amount: inv.balance, pay_link_at: new Date().toISOString() } as never)
          return { url } as never
        }
        case 'save_payment_keys': {
          const k = (demoPayKeys[String(a.p_org)] ??= { provider: 'razorpay', key_id: '', key_secret: '', webhook_secret: '' })
          Object.assign(k, { provider: a.p_provider, key_id: String(a.p_key_id ?? '').trim() }, a.p_key_secret ? { key_secret: a.p_key_secret } : {}, a.p_webhook_secret ? { webhook_secret: a.p_webhook_secret } : {})
          return { provider: k.provider, key_id: k.key_id, has_secret: !!k.key_secret, has_webhook_secret: !!k.webhook_secret } as never
        }
        case 'clinic_site': {
          const o = store.rows('organizations').find((x) => x.slug === String(a.p_slug ?? '').toLowerCase())
          const feat = (k: string) => store.rows('org_features').find((x) => x.org_id === o?.id && x.feature_key === k)
          const f = feat('clinic_page'); const cfg = (f?.config ?? {}) as Record<string, unknown>
          if (!o || !f?.enabled || !cfg.published) return null as never
          const { published: _p, ...site } = cfg
          return {
            org: { name: o.name, slug: o.slug, logo_url: o.logo_url, accent: (o.settings as { brand?: { accent?: string } })?.brand?.accent },
            site, booking: !!feat('online_booking')?.enabled, privacy: !!feat('privacy')?.enabled, review_url: (feat('reviews')?.config as { review_url?: string } | undefined)?.review_url ?? null,
            clinics: store.rows('clinics').filter((c) => c.org_id === o.id && c.is_active).map((c) => ({ id: c.id, slug: slugify(String(c.name)), name: c.name, city: c.city, address: c.address, locality: c.locality, pincode: c.pincode, state: c.state, map_url: c.map_url, phone: c.phone, email: c.email, working_hours: c.working_hours })),
            doctors: store.rows('memberships').filter((m) => m.org_id === o.id && m.is_active !== false && treatsPatients(m as never, store.rows('roles').find((r) => r.id === m.role_id) as never) && m.full_name).map((m) => ({ name: m.full_name, title: m.title, specialization: m.specialization, qualifications: m.qualifications, visiting: m.is_visiting, clinic_ids: m.clinic_ids })),
          } as never
        }
        case 'clinic_sitemap': {
          return store.rows('org_features').filter((f) => f.feature_key === 'clinic_page' && f.enabled && (f.config as { published?: boolean })?.published).map((f) => {
            const o = store.rows('organizations').find((x) => x.id === f.org_id)
            return o ? { slug: o.slug, branches: store.rows('clinics').filter((c) => c.org_id === o.id && c.is_active).map((c) => slugify(String(c.name))) } : null
          }).filter(Boolean) as never
        }
        case 'privacy_notice': {
          const o = store.rows('organizations').find((x) => x.slug === a.p_slug); if (!o) return null as never
          const c = store.rows('clinics').find((x) => x.org_id === o.id)
          const f = store.rows('org_features').find((x) => x.org_id === o.id && x.feature_key === 'privacy')
          return { org: { name: o.name, slug: o.slug, logo_url: o.logo_url }, clinic: c ? { name: c.name, phone: c.phone, address: c.address, city: c.city } : null, privacy: f?.config ?? {} } as never
        }
        case 'portal_privacy_request': {
          const s = currentSession(); const mine = store.rows('patients').filter((x) => x.user_id === s?.user.id)
          const p = a.p_patient ? mine.find((x) => x.id === a.p_patient) : mine[0]
          if (!p) throw new Error('Sign in to the patient portal first')
          const kind = String(a.p_kind); const purposes = (a.p_purposes as string[] | null) ?? []
          if (kind === 'withdraw' && !purposes.length) throw new Error('Choose what to withdraw')
          const name = `${p.first_name} ${p.last_name ?? ''}`.trim(); const now = new Date().toISOString()
          if (kind === 'withdraw') { const rec = { id: uid(), org_id: p.org_id, patient_id: p.id, action: 'withdrawn', purposes, channel: 'portal', recorded_by: s?.user.id, recorded_by_name: name, at: now, created_at: now }; store.rows('privacy_consents').push(rec); applyConsent(rec); store.emit('privacy_consents') }
          const id = uid()
          store.rows('data_requests').push({ id, org_id: p.org_id, patient_id: p.id, patient_name: name, kind, details: a.p_details ?? (kind === 'withdraw' ? `Withdrew consent: ${purposes.join(', ')}` : null), source: 'portal',
            status: kind === 'withdraw' ? 'done' : 'open', resolved_at: kind === 'withdraw' ? now : null, due_on: format(addMinutes(new Date(), 30 * 24 * 60), 'yyyy-MM-dd'), created_at: now })
          store.rows('notifications').unshift({ id: uid(), org_id: p.org_id, clinic_id: p.clinic_id, kind: 'privacy', title: `Privacy request · ${p.first_name}`, body: kind[0].toUpperCase() + kind.slice(1) + (a.p_details ? `: ${String(a.p_details).slice(0, 120)}` : ''), link: '/app/settings/privacy', created_at: now })
          store.emit('data_requests'); store.emit('notifications')
          return { id } as never
        }
        case 'privacy_erase_patient': {
          const p = store.rows('patients').find((x) => x.id === a.p_patient); if (!p) throw new Error('not allowed')
          const s = currentSession(); const me = store.rows('memberships').find((m) => m.user_id === s?.user.id && m.org_id === p.org_id)
          const role = store.rows('roles').find((r) => r.id === me?.role_id)
          if (!s?.user.is_superadmin && !(role?.key === 'owner' || ((role?.permissions as string[]) ?? []).includes('patients.delete'))) throw new Error('not allowed')
          Object.assign(p, { first_name: 'Erased', last_name: `patient ${p.code}`, phone: '+910000000000', email: null, address: null, city: null, dob: null, emergency_contact: null, notes: null, user_id: null, tags: [], source: null, family_id: null, dnd_all: true, dnd_promo: true })
          for (const m of store.rows('message_logs')) if (m.patient_id === p.id) Object.assign(m, { to: '', body: '[erased]' })
          { const l = store.rows('ai_summaries'); for (let i = l.length - 1; i >= 0; i--) if (l[i].patient_id === p.id) l.splice(i, 1) }
          const r = a.p_request ? store.rows('data_requests').find((x) => x.id === a.p_request) : null
          if (r) Object.assign(r, { status: 'done', resolved_at: new Date().toISOString(), response: r.response ?? 'Personal details erased; clinical and billing records kept as required by law.' })
          store.emit('patients'); store.emit('message_logs'); store.emit('data_requests')
          return { id: p.id } as never
        }
        case 'choose_plan_option': {
          const pl = store.rows('treatment_plans').find((x) => x.id === a.p_plan)
          if (!pl) throw new Error('Plan not found')
          if (!a.p_signature) throw new Error('The patient must sign to choose an option')
          Object.assign(pl, { status: 'accepted', accepted_on: format(new Date(), 'yyyy-MM-dd'), chosen_at: new Date().toISOString(), chosen_signature: a.p_signature, chosen_by: String(a.p_signed_by ?? '').trim() || null })
          if (pl.option_group) for (const o of store.rows('treatment_plans').filter((x) => x.option_group === pl.option_group && x.id !== pl.id && ['draft', 'proposed', 'accepted'].includes(String(x.status)))) Object.assign(o, { status: 'declined', chosen_at: null, chosen_signature: null, chosen_by: null })
          store.emit('treatment_plans'); audit('treatment_plans', String(pl.id), 'update')
          return { id: pl.id } as never
        }
        case 'payment_keys_status': {
          const k = demoPayKeys[String(a.p_org)]
          return { provider: k?.provider ?? 'razorpay', key_id: k?.key_id ?? '', has_secret: !!k?.key_secret, has_webhook_secret: !!k?.webhook_secret } as never
        }
        case 'portal_members': {
          const org = String(a.org_id)
          return store.rows('memberships').filter((m) => m.org_id === org).map((m) => ({ id: m.id, org_id: m.org_id, full_name: m.full_name, title: m.title,
            specialization: m.specialization, color: m.color, is_clinician: m.is_clinician, is_active: m.is_active, clinic_ids: m.clinic_ids })) as never
        }
        case 'public_book': {
          const p = a as { org_id: string; clinic_id: string; type_id: string; doctor_id?: string; starts_at: string; duration: number; name: string; phone: string; email?: string; notes?: string }
          // same checks as public_book in migration 0025 (time, doctor at this branch, free slot)
          if (String(p.phone ?? '').replace(/\D/g, '').length < 10) throw new Error('Please enter a valid 10-digit mobile number.')
          if (parseISO(p.starts_at).getTime() < Date.now() + noticeMs(p.clinic_id)) throw new Error('That time is too soon to book online. Please pick a later slot or call the clinic.')
          const type = store.rows('appointment_types').find((t) => t.id === p.type_id)
          const dur = Number(type?.duration ?? p.duration ?? 30)
          const endIso = addMinutes(parseISO(p.starts_at), dur).toISOString()
          const blockedFor = (docId: unknown) => store.rows('time_blocks').some((b) => (!b.clinic_id || b.clinic_id === p.clinic_id) && (!b.doctor_id || b.doctor_id === docId) && String(b.starts_at) < endIso && String(b.ends_at) > p.starts_at)
          if (store.rows('time_blocks').some((b) => !b.doctor_id && (!b.clinic_id || b.clinic_id === p.clinic_id) && String(b.starts_at) < endIso && String(b.ends_at) > p.starts_at)) throw new Error('The clinic is closed at that time. Please pick another slot.')
          const busy = (docId: unknown) => blockedFor(docId) || store.rows('appointments').some((x) => x.doctor_id === docId && !['cancelled', 'no_show'].includes(String(x.status)) && String(x.starts_at) < endIso && String(x.ends_at) > p.starts_at)
          const atBranch = (m: Record<string, unknown>) => m.org_id === p.org_id && m.is_clinician && m.is_active && (!m.clinic_ids || (m.clinic_ids as string[]).includes(p.clinic_id))
          if (p.doctor_id) {
            const d = store.rows('memberships').find((m) => m.id === p.doctor_id)
            if (!d || !atBranch(d)) throw new Error('invalid doctor')
            if (busy(d.id)) throw new Error('That slot was just taken. Please pick another time.')
          } else {
            const free = store.rows('memberships').find((m) => atBranch(m) && !busy(m.id))
            if (!free) throw new Error('That slot was just taken. Please pick another time.')
            p.doctor_id = String(free.id)
          }
          p.duration = dur
          let pat = store.rows('patients').find((x) => x.org_id === p.org_id && String(x.phone).replace(/\D/g, '').endsWith(p.phone.replace(/\D/g, '').slice(-10)))
          if (!pat) {
            const [first_name, ...rest] = p.name.trim().split(/\s+/)
            const code = (await fn.call<string>('next_number', { kind: 'patient', prefix: 'DDC-' }))
            pat = (await table('patients').insert({ org_id: p.org_id, clinic_id: p.clinic_id, code, first_name, last_name: rest.join(' '), phone: p.phone, email: p.email, allergies: [], medical_conditions: [], tags: [], source: 'Website' })) as never
          }
          const doctor = p.doctor_id || String(store.rows('memberships').find((m) => m.org_id === p.org_id && m.is_clinician)?.id)
          const appt = await table('appointments').insert({ org_id: p.org_id, clinic_id: p.clinic_id, patient_id: pat!.id, doctor_id: doctor, type_id: p.type_id, starts_at: p.starts_at, ends_at: addMinutes(parseISO(p.starts_at), p.duration).toISOString(), status: 'requested', source: 'online', notes: p.notes } as Partial<Appointment>)
          const token = uid().replace(/-/g, '').slice(0, 16)
          const code = String((a as { coupon_code?: string }).coupon_code ?? '').trim().toUpperCase() || null
          const chk = code ? demoCoupon(p.org_id, code, pat!.id as string) : null
          const r = store.rows('appointments').find((x) => x.id === (appt as { id: string }).id)!
          r.confirm_token = token; if (chk?.ok) r.coupon_code = code
          store.emit('appointments')
          return { appointment: r, patient: pat, token, coupon: chk?.ok ? code : null } as never
        }
        case 'public_checkin_info': {
          const c = store.rows('clinics').find((x) => x.id === a.clinic_id && x.is_active); if (!c) return null as never
          const o = store.rows('organizations').find((x) => x.id === c.org_id)
          const q = store.rows('org_features').find((f) => f.org_id === c.org_id && f.feature_key === 'queue')
          return { clinic: c.name, org: o?.name, logo_url: o?.logo_url, phone: c.phone, enabled: (q?.enabled ?? true) && (q?.config as Record<string, unknown> | undefined)?.self_checkin !== false } as never
        }
        case 'public_self_checkin': {
          // same steps as public_self_checkin in migration 0026
          const c = store.rows('clinics').find((x) => x.id === a.clinic_id && x.is_active); if (!c) throw new Error('This check-in code is not valid.')
          const digits = String(a.phone ?? '').replace(/\D/g, '').slice(-10); if (digits.length < 10) throw new Error('Please enter a valid 10-digit mobile number.')
          const nm = String(a.name ?? '').trim()
          let pat = store.rows('patients').find((x) => x.org_id === c.org_id && String(x.phone).replace(/\D/g, '').endsWith(digits))
          const today = new Date().toDateString()
          let ap = pat ? store.rows('appointments').filter((x) => x.patient_id === pat!.id && x.clinic_id === c.id && new Date(String(x.starts_at)).toDateString() === today && ['requested', 'scheduled', 'confirmed', 'checked_in', 'in_progress'].includes(String(x.status)))
            .sort((x, y) => Number(['checked_in', 'in_progress'].includes(String(y.status))) - Number(['checked_in', 'in_progress'].includes(String(x.status))) || String(x.starts_at).localeCompare(String(y.starts_at)))[0] : undefined
          if (ap && ['checked_in', 'in_progress'].includes(String(ap.status))) return { token: ap.token_no, link: ap.confirm_token, already: true, declaration: false } as never
          if (!ap) {
            if (!pat) {
              if (nm.length < 2) return { need_name: true } as never
              const [first_name, ...rest] = nm.split(/\s+/)
              const code = await fn.call<string>('next_number', { kind: 'patient', prefix: 'DDC-' })
              pat = (await table('patients').insert({ org_id: String(c.org_id), clinic_id: c.id, code, first_name, last_name: rest.join(' '), phone: `+91${digits}`, allergies: [], medical_conditions: [], tags: [], source: 'Self check-in' } as never)) as never
            }
            const doc = store.rows('memberships').find((m) => m.org_id === c.org_id && m.is_clinician && m.is_active && (!m.clinic_ids || (m.clinic_ids as string[]).includes(String(c.id))))
            if (!doc) throw new Error('No doctor is available right now. Please check in at the desk.')
            const now = new Date(); now.setSeconds(0, 0)
            ap = (await table('appointments').insert({ org_id: String(c.org_id), clinic_id: String(c.id), patient_id: String(pat!.id), doctor_id: String(doc.id), starts_at: now.toISOString(), ends_at: addMinutes(now, 15).toISOString(), status: 'scheduled', source: 'walk_in', notes: 'Self check-in' } as Partial<Appointment>)) as never
            const r = store.rows('appointments').find((x) => x.id === ap!.id)!; r.confirm_token = uid().replace(/-/g, '').slice(0, 16); ap = r
          }
          const token = await fn.call<number>('next_number', { kind: 'token', clinic_id: c.id, org_id: c.org_id })
          await table('appointments').update(String(ap!.id), { status: 'checked_in', token_no: token } as never)
          const hasDecl = store.rows('consent_templates').some((x) => x.org_id === c.org_id && x.kind === 'declaration' && x.is_active)
          return { token, link: ap!.confirm_token ?? null, already: false, declaration: hasDecl } as never
        }
        case 'public_declaration': {
          const ap = store.rows('appointments').find((r) => r.confirm_token === a.token)
          if (!ap) return null as never
          const t = store.rows('consent_templates').filter((x) => x.org_id === ap.org_id && x.kind === 'declaration' && x.is_active).sort((x, y) => Number(!!y.is_default) - Number(!!x.is_default))[0]
          if (!t) return null as never
          const signed = store.rows('signed_consents').filter((x) => x.patient_id === ap.patient_id && x.answers && Object.keys(x.answers as object).length).sort((x, y) => String(y.signed_at).localeCompare(String(x.signed_at)))
          return { clinic: store.rows('organizations').find((o) => o.id === ap.org_id)?.name, patient: store.rows('patients').find((x) => x.id === ap.patient_id)?.first_name,
            template: { id: t.id, name: t.name, body: t.body, questions: t.questions }, answers: signed[0]?.answers ?? {}, filled: store.rows('signed_consents').some((x) => x.appointment_id === ap.id) } as never
        }
        case 'public_submit_declaration': {
          const ap = store.rows('appointments').find((r) => r.confirm_token === a.token)
          if (!ap) throw new Error('This link is not valid')
          const t = store.rows('consent_templates').find((x) => x.org_id === ap.org_id && x.kind === 'declaration' && x.is_active)
          const row = { id: uid(), org_id: ap.org_id, patient_id: ap.patient_id, template_id: t?.id, name: t?.name, body: t?.body, answers: a.answers ?? {}, source: 'booking', appointment_id: ap.id, agreed: true, filled_by: 'Patient (online)', signed_at: new Date().toISOString(), created_at: new Date().toISOString() }
          store.rows('signed_consents').unshift(row); store.emit('signed_consents'); return { id: row.id } as never
        }
        case 'check_coupon': return demoCoupon(String(a.org_id), String(a.code), (a.patient_id as string) ?? null) as never
        case 'public_check_coupon': {
          const digits = String(a.phone ?? '').replace(/\D/g, '').slice(-10)
          const pat = digits.length === 10 ? store.rows('patients').find((x) => x.org_id === a.org_id && String(x.phone).replace(/\D/g, '').endsWith(digits)) : undefined
          const r = demoCoupon(String(a.org_id), String(a.code), (pat?.id as string) ?? null)
          if (!r.ok) return r as never
          if (!r.coupon!.allow_booking) return { ok: false, reason: 'Show this code at the clinic' } as never
          return { ok: true, title: r.coupon!.title, description: r.coupon!.description } as never
        }
        case 'send_coupon': {
          const c = store.rows('coupons').find((x) => x.id === a.coupon_id); if (!c) throw new Error('not allowed')
          const o = store.rows('organizations').find((x) => x.id === c.org_id)
          let n = 0
          for (const pat of store.rows('patients').filter((x) => (a.patient_ids as string[]).includes(String(x.id)) && x.phone)) {
            const body = fillVars(String(a.message), { name: String(pat.first_name ?? ''), clinic: String(o?.name ?? ''), code: String(c.code), offer: String(c.title), valid: c.valid_to ? format(parseISO(String(c.valid_to)), 'dd MMM') : '', link: `https://dentosys.in/book/${o?.slug}?coupon=${c.code}` })
            await fn.call('send_message', { patient_id: pat.id, channel: 'whatsapp', to: pat.phone, body }); n++
          }
          return { sent: n } as never
        }
        case 'send_follow_up_now': {
          const f = store.rows('follow_ups').find((x) => x.id === a.follow_up_id); if (!f) throw new Error('not allowed')
          if (f.status !== 'scheduled') return f.status as never
          const pat = store.rows('patients').find((x) => x.id === f.patient_id); const o = store.rows('organizations').find((x) => x.id === f.org_id)
          let body = fillVars(String(f.message), { name: String(pat?.first_name ?? ''), clinic: String(o?.name ?? ''), date: format(parseISO(String(f.due_on)), 'dd MMM'), link: `https://dentosys.in/book/${o?.slug}` })
          if (f.include_dues && Number(pat?.balance) > 0) body += `\n\nPending amount: ₹${Number(pat?.balance).toLocaleString('en-IN')}. You can pay at the clinic or by UPI.`
          const m = await fn.call<{ id: string }>('send_message', { patient_id: f.patient_id, channel: 'whatsapp', to: pat?.phone, body })
          Object.assign(f, { status: 'sent', sent_at: new Date().toISOString(), message_log_id: m.id }); store.emit('follow_ups')
          return 'sent' as never
        }
        case 'hq_send_lead_messages': {
          let sent = 0, skipped = 0
          for (const l of store.rows('leads').filter((x) => (a.p_lead_ids as string[]).includes(String(x.id)))) {
            if (!l.phone) { skipped++; continue }
            const body = String(a.p_body).replace(/\{\{name\}\}/g, String(l.name ?? '').replace(/^\s*(dr|mr|mrs|ms|prof)\.?\s+/i, '').split(' ')[0] || 'there').replace(/\{\{clinic\}\}/g, String(l.clinic_name || 'your clinic')).replace(/\{\{city\}\}/g, String(l.city ?? ''))
            store.rows('lead_messages').unshift({ id: uid(), lead_id: l.id, to: l.phone, body, status: 'sent', sent_by: currentSession()?.user.id, created_at: new Date().toISOString() })
            if (l.status === 'new') l.status = 'contacted'
            sent++
          }
          store.emit('lead_messages'); store.emit('leads')
          return { sent, queued: 0, failed: 0, skipped } as never
        }
        case 'hq_send_test': {
          const m = { id: uid(), lead_id: null, to: String(a.p_to), body: String(a.p_body || '✅ Test from DentoSys HQ: lead messaging is connected.'), status: 'sent', created_at: new Date().toISOString() }
          store.rows('lead_messages').unshift(m); store.emit('lead_messages'); return m as never
        }
        case 'hq_message_delivery': return { status: 'delivered', note: 'Demo mode: messages are simulated.' } as never
        case 'health': return { status: 'ok', service: 'dentosys', database: 'up', jobs: 'running', time: new Date().toISOString() } as never
        case 'public_status': return { status: 'ok', time: new Date().toISOString(), components: [{ key: 'database', name: 'Database & sign-in', ok: true }, { key: 'jobs', name: 'Reminders & follow-ups', ok: true }, { key: 'messaging', name: 'WhatsApp sending engine', ok: true }] } as never
        case 'hq_system_status': {
          const ago = (m: number) => new Date(Date.now() - m * 60000).toISOString()
          const logs = store.rows('message_logs').filter((x) => String(x.sent_at ?? x.created_at ?? '') > ago(1440))
          const by = (rows: Record<string, unknown>[]) => rows.reduce<Record<string, number>>((o, r) => { const k = String(r.status); o[k] = (o[k] ?? 0) + 1; return o }, {})
          const fu = store.rows('follow_ups')
          return { time: new Date().toISOString(), problems: [], database: { version: 'demo', size: 'in browser', connections: 1 },
            extensions: { pg_cron: true, pg_net: true, supabase_vault: true, pgcrypto: true },
            jobs: [['dentosys-automations', '*/5 * * * *', 3], ['dentosys-follow-ups', '*/5 * * * *', 2], ['dentosys-ai-log-retention', '15 3 * * *', 600]].map(([name, schedule, m]) => ({ name, schedule, active: true, last_run: ago(Number(m)), last_status: 'succeeded', last_message: null, failed_24h: 0, runs_24h: name === 'dentosys-ai-log-retention' ? 1 : 288 })),
            http_recent: { total: logs.length, ok: logs.length, failed: 0 }, messages_24h: by(logs), messaging_enabled_clinics: 1,
            follow_ups: { overdue: 0, failed_24h: fu.filter((x) => x.status === 'failed').length, queued: fu.filter((x) => x.status === 'scheduled').length },
            ai: { key_in_vault: true, last_24h: by(store.rows('ai_chat_logs')), last_answer: null },
            tenants: { clinics: store.rows('organizations').length, active: store.rows('organizations').filter((o) => o.status === 'active').length, trial: store.rows('organizations').filter((o) => o.status === 'trial').length,
              signups_7d: 0, appointments_today: store.rows('appointments').filter((x) => String(x.starts_at).slice(0, 10) === format(new Date(), 'yyyy-MM-dd')).length, leads_new: store.rows('leads').filter((l) => l.status === 'new').length } } as never
        }
        case 'send_message': {
          const m = { id: uid(), org_id: DEMO_ORG_ID, patient_id: a.patient_id, channel: a.channel, to: a.to, body: a.body, status: 'sent', sent_at: new Date().toISOString() }
          store.rows('message_logs').unshift(m); store.emit('message_logs')
          setTimeout(() => { m.status = 'delivered'; store.emit('message_logs') }, 1500)
          return m as never
        }
        case 'send_attachment': {
          // demo: nothing leaves the browser. The log keeps only the file name, like the real server.
          const m = { id: uid(), org_id: DEMO_ORG_ID, patient_id: a.patient_id, channel: 'whatsapp', to: a.to ?? store.rows('patients').find((p) => p.id === a.patient_id)?.phone, body: a.caption,
            attachment_name: a.file_name, kind: a.kind ?? 'attachment', status: 'sent', sent_at: new Date().toISOString() }
          store.rows('message_logs').unshift(m); store.emit('message_logs')
          return { id: m.id, status: 'sent' } as never
        }
        case 'submit_lead': {
          const l = { id: uid(), status: 'new', created_at: new Date().toISOString(), ...a }
          store.rows('leads').unshift(l); store.emit('leads'); return l as never
        }
        case 'log_impersonation': {
          store.rows('audit_logs').unshift({ id: uid(), org_id: a.org_id, actor_id: currentSession()?.user.id, actor_name: `${a.actor_name ?? 'Super admin'} (DentoSys HQ)`, table_name: 'impersonation', record_id: a.target_user_id, action: 'insert', summary: `started a read-only “view as ${a.target_name}” session`, at: new Date().toISOString() })
          store.emit('audit_logs'); return { ok: true } as never
        }
        case 'update_my_membership': {
          const patch = a.patch as Record<string, unknown>
          const m = store.rows('memberships').find((x) => x.id === patch.id && x.user_id === currentSession()?.user.id)
          if (!m) throw new Error('membership not found')
          for (const k of ['title', 'specialization', 'registration_no', 'qualifications', 'signature_url', 'phone']) if (k in patch) m[k] = patch[k]
          store.emit('memberships'); return structuredClone(m) as never
        }
        case 'public_document': {
          const t = a.kind === 'rx' ? 'prescriptions' : 'invoices'
          const doc = live(t as TableName).find((r) => r.share_token === a.token || r.id === a.token)
          if (!doc) return null as never
          const patient = store.rows('patients').find((p) => p.id === doc.patient_id)
          const org = store.rows('organizations').find((o) => o.id === doc.org_id)
          const clinic = store.rows('clinics').find((c) => c.id === (doc.clinic_id ?? patient?.clinic_id))
          const doctor = store.rows('memberships').find((m) => m.id === doc.doctor_id)
          const feat = (k: string) => store.rows('org_features').find((f) => f.org_id === doc.org_id && f.feature_key === k)?.config ?? null
          const payOn = !!store.rows('org_features').find((f) => f.org_id === doc.org_id && f.feature_key === 'online_payments' && f.enabled)
          return { kind: a.kind, doc, org, clinic, patient, doctor, billing: feat('billing'), rx_cfg: feat('prescriptions'), pay_online: payOn,
            items: a.kind === 'invoice' ? store.rows('invoice_items').filter((i) => i.invoice_id === doc.id) : undefined,
            payments: a.kind === 'invoice' ? live('payments').filter((i) => i.invoice_id === doc.id) : undefined } as never
        }
        case 'public_appointment':
        case 'public_appointment_action': {
          const ap = store.rows('appointments').find((r) => r.confirm_token === a.token || r.id === a.token)
          if (!ap) throw new Error('link expired')
          const pat = store.rows('patients').find((p) => p.id === ap.patient_id)
          if (name === 'public_appointment_action' && !['completed', 'cancelled', 'no_show', 'checked_in', 'in_progress'].includes(String(ap.status))) {
            const who = `${pat?.first_name ?? ''} ${pat?.last_name ?? ''}`.trim()
            if (a.action === 'confirm') { ap.status = ['requested', 'scheduled'].includes(String(ap.status)) ? 'confirmed' : ap.status; ap.confirmed_at = new Date().toISOString() }
            if (a.action === 'cancel') { ap.status = 'cancelled'; ap.cancel_reason = String(a.reason ?? 'Cancelled by patient via link') }
            store.rows('notifications').unshift({ id: uid(), org_id: ap.org_id, clinic_id: ap.clinic_id, kind: a.action === 'confirm' ? 'confirmed' : 'cancelled', title: `${who} ${a.action === 'confirm' ? 'confirmed' : 'cancelled'}`, body: new Date(String(ap.starts_at)).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }), link: '/app/calendar', created_at: new Date().toISOString() })
            store.emit('appointments'); store.emit('notifications')
          }
          const c = store.rows('clinics').find((x) => x.id === ap.clinic_id); const o = store.rows('organizations').find((x) => x.id === ap.org_id)
          return { id: ap.id, status: ap.status, starts_at: ap.starts_at, ends_at: ap.ends_at, confirmed_at: ap.confirmed_at, patient: pat?.first_name,
            doctor: store.rows('memberships').find((m) => m.id === ap.doctor_id)?.full_name, type: store.rows('appointment_types').find((t) => t.id === ap.type_id)?.name,
            clinic: { name: c?.name, address: c?.address, phone: c?.phone, city: c?.city }, org: { name: o?.name, slug: o?.slug, logo_url: o?.logo_url, timezone: 'Asia/Kolkata', brand: (o?.settings as { brand?: unknown })?.brand } } as never
        }
        case 'ai_quota': return demoQuota(String(a.p_org)) as never
        case 'ai': {
          const q = demoQuota(String((a.org_id as string) ?? store.rows('patients').find((p) => p.id === a.patient_id)?.org_id ?? DEMO_ORG_ID))
          if (q.left <= 0) throw new Error(`You've used all ${q.limit} AI requests for today. The allowance resets at midnight — upgrade your plan for more (Trial 3 · Starter 5 · Pro 10 · Enterprise 30 a day).`)
          const orgId = String(q.org_id)
          await new Promise((r) => setTimeout(r, 900))
          store.rows('ai_usage').push({ id: uid(), org_id: orgId, user_id: currentSession()?.user.id, kind: a.task === 'chat' ? 'chat' : 'summary', day: format(new Date(), 'yyyy-MM-dd'), created_at: new Date().toISOString() })
          store.emit('ai_usage')
          const quota = { limit: q.limit, used: q.used + 1, left: q.left - 1 }
          if (a.task === 'patient_summary') {
            const summary = demoBrief(String(a.patient_id))
            const list = store.rows('ai_summaries'); const old = list.find((x) => x.patient_id === a.patient_id)
            const row = { id: old?.id ?? uid(), org_id: orgId, patient_id: a.patient_id, summary, model: 'demo', created_at: new Date().toISOString() }
            if (old) Object.assign(old, row); else list.push(row)
            store.emit('ai_summaries')
            demoLog(orgId, 'summary', 'answered', null, [summary.headline, ...summary.today.map((x) => `- ${x}`)].join('\n'), String(a.patient_id))
            return { summary: row, quota } as never
          }
          let answer: string
          try { answer = demoAnswer(orgId, String(a.question ?? '')) }
          catch (e) { demoLog(orgId, 'chat', 'off_topic', String(a.question ?? ''), null); throw e }
          demoLog(orgId, 'chat', 'answered', String(a.question ?? ''), answer)
          return { answer, patients: [], quota } as never
        }
        case 'message_delivery': {
          const m = store.rows('message_logs').find((x) => x.id === a.id)
          return { status: m?.status ?? 'queued', note: 'Demo mode: messages are simulated, nothing leaves the browser.' } as never
        }
        case 'run_automations_now': {
          const s = currentSession(); const me = store.rows('memberships').find((m) => m.user_id === s?.user.id)
          const today = startOfDay(new Date()).toISOString()
          const appts = store.rows('appointments').filter((r) => r.doctor_id === me?.id && String(r.starts_at) >= today && String(r.starts_at).slice(0, 10) === today.slice(0, 10) && !['cancelled', 'no_show'].includes(String(r.status))).sort((x, y) => String(x.starts_at).localeCompare(String(y.starts_at)))
          const t = (d: unknown) => new Date(String(d)).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
          const body = appts.length ? `Good morning ${me?.full_name} ☀️ Today you have ${appts.length} appointment(s). First at ${t(appts[0].starts_at)}, last at ${t(appts.at(-1)!.starts_at)}. Have a great day!` : `Good morning ${me?.full_name} ☀️ No appointments booked for you today.`
          store.rows('notifications').unshift({ id: uid(), org_id: a.org_id, member_id: me?.id, kind: 'summary', title: "Today's schedule", body, link: '/app/calendar', created_at: new Date().toISOString() })
          store.rows('message_logs').unshift({ id: uid(), org_id: a.org_id, channel: 'whatsapp', to: String(me?.phone ?? ''), body, status: 'sent', kind: 'doctor_morning', sent_at: new Date().toISOString() })
          store.emit('notifications'); store.emit('message_logs')
          return { sent: 1 } as never
        }
        case 'run_campaigns_now': {
          // Mirrors app.run_campaigns (migration 0029): same rules, same refs, so each message goes once.
          const orgId = String(a.p_org)
          const f = store.rows('org_features').find((x) => x.org_id === orgId && x.feature_key === 'campaigns')
          if (!f?.enabled) return { queued: 0 } as never
          const c = { ...defaultFeatureConfig(featureByKey.campaigns), ...((f.config ?? {}) as Record<string, unknown>) }
          const o = store.rows('organizations').find((x) => x.id === orgId)
          const now = new Date(); const today = format(now, 'yyyy-MM-dd'); const link = `${location.origin}/book/${o?.slug ?? ''}`
          const fill = (t: string, v: Record<string, unknown>) => t.replace(/\{\{(\w+)\}\}/g, (_, k) => String(v[k] ?? ''))
          const logs = store.rows('message_logs'); let n = 0
          const send = (p: Record<string, unknown>, body: string, ref: string, kind: string, promo: boolean) => {
            if (logs.some((l) => l.ref === ref)) return
            const blocked = p.dnd_all || (promo && p.dnd_promo)
            logs.unshift({ id: uid(), org_id: orgId, patient_id: p.id, channel: 'whatsapp', to: String(p.phone ?? ''), body, status: blocked ? 'opted_out' : 'queued', kind, ref, sent_at: now.toISOString() })
            if (!blocked) n++
          }
          const pts = store.rows('patients').filter((p) => p.org_id === orgId)
          if (c.checkup) {
            const m = Number(c.checkup_months) || 6; const due = format(subMonthsD(now, m), 'yyyy-MM-dd'); const from = format(addDaysD(subMonthsD(now, m), -7), 'yyyy-MM-dd')
            for (const p of pts) { const lv = p.last_visit_at ? format(new Date(String(p.last_visit_at)), 'yyyy-MM-dd') : null
              if (!p.next_visit_at && lv && lv >= from && lv <= due) send(p, fill(String(c.checkup_message || 'Hi {{name}}, it has been {{months}} months since your last visit to {{clinic}}. Time for your check-up and cleaning. Book here: {{link}}'), { name: p.first_name, clinic: o?.name, months: m, link }), `cmp:checkup:${p.id}:${lv}`, 'recall', false) }
          }
          if (c.unfinished_plans) {
            const days = Number(c.plan_days) || 30; const seen = new Set<unknown>()
            for (const tp of store.rows('treatment_plans').filter((x) => x.org_id === orgId && ['accepted', 'in_progress'].includes(String(x.status))).sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)))) {
              const p = pts.find((x) => x.id === tp.patient_id); if (!p || p.next_visit_at || seen.has(p.id)) continue
              if (!store.rows('plan_items').some((i) => i.plan_id === tp.id && ['planned', 'scheduled'].includes(String(i.status)))) continue
              if (differenceInCalendarDays(now, new Date(String(p.last_visit_at ?? tp.created_at))) < days) continue
              seen.add(p.id)
              send(p, fill(String(c.plan_message || 'Hi {{name}}, your treatment ({{plan}}) at {{clinic}} is not finished yet. Leaving it can make it harder and costlier later. Book your next visit: {{link}}'), { name: p.first_name, clinic: o?.name, plan: tp.title, link }), `cmp:plan:${tp.id}:${today.slice(0, 7)}`, 'plan_reminder', false)
            }
          }
          if (c.birthday) for (const p of pts) if (p.dob && String(p.dob).slice(5, 10) === today.slice(5))
            send(p, fill(String(c.birthday_message || 'Happy birthday, {{name}}! Wishing you a year full of smiles. Team {{clinic}}'), { name: p.first_name, clinic: o?.name, link }), `cmp:bday:${p.id}:${today.slice(0, 4)}`, 'birthday', true)
          if (c.festivals) for (const e of (c.festival_list as string[] | undefined) ?? []) {
            if (e.trim().slice(0, 10) !== today) continue; const name = e.trim().slice(10).trim() || 'festival'
            for (const p of pts) if (p.last_visit_at && differenceInCalendarDays(now, new Date(String(p.last_visit_at))) < 730)
              send(p, fill(String(c.festival_message || 'Happy {{festival}}, {{name}}! Warm wishes to you and your family from {{clinic}}.'), { name: p.first_name, clinic: o?.name, festival: name, link }), `cmp:fest:${today}:${p.id}`, 'festival', true)
          }
          store.emit('message_logs')
          return { queued: n } as never
        }
        case 'create_organization': {
          const orgId = `org_${uid().slice(0, 8)}`
          store.rows('organizations').push({ id: orgId, name: a.name, slug: a.slug, plan: 'growth', status: 'trial', settings: a.settings, owner_id: a.owner_id, created_at: new Date().toISOString() })
          const roleId = `role_${uid().slice(0, 8)}`
          store.rows('roles').push({ id: roleId, org_id: orgId, key: 'owner', name: 'Owner', permissions: [], is_system: true, color: 'lime' })
          store.rows('memberships').push({ id: `mem_${uid().slice(0, 8)}`, org_id: orgId, user_id: a.owner_id, role_id: roleId, clinic_ids: null, is_active: true, is_clinician: true, title: 'Owner' })
          store.emit('organizations'); store.emit('roles'); store.emit('memberships'); return { id: orgId } as never
        }
      }
      throw new Error(`Unknown function ${name}`)
    },
  }

  return {
    name: 'demo', auth, storage, fn, table,
    async reset() { store.clear(); store.replace(buildSeed()); authStorage.removeItem(SESSION_KEY) },
  }
}

/* ── Demo AI: deterministic stand-ins built from the seeded data (no model in demo mode). ── */
const todayKey = () => format(new Date(), 'yyyy-MM-dd')
function demoQuota(orgId: string) {
  const o = store.rows('organizations').find((x) => x.id === orgId) ?? store.rows('organizations')[0]
  const limit = o?.status === 'trial' ? 3 : o?.plan === 'enterprise' ? 30 : o?.plan === 'growth' ? 10 : 5
  const used = store.rows('ai_usage').filter((u) => u.org_id === o?.id && u.day === todayKey()).length
  return { org_id: o?.id, limit, used, left: Math.max(limit - used, 0), plan: o?.plan, status: o?.status }
}
const pname = (p?: Record<string, unknown>) => `${p?.first_name ?? ''} ${p?.last_name ?? ''}`.trim()
const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`
const dshort = (d: unknown) => (d ? format(new Date(String(d)), 'd MMM') : '')
/* Soft-deleted invoices and payments are hidden everywhere (mirrors the RLS rule in migration 0021). */
const notDeleted = (t: TableName) => (r: Record<string, unknown>) => !(t === 'invoices' || t === 'payments') || !r.deleted_at
const live = (t: TableName) => store.rows(t).filter(notDeleted(t))

function demoBrief(patientId: string) {
  const p = store.rows('patients').find((x) => x.id === patientId)
  const by = (t: TableName) => store.rows(t).filter((r) => r.patient_id === patientId).sort((x, y) => String(y.created_at ?? '').localeCompare(String(x.created_at ?? '')))
  const appts = by('appointments').filter((x) => x.status === 'completed').sort((x, y) => String(y.starts_at).localeCompare(String(x.starts_at)))
  const rx = by('prescriptions')[0]
  const plans = by('treatment_plans').map((t) => t.id)
  const items = store.rows('plan_items').filter((i) => plans.includes(i.plan_id as string)).sort((x, y) => Number(x.phase) - Number(y.phase) || Number(x.sort) - Number(y.sort))
  const inv = live('invoices').filter((i) => i.patient_id === patientId && i.status !== 'void')
  const due = inv.reduce((s, i) => s + Number(i.balance ?? 0), 0)
  const docName = (id: unknown) => store.rows('memberships').find((m) => m.id === id)?.full_name ?? ''
  const tooth = (i: Record<string, unknown>) => (i.tooth ? ` (${i.tooth})` : '')
  const pending = items.filter((i) => ['planned', 'scheduled', 'in_progress'].includes(String(i.status)))
  return {
    headline: `${pname(p)} — ${pending.length ? `${pending.length} plan step(s) pending` : appts.length ? 'routine follow-up' : 'new patient'}`,
    alerts: [...((p?.allergies as string[]) ?? []).map((x) => `Allergic to ${x}`), ...((p?.medical_conditions as string[]) ?? []), ...(p?.medications ? [`Takes ${p.medications}`] : [])],
    last_visit: appts[0] ? `${dshort(appts[0].starts_at)} with ${docName(appts[0].doctor_id)}${appts[0].notes ? ` — ${appts[0].notes}` : ''}` : '',
    done_so_far: items.filter((i) => i.status === 'completed').map((i) => `${i.name}${tooth(i)}`),
    medicines: rx ? (rx.items as Record<string, string>[]).map((m) => [m.name, [m.dose, m.frequency, m.duration].filter(Boolean).join(', ')].filter(Boolean).join(' — ')).concat(`Prescribed ${dshort(rx.created_at)}`) : [],
    next_in_plan: pending.map((i) => `Phase ${i.phase}: ${i.name}${tooth(i)}`),
    today: [pending[0] ? `Next step: ${pending[0].name}${tooth(pending[0])}` : 'Review and recall', ...(due > 0 ? [`Collect pending ${inr(due)}`] : [])],
    money: inv.length ? `Billed ${inr(inv.reduce((s, i) => s + Number(i.total ?? 0), 0))} · due ${inr(due)}` : '',
  }
}
function demoAnswer(orgId: string, q: string) {
  const t = q.toLowerCase(); const today = todayKey(); const month = today.slice(0, 7)
  const note = '\n(Demo mode — answers are simulated from the sample data.)'
  const P = Object.fromEntries(store.rows('patients').map((p) => [p.id, p]))
  const appts = store.rows('appointments').filter((a) => a.org_id === orgId && String(a.starts_at).slice(0, 10) === today && a.status !== 'cancelled')
    .sort((x, y) => String(x.starts_at).localeCompare(String(y.starts_at)))
  const sumPays = (list: Record<string, unknown>[]) => list.reduce((s, x) => s + (x.kind === 'refund' ? -1 : 1) * Number(x.amount), 0)
  if (/(due|owe|pending|outstanding|baaki)/.test(t)) {
    const due: Record<string, number> = {}
    live('invoices').filter((i) => i.org_id === orgId && !['void', 'draft', 'paid'].includes(String(i.status)) && Number(i.balance) > 0)
      .forEach((i) => { due[String(i.patient_id)] = (due[String(i.patient_id)] ?? 0) + Number(i.balance) })
    const top = Object.entries(due).sort((a, b) => b[1] - a[1])
    if (!top.length) return 'No pending dues right now.' + note
    return `${inr(top.reduce((s, [, v]) => s + v, 0))} outstanding across ${top.length} patients. Biggest dues:\n` + top.slice(0, 4).map(([id, v]) => `- ${pname(P[id])}: ${inr(v)}`).join('\n') + note
  }
  if (/(collect|amount|revenue|payment|money|earn|kamai)/.test(t)) {
    const pays = live('payments').filter((x) => x.org_id === orgId)
    const todayP = pays.filter((x) => x.received_on === today), monthP = pays.filter((x) => String(x.received_on).startsWith(month))
    const by: Record<string, number> = {}
    monthP.forEach((x) => { const m = String(x.method ?? 'other').toUpperCase(); by[m] = (by[m] ?? 0) + (x.kind === 'refund' ? -1 : 1) * Number(x.amount) })
    return `${inr(sumPays(todayP))} collected today from ${todayP.length} payment(s). This month so far: ${inr(sumPays(monthP))}.\n` +
      Object.entries(by).sort((a, b) => b[1] - a[1]).map(([m, v]) => `- ${m}: ${inr(v)}`).join('\n') + note
  }
  if (/(patient|appointment|today|visit|aaj)/.test(t)) {
    const count = (st: string[]) => appts.filter((a) => st.includes(String(a.status))).length
    const done = count(['completed']), chair = count(['in_progress', 'checked_in'])
    const next = appts.find((a) => ['scheduled', 'confirmed'].includes(String(a.status)) && String(a.starts_at) >= new Date().toISOString())
    return `${appts.length} appointments today: ${done} completed, ${chair} in the clinic now, ${appts.length - done - chair} still to come.` +
      (next ? `\n- Next: ${pname(P[String(next.patient_id)])} at ${format(new Date(String(next.starts_at)), 'h:mm a')}` : '') + note
  }
  if (/^(hi|hello|hey|namaste|help|what can you do)\b/.test(t.trim())) return 'Ask me about your clinic, for example “How many patients today?”, “Total collection today?” or “Who has pending dues?”.' + note
  throw new Error('Ask AI only answers questions about your clinic: appointments, patients and their treatment, prescriptions, collections, dues, expenses, follow-ups and lab work. This question was not answered.')
}
function demoLog(orgId: string, kind: 'chat' | 'summary', status: 'answered' | 'off_topic', question: string | null, answer: string | null, patientId?: string) {
  let uid_: string | undefined
  try { uid_ = authStorage.getItem(SESSION_KEY) ?? undefined } catch { /* ignore */ }
  const m = store.rows('memberships').find((x) => x.org_id === orgId && x.user_id === uid_)
  store.rows('ai_chat_logs').push({ id: uid(), org_id: orgId, user_id: uid_, member_name: m?.full_name ?? 'Demo user', kind, status, question, answer,
    patient_id: patientId ?? null, patient_codes: [], model: 'demo', ms: 900, created_at: new Date().toISOString() })
  store.emit('ai_chat_logs')
}
