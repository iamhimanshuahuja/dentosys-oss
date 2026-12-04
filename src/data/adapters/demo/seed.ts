/* Deterministic demo dataset: "Demo Dental Care" with two branches. */
import { addDays, addMinutes, setHours, setMinutes, startOfDay, subDays, subMonths, format } from 'date-fns'
import { DEFAULT_DECLARATION } from '@/config/declaration'
import { DEFAULT_ROLES } from '@/config/permissions'
import { FEATURES, defaultFeatureConfig } from '@/config/features'
import { DEFAULT_MEDICINES, DEFAULT_TREATMENTS, ADULT_LOWER, ADULT_UPPER } from '@/config/dental'
import type { DB } from './store'
import type {
  Appointment, AppointmentStatus, AppointmentType, Automation, Chair, ChartEntry, Clinic, ClinicalNote, Expense, InventoryItem,
  Invoice, InvoiceItem, LabOrder, Lead, Membership, MessageLog, MessageTemplate, Organization, OrgFeature, Patient, Payment,
  PlanItem, Prescription, Profile, Role, Subscription, Supplier, Treatment, TreatmentPlan, AuditLog, ConsentTemplate, Medicine, WorkingHours, OrgSettings, PayMethod,
} from '../../types'

let seed = 20261122
const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)]
const between = (a: number, b: number) => Math.floor(a + rnd() * (b - a + 1))
const chance = (p: number) => rnd() < p
let idn = 0
const id = (p: string) => `${p}_${(++idn).toString(36).padStart(5, '0')}`
const iso = (d: Date) => d.toISOString()
const day = (d: Date) => format(d, 'yyyy-MM-dd')

export const DEMO_ORG_ID = 'org_demo'

const FIRST_M = ['Aarav', 'Vihaan', 'Arjun', 'Kabir', 'Rohan', 'Ishaan', 'Aditya', 'Reyansh', 'Karan', 'Siddharth', 'Rahul', 'Nikhil', 'Varun', 'Manish', 'Amit', 'Sanjay', 'Harsh', 'Yash', 'Dev', 'Parth', 'Raghav', 'Mohit']
const FIRST_F = ['Ananya', 'Diya', 'Aadhya', 'Saanvi', 'Myra', 'Kiara', 'Isha', 'Priya', 'Neha', 'Pooja', 'Riya', 'Sneha', 'Kavya', 'Meera', 'Tanvi', 'Nisha', 'Shreya', 'Aditi', 'Simran', 'Ritika', 'Anjali', 'Sakshi']
const LAST = ['Sharma', 'Verma', 'Gupta', 'Malhotra', 'Kapoor', 'Mehta', 'Singh', 'Arora', 'Bansal', 'Chopra', 'Agarwal', 'Jain', 'Khanna', 'Sethi', 'Bhatia', 'Reddy', 'Nair', 'Iyer', 'Das', 'Yadav', 'Saxena', 'Tandon']
const CITIES = ['Gurugram', 'Gurugram', 'Gurugram', 'New Delhi', 'New Delhi', 'Faridabad', 'Noida']
const SOURCES = ['Walk-in', 'Google', 'Instagram', 'Referral', 'Practo', 'Website']

const wh = (from = '10:00', to = '20:00', sunOpen = false): WorkingHours => ({
  mon: { open: true, from, to }, tue: { open: true, from, to }, wed: { open: true, from, to }, thu: { open: true, from, to },
  fri: { open: true, from, to }, sat: { open: true, from, to: '18:00' }, sun: { open: sunOpen, from: '10:00', to: '14:00' },
})

export const DEFAULT_SETTINGS: OrgSettings = {
  currency: 'INR', locale: 'en-IN', timezone: 'Asia/Kolkata', tooth_numbering: 'fdi', invoice_prefix: 'INV-', patient_prefix: 'DDC-',
  default_tax_rate: 0, brand: { accent: 'lime', theme: 'dark' }, week_starts_on: 1, slot_minutes: 15,
}

export function buildSeed(): DB {
  seed = 20261122; idn = 0
  const now = new Date()
  const today = startOfDay(now)
  const O = DEMO_ORG_ID

  /* ── profiles & personas ── */
  const P = (key: string, full_name: string, email: string, phone: string, extra: Partial<Profile> = {}): Profile => ({ id: `usr_${key}`, full_name, email, phone, created_at: iso(subMonths(now, 14)), ...extra })
  const profiles: Profile[] = [
    P('super', 'DentoSys HQ', 'hq@dentosys.in', '+919000000000', { is_superadmin: true }),
    P('owner', 'Dr. Ananya Rao', 'ananya@demo-dental.example', '+919810000001'),
    P('doc1', 'Dr. Vikram Mehta', 'vikram@demo-dental.example', '+919810000002'),
    P('doc2', 'Dr. Sara Khan', 'sara@demo-dental.example', '+919810000003'),
    P('doc3', 'Dr. Arjun Nair', 'arjun@demo-dental.example', '+919810000004'),
    P('recep', 'Priya Sharma', 'frontdesk@demo-dental.example', '+919810000005'),
    P('acc', 'Rohan Gupta', 'accounts@demo-dental.example', '+919810000006'),
    P('asst', 'Meena Joshi', 'assist@demo-dental.example', '+919810000007'),
    P('patient', 'Aarav Sharma', 'aarav.sharma@gmail.com', '+919899011223'),
  ]

  const org: Organization = {
    id: O, name: 'Demo Dental Care', slug: 'demo-dental', portal_key: 'demo-dental-portal-key', plan: 'growth', status: 'active', settings: DEFAULT_SETTINGS,
    owner_id: 'usr_owner', created_at: iso(subMonths(now, 14)),
  }

  const clinics: Clinic[] = [
    { id: 'cln_ggn', org_id: O, name: 'Demo Dental — Sector 21', code: 'GGN', city: 'Gurugram', address: 'Unit 4, Sample Plaza, Sector 21, Gurugram 122016', locality: 'Sector 21', pincode: '122016', state: 'Haryana', map_url: 'https://www.google.com/maps/place/Sector+21,+Gurugram/@28.5100,77.0700,17z', phone: '+91 124 400 0001', email: 'ggn@demo-dental.example', color: 'lime', working_hours: wh(), is_active: true },
    { id: 'cln_lpn', org_id: O, name: 'Demo Dental — Lajpat Nagar', code: 'LPN', city: 'New Delhi', address: 'B-2, Example Market, Lajpat Nagar, New Delhi 110024', locality: 'Lajpat Nagar', pincode: '110024', state: 'Delhi', map_url: 'https://www.google.com/maps/place/Lajpat+Nagar,+New+Delhi/@28.5677,77.2433,17z', phone: '+91 11 4000 0002', email: 'saket@demo-dental.example', color: 'sky', working_hours: wh('10:00', '19:00', true), is_active: true },
  ]

  const roles: Role[] = DEFAULT_ROLES.map((r) => ({ id: `role_${r.key}`, org_id: O, key: r.key, name: r.name, description: r.description, permissions: r.permissions, is_system: true, color: r.color }))

  const M = (key: string, role: string, extra: Partial<Membership>): Membership => {
    const pr = profiles.find((p) => p.id === `usr_${key}`)!
    return { id: `mem_${key}`, org_id: O, user_id: pr.id, role_id: `role_${role}`, clinic_ids: null, is_active: true, is_clinician: ['owner', 'doctor'].includes(role), full_name: pr.full_name, email: pr.email, phone: pr.phone, ...extra }
  }
  const memberships: Membership[] = [
    M('owner', 'owner', { title: 'Founder & Prosthodontist', specialization: 'Prosthodontics', qualifications: 'BDS, MDS (Prosthodontics)', registration_no: 'DCI-A-11872', color: '#D2F26B' }),
    M('doc1', 'doctor', { title: 'Endodontist', specialization: 'Endodontics', qualifications: 'BDS, MDS (Endodontics)', registration_no: 'DCI-A-20991', color: '#8DB0E3', clinic_ids: ['cln_ggn'] }),
    M('doc2', 'doctor', { title: 'Orthodontist', specialization: 'Orthodontics', qualifications: 'BDS, MDS (Orthodontics)', registration_no: 'DCI-A-30418', color: '#B9A3F7' }),
    M('doc3', 'doctor', { title: 'Oral surgeon (visiting)', specialization: 'Oral surgery', qualifications: 'BDS, MDS (Oral Surgery)', registration_no: 'DCI-A-27763', color: '#7FE3C3', clinic_ids: ['cln_lpn'], is_visiting: true }),
    M('recep', 'receptionist', { title: 'Front desk lead', clinic_ids: ['cln_ggn'] }),
    M('acc', 'accountant', { title: 'Accounts' }),
    M('asst', 'assistant', { title: 'Dental assistant', clinic_ids: ['cln_ggn'] }),
  ]
  const doctors = memberships.filter((m) => m.is_clinician)
  // pay details live in their own table (migration 0025), readable only by pay/finance roles and the member
  const pay = (key: string, commission_pct: number, salary: number | null, extra: Record<string, unknown> = {}) => ({ id: `pay_${key}`, org_id: O, member_id: `mem_${key}`, commission_pct, salary, payout_mode: 'percent', ...extra })
  const member_pay = [pay('owner', 0, null), pay('doc1', 35, 90000), pay('doc2', 40, null), pay('doc3', 0, null, { payout_mode: 'per_case', per_case_fee: 3000 }), pay('recep', 0, 28000), pay('acc', 0, 35000), pay('asst', 0, 18000)]

  const org_features: OrgFeature[] = FEATURES.map((f) => ({ id: `feat_${f.key}`, org_id: O, feature_key: f.key, enabled: f.defaultOn, config: defaultFeatureConfig(f) }))
  const billingFeat = org_features.find((f) => f.feature_key === 'billing')!
  billingFeat.config = { ...billingFeat.config, upi_id: 'demodental@upi', methods: ['cash', 'upi', 'card', 'bank', 'insurance'] }
  const revFeat = org_features.find((f) => f.feature_key === 'reviews')!; revFeat.enabled = true; revFeat.config = { review_url: 'https://g.page/r/demo-dental/review' }
  org_features.find((f) => f.feature_key === 'commissions')!.enabled = true
  const site = org_features.find((f) => f.feature_key === 'clinic_page')!
  site.config = { ...site.config, published: true, established: 2015, fee_from: 500, emergency: true, languages: ['English', 'Hindi', 'Punjabi'],
    headline: 'Gentle, painless dental care for the whole family',
    about: 'Demo Dental Care has looked after families in Gurugram and South Delhi since 2015. Our dentists explain every step and the cost before starting, and we use digital X-rays, rotary root canals and sterilised single-use kits for every patient.\n\nFrom a child\'s first check-up to implants and clear aligners, most treatments are done under one roof, with evening and Saturday slots for working patients.',
    areas: ['Sector 21', 'Sector 22', 'Palam Vihar', 'Lajpat Nagar', 'Defence Colony', 'Amar Colony'],
    gmb_url: 'https://g.page/demo-dental', instagram: 'https://instagram.com/demodental',
    faq: 'Do you accept health insurance?\nYes. We give itemised bills for reimbursement and accept cashless claims from most insurers.\n\nIs parking available?\nYes, free parking is available in front of both branches.' }

  /* ── masters ── */
  const treatments: Treatment[] = DEFAULT_TREATMENTS.map((t) => ({ id: id('trt'), org_id: O, ...t, tax_rate: 0, is_active: true }))
  const tByCode = Object.fromEntries(treatments.map((t) => [t.code, t]))
  const medicines: Medicine[] = DEFAULT_MEDICINES.map((m, i) => ({ id: id('med'), org_id: O, ...(m as Omit<Medicine, 'id' | 'org_id' | 'is_active'>), is_favourite: i < 6, is_active: true }))

  const chairs: Chair[] = [
    { id: 'chr_g1', org_id: O, clinic_id: 'cln_ggn', name: 'Chair 1', color: '#D2F26B', is_active: true },
    { id: 'chr_g2', org_id: O, clinic_id: 'cln_ggn', name: 'Chair 2', color: '#8DB0E3', is_active: true },
    { id: 'chr_g3', org_id: O, clinic_id: 'cln_ggn', name: 'Ortho bay', color: '#B9A3F7', is_active: true },
    { id: 'chr_s1', org_id: O, clinic_id: 'cln_lpn', name: 'Chair 1', color: '#7FE3C3', is_active: true },
    { id: 'chr_s2', org_id: O, clinic_id: 'cln_lpn', name: 'Surgery room', color: '#E9D8A6', is_active: true },
  ]
  const types: AppointmentType[] = [
    { id: 'apt_con', org_id: O, name: 'Consultation', duration: 20, color: '#D2F26B', price: 500, is_active: true, online_bookable: true },
    { id: 'apt_cln', org_id: O, name: 'Cleaning', duration: 30, color: '#7FE3C3', price: 1500, is_active: true, online_bookable: true },
    { id: 'apt_rct', org_id: O, name: 'Root canal', duration: 60, color: '#F4848C', price: 6000, is_active: true, online_bookable: false },
    { id: 'apt_ort', org_id: O, name: 'Ortho review', duration: 20, color: '#B9A3F7', price: 1000, is_active: true, online_bookable: true },
    { id: 'apt_ext', org_id: O, name: 'Extraction', duration: 45, color: '#F59E86', price: 2500, is_active: true, online_bookable: false },
    { id: 'apt_crn', org_id: O, name: 'Crown fitting', duration: 40, color: '#E9D8A6', price: 0, is_active: true, online_bookable: false },
    { id: 'apt_emg', org_id: O, name: 'Emergency / pain', duration: 30, color: '#F2B36B', price: 700, is_active: true, online_bookable: true },
  ]
  const typeToTreatment: Record<string, string[]> = {
    apt_con: ['CON', 'XR-IOPA'], apt_cln: ['SC'], apt_rct: ['RCT-M', 'RCT-P', 'RCT-A'], apt_ort: ['ORT-R'], apt_ext: ['EXT', 'EXT-S', 'EXT-W'], apt_crn: ['CR-PFM', 'CR-ZR', 'CR-EMX'], apt_emg: ['CON', 'XR-IOPA', 'GIC', 'CMP'],
  }

  /* ── patients ── */
  const patients: Patient[] = []
  for (let i = 0; i < 96; i++) {
    const g = chance(0.5) ? 'female' : 'male'
    const first = i === 0 ? 'Aarav' : g === 'female' ? pick(FIRST_F) : pick(FIRST_M)
    const last = i === 0 ? 'Sharma' : pick(LAST)
    const created = subDays(now, between(5, 420))
    patients.push({
      id: i === 0 ? 'pat_aarav' : id('pat'), org_id: O, clinic_id: i % 3 === 2 ? 'cln_lpn' : 'cln_ggn',
      code: `DDC-${String(1001 + i)}`, first_name: first, last_name: last, gender: i === 0 ? 'male' : g,
      // patients 0 and 1 are one family sharing a phone (and one portal login)
      dob: i === 0 ? day(subDays(now, 34 * 365 + 120)) : day(subDays(now, between(6 * 365, 72 * 365))), phone: i <= 1 ? '+919899011223' : `+9198${between(10000000, 99999999)}`,
      email: chance(0.6) ? `${first}.${last}${between(1, 99)}@gmail.com`.toLowerCase() : undefined,
      city: pick(CITIES), blood_group: pick(['A+', 'B+', 'O+', 'AB+', 'O-', 'B-']),
      allergies: i === 0 ? ['Penicillin'] : chance(0.12) ? [pick(['Penicillin', 'NSAIDs', 'Latex', 'Sulfa drugs', 'Lignocaine'])] : [],
      medical_conditions: chance(0.18) ? [pick(['Diabetes', 'Hypertension', 'Thyroid', 'Asthma', 'Pregnant', 'Cardiac'])] : [],
      source: pick(SOURCES), tags: chance(0.15) ? [pick(['VIP', 'Ortho', 'Anxious', 'Senior', 'Insurance'])] : [],
      is_vip: chance(0.06), emergency_contact: chance(0.5) ? { name: `${pick(FIRST_F)} ${last}`, phone: `+9199${between(10000000, 99999999)}`, relation: pick(['Spouse', 'Parent', 'Sibling']) } : undefined,
      user_id: i <= 1 ? 'usr_patient' : null, created_at: iso(created), balance: 0,
    })
  }

  /* ── appointments (past 45 days → next 14 days) ── */
  const appointments: Appointment[] = []
  const statusFor = (start: Date): AppointmentStatus => {
    if (start < today) return chance(0.86) ? 'completed' : chance(0.6) ? 'no_show' : 'cancelled'
    if (start < now) return addMinutes(start, 60) < now ? 'completed' : chance(0.5) ? 'in_progress' : 'checked_in'
    if (startOfDay(start).getTime() === today.getTime()) return chance(0.7) ? 'confirmed' : 'scheduled'
    return chance(0.025) ? 'requested' : chance(0.6) ? 'confirmed' : 'scheduled'
  }
  let tokenCounter = 0
  for (let d = -45; d <= 14; d++) {
    const date = addDays(today, d)
    const dow = date.getDay()
    for (const clinic of clinics) {
      if (dow === 0 && clinic.id === 'cln_ggn' && d !== 0) continue
      const clinicDocs = doctors.filter((m) => !m.clinic_ids || m.clinic_ids.includes(clinic.id))
      const clinicChairs = chairs.filter((c) => c.clinic_id === clinic.id)
      const perDay = d === 0 ? (clinic.id === 'cln_ggn' ? 14 : 8) : dow === 0 ? 3 : between(4, clinic.id === 'cln_ggn' ? 11 : 7)
      if (d === 0) tokenCounter = 0
      const doctorCursor: Record<string, Date> = {}
      for (let k = 0; k < perDay; k++) {
        const doc = clinicDocs[k % clinicDocs.length]
        const type = pick(types)
        const cursor = doctorCursor[doc.id] ?? setMinutes(setHours(date, 10), pick([0, 15, 30]))
        const start = addMinutes(cursor, pick([0, 0, 15, 30, 45]))
        if (start.getHours() >= 19) continue
        const end = addMinutes(start, type.duration)
        doctorCursor[doc.id] = end
        const pat = d === 0 && k === 3 && clinic.id === 'cln_ggn' ? patients[0] : pick(patients.filter((p) => p.clinic_id === clinic.id || chance(0.1)))
        const status = statusFor(start)
        appointments.push({
          id: id('apt'), org_id: O, clinic_id: clinic.id, patient_id: pat.id, doctor_id: doc.id, chair_id: clinicChairs[k % clinicChairs.length].id,
          type_id: type.id, starts_at: iso(start), ends_at: iso(end), status, source: pick(['staff', 'staff', 'phone', 'online', 'walk_in']),
          token_no: d === 0 && ['checked_in', 'in_progress', 'completed'].includes(status) ? ++tokenCounter : null,
          notes: chance(0.2) ? pick(['Pain in lower left molar', 'Wants whitening quote', 'Follow-up after RCT', 'Braces wire poking', 'Bleeding gums']) : undefined,
          created_at: iso(subDays(start, between(0, 10))),
        })
      }
    }
  }
  // Aarav's upcoming appointment for portal demo
  appointments.push({ id: 'apt_aarav_next', org_id: O, clinic_id: 'cln_ggn', patient_id: 'pat_aarav', doctor_id: 'mem_doc1', chair_id: 'chr_g1', type_id: 'apt_crn',
    starts_at: iso(setMinutes(setHours(addDays(today, 5), 17), 30)), ends_at: iso(setMinutes(setHours(addDays(today, 5), 18), 10)), status: 'confirmed', source: 'portal', created_at: iso(subDays(now, 2)) })

  /* ── invoices & payments: 12 months history ── */
  const invoices: Invoice[] = []
  const invoice_items: InvoiceItem[] = []
  const payments: Payment[] = []
  let invNo = 2400
  const methods: PayMethod[] = ['upi', 'upi', 'upi', 'cash', 'card', 'card', 'bank']
  const makeInvoice = (pat: Patient, clinicId: string, date: Date, codes: string[], doctorId: string, paidRatio: number) => {
    const inv: Invoice = { id: id('inv'), org_id: O, clinic_id: clinicId, patient_id: pat.id, number: `INV-${++invNo}`, issued_on: day(date), due_on: day(addDays(date, 7)),
      status: 'issued', subtotal: 0, discount: 0, tax: 0, total: 0, paid: 0, balance: 0, doctor_id: doctorId, created_at: iso(date) }
    let subtotal = 0
    for (const c of codes) {
      const t = tByCode[c]; if (!t) continue
      const tooth = t.per_tooth ? pick([...ADULT_UPPER, ...ADULT_LOWER]) : null
      subtotal += t.price
      invoice_items.push({ id: id('ii'), org_id: O, invoice_id: inv.id, treatment_id: t.id, description: t.name, tooth, qty: 1, unit_price: t.price, discount: 0, tax_rate: 0, amount: t.price })
    }
    const discount = chance(0.15) ? Math.round(subtotal * 0.1) : 0
    inv.subtotal = subtotal; inv.discount = discount; inv.total = subtotal - discount
    const paid = paidRatio >= 1 ? inv.total : Math.min(inv.total, Math.round((inv.total * paidRatio) / 100) * 100)
    if (paid > 0) payments.push({ id: id('pay'), org_id: O, clinic_id: clinicId, patient_id: pat.id, invoice_id: inv.id, amount: paid, method: pick(methods), kind: 'payment', received_on: day(date), reference: chance(0.5) ? `UTR${between(100000000, 999999999)}` : undefined, created_at: iso(date) })
    inv.paid = paid; inv.balance = inv.total - paid; inv.status = inv.balance <= 0 ? 'paid' : paid > 0 ? 'partial' : 'issued'
    invoices.push(inv)
    return inv
  }
  // monthly volume with a growth trend & seasonality
  for (let m = 11; m >= 1; m--) {
    const monthStart = subMonths(startOfDay(new Date(now.getFullYear(), now.getMonth(), 1)), m)
    const count = 38 + (11 - m) * 3 + between(-4, 6)
    for (let k = 0; k < count; k++) {
      const date = addDays(monthStart, between(0, 27))
      const pat = pick(patients)
      const codes = pick([['CON', 'XR-IOPA'], ['SC'], ['RCT-M'], ['RCT-P', 'CR-PFM'], ['CMP'], ['CMP', 'CMP'], ['EXT'], ['CR-ZR'], ['ORT-R'], ['BL'], ['EXT-W'], ['IMP'], ['GIC', 'SC'], ['ORT-M']])
      makeInvoice(pat, pat.clinic_id, date, codes, pick(doctors).id, chance(0.9) ? 1 : 0.5)
    }
  }
  // current month: from completed appointments
  for (const a of appointments.filter((x) => x.status === 'completed' && new Date(x.starts_at) >= new Date(now.getFullYear(), now.getMonth(), 1))) {
    const pat = patients.find((p) => p.id === a.patient_id)!
    const codes = [pick(typeToTreatment[a.type_id ?? 'apt_con'] ?? ['CON'])]
    makeInvoice(pat, a.clinic_id, new Date(a.starts_at), codes, a.doctor_id, chance(0.82) ? 1 : chance(0.5) ? 0.5 : 0)
  }
  // Aarav: an RCT + crown invoice partially paid
  const aaravInv = makeInvoice(patients[0], 'cln_ggn', subDays(now, 9), ['XR-IOPA', 'RCT-M'], 'mem_doc1', 0.5)
  payments.push({ id: id('pay'), org_id: O, clinic_id: 'cln_ggn', patient_id: 'pat_aarav', invoice_id: null, amount: 3000, method: 'upi', kind: 'advance', received_on: day(subDays(now, 9)), notes: 'Advance for zirconia crown', created_at: iso(subDays(now, 9)) })
  void aaravInv

  // balances & last visit
  for (const p of patients) {
    p.balance = invoices.filter((i) => i.patient_id === p.id).reduce((s, i) => s + i.balance, 0)
    const past = appointments.filter((a) => a.patient_id === p.id && a.status === 'completed').map((a) => a.starts_at).sort()
    p.last_visit_at = past.at(-1) ?? null
    // soonest upcoming visit, as app.refresh_patient_visits computes it
    const next = appointments.filter((a) => a.patient_id === p.id && new Date(a.starts_at) >= now && ['requested', 'scheduled', 'confirmed', 'checked_in', 'in_progress'].includes(a.status)).map((a) => a.starts_at).sort()
    p.next_visit_at = next[0] ?? null
  }
  // recall campaigns: a few patients are due for their 6-month check-up today, and one has a birthday today
  patients.filter((p) => !p.next_visit_at && p.id !== 'pat_aarav').slice(-3).forEach((p, i) => { p.last_visit_at = iso(subDays(subMonths(now, 6), 2 + i)) })
  { const b = patients.find((p) => p.id !== 'pat_aarav' && !p.dnd_all && !p.dnd_promo); if (b?.dob) b.dob = `${b.dob.slice(0, 4)}-${day(now).slice(5)}` }

  /* ── dental chart, plans, notes, Rx ── */
  const chart_entries: ChartEntry[] = []
  const treatment_plans: TreatmentPlan[] = []
  const plan_items: PlanItem[] = []
  const clinical_notes: ClinicalNote[] = []
  const prescriptions: Prescription[] = []
  const charted = [patients[0], ...patients.slice(1, 40)]
  for (const p of charted) {
    const teeth = [...ADULT_UPPER, ...ADULT_LOWER]
    const n = p.id === 'pat_aarav' ? 0 : between(1, 6)
    for (let k = 0; k < n; k++) {
      const cond = pick(['caries', 'filling', 'filling', 'crown', 'root_canal', 'missing', 'caries', 'watch', 'sensitivity'] as const)
      chart_entries.push({ id: id('ce'), org_id: O, patient_id: p.id, tooth: pick(teeth), surfaces: cond === 'caries' || cond === 'filling' ? [pick(['O', 'M', 'D'] as const)] : [],
        condition: cond, status: cond === 'caries' ? 'planned' : 'existing', recorded_on: day(subDays(now, between(10, 200))), doctor_id: pick(doctors).id })
    }
  }
  // Aarav's detailed chart
  const ac = (tooth: number, condition: ChartEntry['condition'], status: ChartEntry['status'], surfaces: ChartEntry['surfaces'] = [], notes?: string, daysAgo = 9) =>
    chart_entries.push({ id: id('ce'), org_id: O, patient_id: 'pat_aarav', tooth, surfaces, condition, status, notes, recorded_on: day(subDays(now, daysAgo)), doctor_id: 'mem_doc1' })
  ac(36, 'root_canal', 'completed', [], 'RCT completed in 2 sittings')
  ac(36, 'crown', 'planned', [], 'Zirconia crown — shade A2')
  ac(26, 'caries', 'planned', ['O', 'D'], 'Deep occlusal-distal caries')
  ac(46, 'filling', 'existing', ['O'], 'Old amalgam', 400)
  ac(18, 'missing', 'existing', [], undefined, 600)
  ac(38, 'impacted', 'planned', [], 'Mesioangular, asymptomatic — monitor')
  ac(11, 'watch', 'existing', ['B'], 'Minor chip')

  const plan: TreatmentPlan = { id: 'tp_aarav', org_id: O, patient_id: 'pat_aarav', doctor_id: 'mem_doc1', title: 'Restore lower left & upper left', status: 'in_progress', discount: 1000, accepted_on: day(subDays(now, 12)), notes: 'Patient prefers evening appointments.' }
  treatment_plans.push(plan)
  const pi = (name: string, code: string, tooth: number | null, phase: number, status: PlanItem['status'], sort: number) => {
    const t = tByCode[code]
    plan_items.push({ id: id('pi'), org_id: O, plan_id: plan.id, treatment_id: t.id, name, tooth, surfaces: [], phase, qty: 1, price: t.price, discount: 0, status, sort })
  }
  pi('Root canal — molar', 'RCT-M', 36, 1, 'completed', 1)
  pi('Zirconia crown', 'CR-ZR', 36, 1, 'scheduled', 2)
  pi('Composite filling (OD)', 'CMP', 26, 2, 'planned', 3)
  pi('Scaling & polishing', 'SC', null, 2, 'planned', 4)
  for (const p of patients.slice(1, 16)) {
    const tp: TreatmentPlan = { id: id('tp'), org_id: O, patient_id: p.id, doctor_id: pick(doctors).id, title: pick(['Full mouth rehab', 'Ortho treatment', 'Restorative plan', 'Implant plan', 'Smile makeover']), status: pick(['proposed', 'accepted', 'in_progress', 'completed', 'declined'] as const), discount: 0, created_at: iso(subDays(now, between(3, 90))) }
    treatment_plans.push(tp)
    const codes = pick([['ORT-M', 'ORT-R'], ['IMP', 'XR-OPG'], ['RCT-M', 'CR-PFM', 'CMP'], ['BL', 'VEN', 'VEN'], ['SC', 'PER-C', 'PER-C']])
    codes.forEach((c, i) => { const t = tByCode[c]; plan_items.push({ id: id('pi'), org_id: O, plan_id: tp.id, treatment_id: t.id, name: t.name, tooth: t.per_tooth ? pick(ADULT_LOWER) : null, surfaces: [], phase: 1 + Math.floor(i / 2), qty: 1, price: t.price, discount: 0, status: tp.status === 'completed' ? 'completed' : i === 0 && tp.status === 'in_progress' ? 'completed' : 'planned', sort: i }) })
  }
  clinical_notes.push(
    { id: id('cn'), org_id: O, patient_id: 'pat_aarav', doctor_id: 'mem_doc1', kind: 'soap', subjective: 'Throbbing pain lower left back tooth for 4 days, worse at night.', objective: '36 deep caries, TTP +ve, cold test lingering. IOPA: periapical radiolucency.', assessment: 'Symptomatic irreversible pulpitis with apical periodontitis — 36', plan: 'RCT 36 followed by zirconia crown. Composite 26 OD. Scaling.', teeth: [36], created_at: iso(subDays(now, 16)) },
    { id: id('cn'), org_id: O, patient_id: 'pat_aarav', doctor_id: 'mem_doc1', kind: 'procedure', body: 'RCT 36 — 2nd sitting. Canals MB, ML, D obturated with GP + AH Plus. Post-endo GIC. Patient tolerated procedure well.', teeth: [36], created_at: iso(subDays(now, 9)) },
  )
  const med = (n: string) => medicines.find((m) => m.name === n)!
  const rxItem = (n: string) => { const m = med(n); return { medicine_id: m.id, name: `${m.name}${m.strength ? ' ' + m.strength : ''}`, dose: m.default_dose, frequency: m.default_frequency, duration: m.default_duration } }
  prescriptions.push({ id: id('rx'), org_id: O, patient_id: 'pat_aarav', doctor_id: 'mem_doc1', diagnosis: 'Irreversible pulpitis — 36', items: [rxItem('Azithral 500'), rxItem('Zerodol-SP'), rxItem('Pan 40')], advice: 'Avoid chewing on the left side until crown is placed.', follow_up_on: day(addDays(today, 5)), teeth: [36], status: 'active', created_at: iso(subDays(now, 16)) })
  for (const p of patients.slice(1, 22)) prescriptions.push({ id: id('rx'), org_id: O, patient_id: p.id, doctor_id: pick(doctors).id, diagnosis: pick(['Pericoronitis', 'Post-extraction', 'Gingivitis', 'Dentinal hypersensitivity', 'Acute pulpitis']), items: [rxItem(pick(['Amoxicillin', 'Augmentin 625', 'Metrogyl 400'])), rxItem(pick(['Dolo 650', 'Zerodol-SP', 'Ketorol DT'])), rxItem('Hexidine')], status: chance(0.3) ? 'active' : 'completed', created_at: iso(subDays(now, between(1, 120))) })

  /* ── expenses ── */
  const expenses: Expense[] = []
  const expCats: [string, number, number][] = [['Rent', 85000, 85000], ['Salaries', 140000, 155000], ['Lab bills', 22000, 45000], ['Consumables', 14000, 30000], ['Utilities', 7000, 12000], ['Marketing', 6000, 20000], ['Maintenance', 1500, 8000], ['Equipment', 0, 45000]]
  for (let m = 11; m >= 0; m--) {
    const ms = subMonths(new Date(now.getFullYear(), now.getMonth(), 1), m)
    for (const [cat, a, b] of expCats) {
      if (m === 0 && ['Salaries', 'Rent'].includes(cat) && now.getDate() < 5) continue
      if (cat === 'Equipment' && !chance(0.3)) continue
      const amount = Math.round(between(a, b) / 100) * 100
      expenses.push({ id: id('exp'), org_id: O, clinic_id: chance(0.65) ? 'cln_ggn' : 'cln_lpn', category: cat, vendor: pick(['Dentsply Sirona', 'GC India', 'Illusion Dental Lab', 'BSES', 'Google Ads', 'Landlord', 'Staff payroll', '3M ESPE']), amount, method: pick(['bank', 'upi', 'card']), spent_on: day(addDays(ms, between(0, m === 0 ? Math.max(0, now.getDate() - 1) : 27))), status: m === 0 && chance(0.3) ? 'pending' : 'paid', created_at: iso(ms) })
    }
  }

  /* ── inventory ── */
  const suppliers: Supplier[] = [
    { id: 'sup_1', org_id: O, name: 'Dentsply Sirona India', contact: 'Rakesh', phone: '+91 98110 22334', email: 'orders@dentsply.in' },
    { id: 'sup_2', org_id: O, name: 'GC India Dental', contact: 'Fatima', phone: '+91 98990 55667' },
    { id: 'sup_3', org_id: O, name: 'Medikart Supplies', contact: 'Ankit', phone: '+91 99100 77881' },
  ]
  const inv = (name: string, category: string, unit: string, stock: number, reorder: number, cost: number, sup: string, exp?: number): InventoryItem =>
    ({ id: id('itm'), org_id: O, clinic_id: chance(0.7) ? 'cln_ggn' : 'cln_lpn', name, sku: name.slice(0, 3).toUpperCase() + between(100, 999), category, unit, stock, reorder_level: reorder, cost, supplier_id: sup, expires_on: exp != null ? day(addDays(today, exp)) : null })
  const inventory_items: InventoryItem[] = [
    inv('Lignocaine 2% cartridges', 'Anaesthetics', 'box', 6, 10, 950, 'sup_3', 30), inv('Nitrile gloves (M)', 'Disposables', 'box', 22, 15, 420, 'sup_3'),
    inv('Face masks 3-ply', 'Disposables', 'box', 8, 12, 180, 'sup_3'), inv('Composite A2 syringe', 'Restorative', 'pc', 14, 8, 1450, 'sup_2', 220),
    inv('GIC Fuji IX', 'Restorative', 'kit', 3, 4, 2850, 'sup_2', 120), inv('K-files 15-40', 'Endodontic', 'pack', 18, 10, 650, 'sup_1'),
    inv('ProTaper Gold rotary', 'Endodontic', 'pack', 5, 6, 3900, 'sup_1'), inv('Gutta percha points', 'Endodontic', 'box', 11, 6, 520, 'sup_1'),
    inv('AH Plus sealer', 'Endodontic', 'kit', 2, 2, 4200, 'sup_1', 60), inv('Alginate impression', 'Prosthodontic', 'pack', 9, 5, 780, 'sup_2', 300),
    inv('Suture 3-0 silk', 'Surgical', 'box', 4, 5, 1100, 'sup_3', 25), inv('Saliva ejectors', 'Disposables', 'pack', 30, 20, 160, 'sup_3'),
    inv('Prophy paste', 'Preventive', 'jar', 7, 4, 620, 'sup_2', 180), inv('Fluoride varnish', 'Preventive', 'tube', 3, 3, 1350, 'sup_2', 14),
    inv('Autoclave pouches', 'Sterilisation', 'box', 12, 6, 540, 'sup_3'), inv('Etchant gel 37%', 'Restorative', 'syringe', 10, 6, 280, 'sup_2', 90),
  ]

  /* ── labs ── */
  const lab_orders: LabOrder[] = patients.slice(0, 12).map((p, i) => ({
    id: id('lab'), org_id: O, clinic_id: p.clinic_id, patient_id: p.id, doctor_id: pick(doctors).id, lab_name: pick(['Illusion Dental Lab', 'Dentcare', 'Smile Lab Gurgaon']),
    work_type: i === 0 ? 'Zirconia crown' : pick(['PFM crown', 'Zirconia crown', 'E-max veneer', 'Complete denture', 'Night guard', 'Clear aligner set']),
    teeth: i === 0 ? [36] : [pick(ADULT_LOWER)], shade: pick(['A1', 'A2', 'A3', 'B1']), sent_on: day(subDays(today, between(1, 12))), due_on: day(addDays(today, between(-2, 7))),
    status: i === 0 ? 'in_progress' : pick(['sent', 'in_progress', 'received', 'fitted', 'sent']), cost: pick([1800, 3500, 4200, 6500]),
  }))

  /* ── comms ── */
  const T = (key: string, name: string, channel: MessageTemplate['channel'], body: string, subject?: string): MessageTemplate => ({ id: `tpl_${key}`, org_id: O, key, name, channel, body, subject, is_active: true })
  const message_templates: MessageTemplate[] = [
    T('booked', 'Appointment confirmed', 'whatsapp', 'Hi {{patient_name}} 👋 Your appointment at {{clinic_name}} is confirmed for {{date}} at {{time}} with {{doctor_name}}. Reply C to cancel.'),
    T('reminder', 'Appointment reminder', 'whatsapp', 'Reminder: {{patient_name}}, see you {{when}} at {{time}} at {{clinic_name}}. Directions: {{map_link}}'),
    T('missed', 'Missed appointment', 'whatsapp', 'We missed you today, {{patient_name}}. Tap to rebook: {{booking_link}}'),
    T('post_op', 'Post-treatment care', 'whatsapp', 'Hi {{patient_name}}, hope you are comfortable after your {{treatment}}. Avoid hot food for 2 hours. Call us at {{clinic_phone}} if anything feels off.'),
    T('invoice', 'Invoice issued', 'email', 'Dear {{patient_name}},\n\nPlease find your invoice {{invoice_no}} for {{amount}}.\nPay online: {{payment_link}}\n\nThank you,\n{{clinic_name}}', 'Your invoice from {{clinic_name}}'),
    T('due', 'Payment due', 'sms', 'Dear {{patient_name}}, {{amount}} is pending on invoice {{invoice_no}}. Pay: {{payment_link}} – {{clinic_name}}'),
    T('birthday', 'Birthday wishes', 'whatsapp', 'Happy birthday {{patient_name}}! 🎂 Enjoy a free check-up this month at {{clinic_name}}.'),
    T('recall', '6-month recall', 'whatsapp', 'Hi {{patient_name}}, it has been 6 months since your last cleaning. Book your check-up: {{booking_link}}'),
    T('review', 'Review request', 'whatsapp', 'Thank you for visiting {{clinic_name}}, {{patient_name}}! Could you spare 30 seconds for a review? {{review_link}}'),
  ]
  const A = (name: string, trigger: Automation['trigger'], offset: number, tpl: string, channels: Automation['channels'], on = true): Automation => ({ id: id('aut'), org_id: O, name, trigger, offset_minutes: offset, template_id: `tpl_${tpl}`, channels, is_active: on })
  const automations: Automation[] = [
    A('Confirm on booking', 'appointment_booked', 0, 'booked', ['whatsapp']),
    A('Reminder — 1 day before', 'appointment_reminder', -1440, 'reminder', ['whatsapp', 'sms']),
    A('Reminder — 2 hours before', 'appointment_reminder', -120, 'reminder', ['whatsapp']),
    A('Missed appointment follow-up', 'appointment_missed', 60, 'missed', ['whatsapp']),
    A('Post-op care', 'treatment_completed', 120, 'post_op', ['whatsapp']),
    A('Review request', 'review_request', 1440, 'review', ['whatsapp']),
    A('Invoice email', 'invoice_issued', 0, 'invoice', ['email']),
    A('Payment due nudge', 'payment_due', 4320, 'due', ['sms'], false),
    A('Birthday wishes', 'birthday', 540, 'birthday', ['whatsapp']),
    A('6-month recall', 'recall_due', 0, 'recall', ['whatsapp']),
  ]
  const message_logs: MessageLog[] = appointments.filter((a) => new Date(a.starts_at) > subDays(now, 3)).slice(0, 40).map((a) => {
    const p = patients.find((x) => x.id === a.patient_id)!
    return { id: id('msg'), org_id: O, patient_id: p.id, channel: chance(0.8) ? 'whatsapp' : 'sms', to: p.phone, body: `Reminder: ${p.first_name}, see you at ${format(new Date(a.starts_at), 'h:mm a')} at Demo Dental.`, status: pick(['delivered', 'read', 'read', 'sent', 'failed']), sent_at: iso(subDays(new Date(a.starts_at), 1)) }
  })

  const consent_templates: ConsentTemplate[] = [
    { id: 'cst_decl', org_id: O, ...DEFAULT_DECLARATION, is_active: true, kind: 'declaration', is_default: true },
    { id: 'cst_rct', org_id: O, name: 'Root canal treatment consent', is_active: true, kind: 'consent', questions: [], is_default: false, body: 'I, {{patient_name}}, consent to root canal treatment on tooth {{teeth}}. The procedure, alternatives, risks (including instrument separation, post-operative pain, and the possible need for re-treatment or extraction) and costs have been explained to me by {{doctor_name}}.' },
    { id: 'cst_ext', org_id: O, name: 'Extraction consent', is_active: true, kind: 'consent', questions: [], is_default: false, body: 'I consent to the extraction of tooth {{teeth}}. I understand the risks including bleeding, swelling, dry socket, nerve injury and sinus involvement, and agree to follow post-operative instructions.' },
    { id: 'cst_imp', org_id: O, name: 'Implant surgery consent', is_active: true, kind: 'consent', questions: [], is_default: false, body: 'I consent to dental implant placement at {{teeth}}. I understand osseointegration may fail and additional procedures such as bone grafting may be needed.' },
  ]

  const audit_logs: AuditLog[] = [
    ['Priya Sharma', 'appointments', 'insert', 'Booked Aarav Sharma with Dr. Vikram Mehta'],
    ['Dr. Vikram Mehta', 'chart_entries', 'update', 'Marked 36 root canal as completed'],
    ['Rohan Gupta', 'payments', 'insert', 'Collected ₹4,000 via UPI on INV-2731'],
    ['Dr. Ananya Rao', 'org_features', 'update', 'Enabled Google review requests'],
    ['Rohan Gupta', 'expenses', 'update', 'Approved Lab bills — ₹62,400'],
    ['Priya Sharma', 'patients', 'insert', 'Registered new patient Kavya Bansal'],
    ['Dr. Sara Khan', 'treatment_plans', 'update', 'Plan "Ortho treatment" accepted by patient'],
    ['Dr. Ananya Rao', 'roles', 'update', 'Front desk can now give discounts'],
  ].map(([actor, table, action, summary], i) => ({ id: id('aud'), org_id: O, actor_name: actor, table_name: table, record_id: 'x', action: action as AuditLog['action'], summary, at: iso(subDays(now, i * 0.4)) }))

  /* ── platform (superadmin) ── */
  const otherOrgs: Organization[] = [
    ['Smile Studio', 'smilestudio', 'starter', 'active', 7], ['Pearl Dental Clinic', 'pearl', 'growth', 'active', 5], ['32 Pearls Chain', '32pearls', 'enterprise', 'active', 11],
    ['Tooth Fairy Kids Dental', 'toothfairy', 'starter', 'trial', 0.4], ['OrthoHub', 'orthohub', 'growth', 'past_due', 3], ['DentCare Plus', 'dentcare', 'starter', 'active', 2],
  ].map(([name, slug, plan, status, monthsAgo]) => ({ id: `org_${slug}`, name: name as string, slug: slug as string, portal_key: `demo-${slug}-portal-key`, plan: plan as Organization['plan'], status: status as Organization['status'], settings: DEFAULT_SETTINGS, created_at: iso(subDays(now, Number(monthsAgo) * 30)), trial_ends_at: status === 'trial' ? day(addDays(today, 9)) : null }))
  const allOrgs = [org, ...otherOrgs]
  // the demo patient's number is also registered at a second clinic → after login the portal asks which clinic to open
  clinics.push({ id: 'cln_pearl', org_id: 'org_pearl', name: 'Pearl Dental — Indirapuram', code: 'IND', city: 'Ghaziabad', address: 'B-7, Shakti Khand 2, Indirapuram, Ghaziabad 201014', phone: '+91 120 400 5566', email: 'hello@pearldental.in', color: 'violet', working_hours: wh(), is_active: true })
  patients.push({ ...patients[0], id: 'pat_aarav_pearl', org_id: 'org_pearl', clinic_id: 'cln_pearl', code: 'PRL-2001', allergies: [], medical_conditions: [], balance: 0, created_at: iso(subMonths(now, 3)), updated_at: iso(subMonths(now, 3)) })
  const price = { starter: 1499, growth: 3499, enterprise: 7999 } as const
  const subscriptions: Subscription[] = allOrgs.filter((o) => o.status !== 'trial').map((o) => ({ id: id('sub'), org_id: o.id, plan: o.plan, status: o.status === 'past_due' ? 'past_due' : 'active', amount: price[o.plan], interval: chance(0.3) ? 'year' : 'month', current_period_end: day(addDays(today, between(1, 28))) }))
  const leads: Lead[] = [
    ['Dr. Kunal Bhatia', 'Bhatia Dental', '+919811122233', 'Jaipur', 'growth', 'demo'], ['Dr. Ritu Sethi', 'Sethi Smiles', '+919822233344', 'Chandigarh', 'starter', 'new'],
    ['Dr. Abhay Rao', 'Rao Multispeciality', '+919833344455', 'Bengaluru', 'enterprise', 'contacted'], ['Dr. Neha Kapoor', 'Kapoor Dental Care', '+919844455566', 'Lucknow', 'growth', 'new'],
    ['Dr. Imran Ali', 'Ali Ortho Centre', '+919855566677', 'Hyderabad', 'growth', 'won'], ['Dr. Pooja Iyer', 'Iyer Family Dentistry', '+919866677788', 'Chennai', 'starter', 'lost'],
  ].map(([name, clinic_name, phone, city, plan, status], i) => ({ id: id('lead'), name, clinic_name, phone, city, plan: plan as Lead['plan'], status: status as Lead['status'], created_at: iso(subDays(now, i * 2 + 1)) }))

  /* ── coupons ── */
  const coupons = [
    { id: 'cpn_smile10', org_id: O, code: 'SMILE10', title: 'Thank-you offer', description: 'Not valid on crowns and implants.', kind: 'percent', value: 10, treatment_id: null,
      excluded_treatment_ids: [tByCode['CR-ZR']?.id, tByCode['CR-EMX']?.id].filter(Boolean), min_bill: 1000, valid_from: null, valid_to: day(addDays(today, 60)), max_uses: 200, uses: 7, per_patient: 1,
      patient_ids: null, allow_booking: true, attach_to_messages: true, is_active: true, created_at: iso(subDays(now, 20)) },
    { id: 'cpn_camp', org_id: O, code: 'FREECHECK', title: 'Free dental check-up camp', description: 'Consultation is free; treatment is charged as usual.', kind: 'free_service', value: 0, treatment_id: tByCode['CON']?.id,
      excluded_treatment_ids: [], min_bill: 0, valid_from: null, valid_to: day(addDays(today, 14)), max_uses: null, uses: 3, per_patient: 1,
      patient_ids: null, allow_booking: true, attach_to_messages: false, is_active: true, created_at: iso(subDays(now, 5)) },
  ]

  return {
    __meta: { seededOn: day(now), version: 11 },
    organizations: allOrgs, clinics, profiles, roles, memberships, member_pay, org_features, patients, chairs, appointment_types: types, appointments,
    treatments, medicines, chart_entries, treatment_plans, plan_items, clinical_notes, prescriptions, invoices, invoice_items, payments,
    consultant_cases: patients.slice(3, 8).map((p, i) => ({ id: `ccs_${i}`, org_id: O, clinic_id: 'cln_lpn', patient_id: p.id, consultant_id: 'mem_doc3', case_on: day(subDays(now, [1, 3, 6, 12, 20][i])),
      procedure: ['Surgical extraction (impacted 38)', 'Surgical extraction (impacted 48)', 'Biopsy', 'Implant placement 36', 'Frenectomy'][i], teeth: [[38], [48], [], [36], []][i], fee_charged: [6500, 6500, 4000, 32000, 5000][i],
      payout_mode: 'per_case', payout_rate: 3000, payout: 3000, status: (['open', 'done', 'done', 'paid', 'paid'] as const)[i], paid_on: i > 2 ? day(subDays(now, 2)) : null, notes: null, created_at: iso(subDays(now, 20)) })),
    expenses, suppliers, inventory_items, stock_movements: [], lab_orders, consent_templates, signed_consents: [], patient_documents: [],
    message_templates, automations, message_logs, audit_logs, leads, subscriptions, coupons,
  } as unknown as DB
}

export const PERSONAS = [
  { key: 'owner', label: 'Dr. Ananya Rao', role: 'Clinic owner', email: 'ananya@demo-dental.example' },
  { key: 'doc1', label: 'Dr. Vikram Mehta', role: 'Doctor', email: 'vikram@demo-dental.example' },
  { key: 'recep', label: 'Priya Sharma', role: 'Front desk', email: 'frontdesk@demo-dental.example' },
  { key: 'acc', label: 'Rohan Gupta', role: 'Accounts', email: 'accounts@demo-dental.example' },
  { key: 'asst', label: 'Meena Joshi', role: 'Dental assistant', email: 'assist@demo-dental.example' },
  { key: 'patient', label: 'Aarav Sharma', role: 'Patient portal', email: 'aarav.sharma@gmail.com' },
  { key: 'super', label: 'DentoSys HQ', role: 'Super admin', email: 'hq@dentosys.in' },
]
