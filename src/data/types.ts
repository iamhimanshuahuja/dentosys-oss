/* ─────────────────────────────────────────────────────────────────────────────
   DentoSys domain model.
   These types are backend-agnostic. Table names match supabase/migrations so the
   Supabase adapter maps 1:1, and any other adapter (REST, Firebase, Prisma API…)
   only has to honour the same shapes.
   ──────────────────────────────────────────────────────────────────────────── */

export type ID = string
export type ISODate = string      // yyyy-mm-dd
export type ISODateTime = string  // full ISO timestamp

export interface Row { id: ID; created_at?: ISODateTime; updated_at?: ISODateTime }
export interface OrgRow extends Row { org_id: ID }

/* ── Tenancy ─────────────────────────────────────────────────────────────── */
export type PlanKey = 'starter' | 'growth' | 'enterprise'
export type OrgStatus = 'trial' | 'active' | 'past_due' | 'suspended' | 'cancelled'

export interface Organization extends Row {
  name: string
  slug: string
  plan: PlanKey
  status: OrgStatus
  trial_ends_at?: ISODate | null
  settings: OrgSettings
  logo_url?: string | null
  owner_id?: ID | null
  /** opaque key for the clinic-specific patient login link /p/<portal_key> (migration 0018) */
  portal_key?: string
}

export interface OrgSettings {
  currency: string            // "INR"
  locale: string              // "en-IN"
  timezone: string            // "Asia/Kolkata"
  tooth_numbering: 'fdi' | 'universal'
  invoice_prefix: string      // "INV-"
  patient_prefix: string      // "P-"
  default_tax_rate: number    // %
  gstin?: string
  brand: { accent: AccentKey; theme: 'dark' | 'light' | 'system' }
  week_starts_on: 0 | 1
  slot_minutes: number
  /** A4 print layout for prescriptions & invoices */
  print?: PrintSettings
  /** Public URL of the app, used in WhatsApp links (defaults to the current site) */
  app_url?: string
  [k: string]: unknown
}

export interface PrintSettings {
  /** full = we print the letterhead; preprinted = leave space for your printed pad */
  mode: 'full' | 'preprinted'
  /** Name printed big on the letterhead (defaults to the organisation name) */
  title?: string
  top_mm: number
  bottom_mm: number
  tagline?: string
  /** Shown in the coloured band under the header, e.g. "Appointments: 98110 00000 | www.clinic.in" */
  contact_band?: string
  /** Footer lines, e.g. timings */
  footer?: string
  color?: string
  show_signature: boolean
  /** Bilingual timing / frequency on prescriptions */
  rx_language: 'en' | 'en_hi'
  show_medico_legal: boolean
  /** Faint background image (e.g. the full logo) behind the page */
  watermark_url?: string | null
  /** 0.02 – 0.25 */
  watermark_opacity?: number
  /** where the watermark shows */
  watermark_on?: 'both' | 'rx' | 'invoice'
}

export type AccentKey = 'lime' | 'mint' | 'sky' | 'coral' | 'violet' | 'cream'

export interface Clinic extends OrgRow {
  name: string
  code: string
  city?: string
  address?: string
  phone?: string
  email?: string
  color?: string
  working_hours: WorkingHours
  is_active: boolean
  /** area / sector / colony shown on the clinic website (0031) */
  locality?: string | null
  pincode?: string | null
  state?: string | null
  /** Google Maps link to the branch */
  map_url?: string | null
}
export type WorkingHours = Record<'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun', { open: boolean; from: string; to: string }>

export interface Profile extends Row {
  full_name: string
  email?: string
  phone?: string
  avatar_url?: string | null
  is_superadmin?: boolean
}

export interface Role extends OrgRow {
  key: string
  name: string
  description?: string
  permissions: string[]
  is_system: boolean
  color?: string
}

export interface Membership extends OrgRow {
  user_id: ID
  role_id: ID
  clinic_ids: ID[] | null        // null = all clinics
  title?: string                 // "Orthodontist", "Front desk"
  specialization?: string
  registration_no?: string
  /** shows on the calendar / can be assigned appointments */
  is_clinician: boolean
  /** visiting consultant (endodontist, oral surgeon, orthodontist on call), paid per case */
  is_visiting?: boolean
  color?: string
  is_active: boolean
  /** "BDS, MDS (Prosthodontics)" — printed under the doctor's name */
  qualifications?: string
  /** PNG data URL of the doctor's signature, printed on Rx & invoices */
  signature_url?: string | null
  // denormalised for convenience in lists
  full_name?: string
  email?: string
  phone?: string
}

/** Pay details, kept off memberships so only staff.manage / expenses.manage / revenue.view / reports.financial (and the member) can read them (0025). */
/** Blocked time on the calendar (lunch, leave, surgery). clinic_id null = every branch, doctor_id null = every doctor. Migration 0026. */
export interface TimeBlock extends OrgRow { clinic_id?: ID | null; doctor_id?: ID | null; starts_at: ISODateTime; ends_at: ISODateTime; reason: string; created_by?: ID | null }

export interface MemberPay extends OrgRow {
  member_id: ID
  /** monthly salary, paid as an expense */
  salary?: number | null
  commission_pct: number
  /** visiting consultants: % of the fee charged, or a fixed fee per case (migration 0029) */
  payout_mode?: 'percent' | 'per_case'
  per_case_fee?: number | null
}

export interface OrgFeature extends OrgRow {
  feature_key: string
  enabled: boolean
  config: Record<string, unknown>
}

/* ── Patients ─────────────────────────────────────────────────────────────── */
export interface Patient extends OrgRow {
  clinic_id: ID
  code: string
  first_name: string
  last_name?: string
  gender?: 'male' | 'female' | 'other'
  dob?: ISODate | null
  phone: string
  email?: string
  address?: string
  city?: string
  blood_group?: string
  allergies: string[]
  medical_conditions: string[]
  medications?: string
  emergency_contact?: { name?: string; phone?: string; relation?: string }
  family_id?: ID | null
  source?: string
  tags: string[]
  notes?: string
  is_vip?: boolean
  user_id?: ID | null
  balance?: number
  last_visit_at?: ISODateTime | null
  /** soonest upcoming appointment (maintained by app.refresh_patient_visits, migration 0014) */
  next_visit_at?: ISODateTime | null
  /** do not disturb: no messages of any kind (migration 0015) */
  dnd_all?: boolean
  /** do not disturb: no promotional messages (campaigns, coupons, review requests) */
  dnd_promo?: boolean
}

export interface PatientDocument extends OrgRow {
  patient_id: ID
  kind: 'xray' | 'photo' | 'consent' | 'report' | 'other'
  name: string
  url: string
  notes?: string
}

/* ── Scheduling ───────────────────────────────────────────────────────────── */
export interface Chair extends OrgRow { clinic_id: ID; name: string; color?: string; is_active: boolean }
export interface AppointmentType extends OrgRow { name: string; duration: number; color: string; price?: number; is_active: boolean; online_bookable: boolean }

export type AppointmentStatus =
  | 'requested' | 'scheduled' | 'confirmed' | 'checked_in' | 'in_progress' | 'completed' | 'cancelled' | 'no_show'

export interface Appointment extends OrgRow {
  clinic_id: ID
  patient_id: ID
  doctor_id: ID          // membership id
  chair_id?: ID | null
  type_id?: ID | null
  starts_at: ISODateTime
  ends_at: ISODateTime
  status: AppointmentStatus
  source: 'staff' | 'online' | 'walk_in' | 'phone' | 'portal'
  token_no?: number | null
  notes?: string
  cancel_reason?: string
  /** coupon the patient entered while booking online (applied on the bill) */
  coupon_code?: string | null
  plan_item_id?: ID | null
  confirm_token?: string
  confirmed_at?: ISODateTime | null
  reminded_at?: ISODateTime | null
}

/* ── Clinical ─────────────────────────────────────────────────────────────── */
export type ToothCondition =
  | 'healthy' | 'caries' | 'filling' | 'crown' | 'root_canal' | 'missing' | 'implant' | 'bridge'
  | 'veneer' | 'extraction' | 'fracture' | 'mobility' | 'sensitivity' | 'impacted' | 'watch'
export type Surface = 'M' | 'O' | 'D' | 'B' | 'L'

export interface ChartEntry extends OrgRow {
  patient_id: ID
  tooth: number                 // FDI number (11..48, 51..85)
  surfaces: Surface[]
  condition: ToothCondition
  status: 'existing' | 'planned' | 'in_progress' | 'completed'
  notes?: string
  doctor_id?: ID | null
  recorded_on: ISODate
}

export interface Treatment extends OrgRow {
  code: string
  name: string
  category: string
  price: number
  duration: number
  tax_rate: number
  per_tooth: boolean
  is_active: boolean
}

export type PlanStatus = 'draft' | 'proposed' | 'accepted' | 'in_progress' | 'completed' | 'declined'
export interface TreatmentPlan extends OrgRow {
  patient_id: ID
  doctor_id?: ID | null
  title: string
  status: PlanStatus
  notes?: string
  discount: number
  accepted_on?: ISODate | null
  /** plans with the same option_group are alternatives shown side by side (migration 0029) */
  option_group?: ID | null
  option_label?: string | null
  chosen_at?: ISODateTime | null
  /** PNG data URL of the patient's signature on the chosen option */
  chosen_signature?: string | null
  chosen_by?: string | null
}
export interface PlanItem extends OrgRow {
  plan_id: ID
  treatment_id?: ID | null
  name: string
  tooth?: number | null
  surfaces?: Surface[]
  phase: number
  qty: number
  price: number
  discount: number
  status: 'planned' | 'scheduled' | 'in_progress' | 'completed' | 'cancelled'
  appointment_id?: ID | null
  sort: number
}

export interface ClinicalNote extends OrgRow {
  patient_id: ID
  appointment_id?: ID | null
  doctor_id?: ID | null
  kind: 'soap' | 'free' | 'procedure'
  subjective?: string
  objective?: string
  assessment?: string
  plan?: string
  body?: string
  teeth?: number[]
  /** procedure template key (src/config/procedures.ts) and its structured answers (migration 0029) */
  template?: string | null
  fields?: Record<string, string>
}

export interface Medicine extends OrgRow {
  name: string
  generic?: string
  form: 'tablet' | 'capsule' | 'syrup' | 'gel' | 'mouthwash' | 'injection' | 'ointment' | 'drops' | 'other'
  strength?: string
  default_dose?: string
  default_frequency?: string
  default_duration?: string
  instructions?: string
  contraindications?: string[]
  is_favourite?: boolean
  is_active: boolean
}

export interface RxItem { medicine_id?: ID; name: string; composition?: string; dose?: string; frequency?: string; duration?: string; timing?: string; instructions?: string }
export interface Prescription extends OrgRow {
  patient_id: ID
  doctor_id?: ID | null
  appointment_id?: ID | null
  clinic_id?: ID | null
  complaints?: string
  diagnosis?: string
  items: RxItem[]
  share_token?: string
  advice?: string
  follow_up_on?: ISODate | null
  teeth?: number[]
  status: 'active' | 'completed' | 'cancelled'
}

export interface LabOrder extends OrgRow {
  clinic_id: ID
  patient_id: ID
  doctor_id?: ID | null
  lab_name: string
  work_type: string
  teeth?: number[]
  shade?: string
  sent_on: ISODate
  due_on?: ISODate | null
  received_on?: ISODate | null
  status: 'draft' | 'sent' | 'in_progress' | 'received' | 'fitted' | 'remake'
  cost?: number
  notes?: string
  /** resized JPEG data URL of the shade photo (migration 0029) */
  shade_photo?: string | null
  trial_1_on?: ISODate | null
  trial_2_on?: ISODate | null
  trial_notes?: string | null
  remake_reason?: string | null
  bill_no?: string | null
  bill_amount?: number | null
  bill_on?: ISODate | null
}

/* ── Migration 0029: Rx templates, consultants, perio, ortho, privacy ───────── */
export interface RxTemplate extends OrgRow { name: string; procedure?: string | null; diagnosis?: string | null; items: RxItem[]; advice?: string | null; follow_up_days?: number | null; is_active: boolean }
export interface ConsultantCase extends OrgRow {
  clinic_id?: ID | null
  patient_id: ID
  consultant_id: ID
  appointment_id?: ID | null
  invoice_id?: ID | null
  case_on: ISODate
  procedure: string
  teeth: number[]
  fee_charged: number
  payout_mode: 'percent' | 'per_case'
  payout_rate: number
  payout: number
  status: 'open' | 'done' | 'paid' | 'cancelled'
  paid_on?: ISODate | null
  expense_id?: ID | null
  notes?: string | null
}
/** One tooth on the perio chart. Six sites: buccal distal/mid/mesial, then lingual distal/mid/mesial. */
export interface PerioTooth { pd?: (number | null)[]; rec?: (number | null)[]; bop?: boolean[]; mob?: number; fur?: number; missing?: boolean }
export interface PerioChart extends OrgRow { patient_id: ID; doctor_id?: ID | null; charted_on: ISODate; data: Record<string, PerioTooth>; notes?: string | null }
export interface OrthoCase extends OrgRow {
  clinic_id?: ID | null
  patient_id: ID
  doctor_id?: ID | null
  appliance: 'metal' | 'ceramic' | 'self_ligating' | 'lingual' | 'aligners' | 'removable' | 'other'
  started_on: ISODate
  est_months?: number | null
  total_stages?: number | null
  current_stage: number
  visit_fee: number
  package_fee?: number | null
  status: 'active' | 'retention' | 'completed' | 'stopped'
  notes?: string | null
}
export interface OrthoVisit extends OrgRow { case_id: ID; patient_id: ID; doctor_id?: ID | null; visit_on: ISODate; stage?: number | null; work?: string | null; notes?: string | null; fee: number; invoice_id?: ID | null; next_on?: ISODate | null }
export type ConsentPurpose = 'treatment' | 'reminders' | 'offers'
export interface PrivacyConsent extends OrgRow { patient_id: ID; action: 'given' | 'withdrawn'; purposes: ConsentPurpose[]; channel: 'clinic' | 'online' | 'portal'; notice_version?: string | null; recorded_by?: ID | null; recorded_by_name?: string | null; at: ISODateTime }
export interface DataRequest extends OrgRow {
  patient_id?: ID | null
  patient_name?: string | null
  kind: 'access' | 'correct' | 'erase' | 'withdraw' | 'grievance'
  details?: string | null
  source: 'clinic' | 'portal' | 'email' | 'phone'
  status: 'open' | 'in_progress' | 'done' | 'rejected'
  due_on: ISODate
  response?: string | null
  resolved_at?: ISODateTime | null
}
export interface PrivacyIncident extends OrgRow {
  title: string
  detected_at: ISODateTime
  description?: string | null
  data_affected?: string | null
  people_affected?: number | null
  severity: 'low' | 'medium' | 'high'
  status: 'open' | 'contained' | 'reported' | 'closed'
  steps: Record<string, boolean>
  board_notified_at?: ISODateTime | null
  patients_notified_at?: ISODateTime | null
  closed_at?: ISODateTime | null
}

/** A declaration question. `yesno_detail` = Yes/No plus details; `text` = free answer. */
export interface DeclarationQuestion { id: string; en: string; hi?: string; type: 'yesno_detail' | 'text' }
export interface ConsentTemplate extends OrgRow { name: string; body: string; is_active: boolean; kind: 'consent' | 'declaration'; questions: DeclarationQuestion[]; is_default: boolean }
export interface SignedConsent extends OrgRow {
  patient_id: ID; template_id: ID; name: string; body: string; signature?: string | null; signed_at: ISODateTime
  /** declaration answers by question id (migration 0011) */
  answers: Record<string, string>; source: 'manual' | 'checkin' | 'booking' | 'portal'; appointment_id?: ID | null; agreed: boolean; filled_by?: string | null
}

/* ── Billing ──────────────────────────────────────────────────────────────── */
export type InvoiceStatus = 'draft' | 'issued' | 'partial' | 'paid' | 'void'
export interface Invoice extends OrgRow {
  clinic_id: ID
  patient_id: ID
  number: string
  issued_on: ISODate
  due_on?: ISODate | null
  status: InvoiceStatus
  subtotal: number
  discount: number
  tax: number
  total: number
  paid: number
  balance: number
  /** extra discount entered as a percent (discount holds the amount) */
  discount_pct?: number | null
  coupon_id?: ID | null
  coupon_code?: string | null
  notes?: string
  plan_id?: ID | null
  doctor_id?: ID | null
  share_token?: string
  /** Online payment link for the current balance (migration 0027); cleared when it is paid */
  pay_link?: string | null
  pay_link_id?: string | null
  pay_link_amount?: number | null
  pay_link_at?: ISODateTime | null
  /** Owner soft-delete (migration 0021). Deleted rows are hidden everywhere; the audit log keeps the snapshot. */
  deleted_at?: ISODateTime | null
  deleted_by?: ID | null
  delete_reason?: string | null
}
export interface InvoiceItem extends OrgRow {
  invoice_id: ID
  treatment_id?: ID | null
  description: string
  tooth?: number | null
  qty: number
  unit_price: number
  discount: number
  tax_rate: number
  amount: number
  /** the treatment-plan item this line bills; one live invoice per plan item (0025) */
  plan_item_id?: ID | null
}
export type PayMethod = 'cash' | 'upi' | 'card' | 'bank' | 'cheque' | 'wallet' | 'insurance' | 'online'
export interface Payment extends OrgRow {
  clinic_id: ID
  patient_id: ID
  invoice_id?: ID | null
  amount: number
  method: PayMethod
  kind: 'payment' | 'advance' | 'refund'
  reference?: string
  received_on: ISODate
  deleted_at?: ISODateTime | null
  deleted_by?: ID | null
  delete_reason?: string | null
  received_by?: ID | null
  notes?: string
}

export interface Expense extends OrgRow {
  clinic_id: ID
  category: string
  vendor?: string
  supplier_id?: ID | null
  bill_no?: string | null
  due_on?: ISODate | null
  vendor_payment_id?: ID | null
  /** salary expenses */
  member_id?: ID | null
  period?: string | null
  description?: string
  amount: number
  method: PayMethod
  spent_on: ISODate
  status: 'pending' | 'approved' | 'paid' | 'rejected'
  receipt_url?: string
  approved_by?: ID | null
}

/* ── Inventory ────────────────────────────────────────────────────────────── */
export interface Supplier extends OrgRow { name: string; contact?: string; phone?: string; email?: string; gstin?: string; category?: string | null }
/** One payment to a vendor that can settle several bills (expenses with vendor_payment_id). */
export interface VendorPayment extends OrgRow { clinic_id?: ID | null; supplier_id: ID; amount: number; paid_on: ISODate; method: PayMethod; reference?: string | null; note?: string | null }
export interface FollowUp extends OrgRow {
  clinic_id?: ID | null; patient_id: ID; prescription_id?: ID | null; due_on: ISODate; send_at: ISODateTime; message: string; include_dues: boolean
  status: 'scheduled' | 'sent' | 'failed' | 'cancelled'; sent_at?: ISODateTime | null; message_log_id?: ID | null; error?: string | null; created_by?: ID | null
}
export interface Coupon extends OrgRow {
  code: string; title: string; description?: string | null; kind: 'percent' | 'amount' | 'free_service'; value: number
  treatment_id?: ID | null; excluded_treatment_ids: ID[]; min_bill: number; valid_from?: ISODate | null; valid_to?: ISODate | null
  max_uses?: number | null; uses: number; per_patient: number; patient_ids?: ID[] | null; allow_booking: boolean; attach_to_messages: boolean; is_active: boolean
}
export interface CouponRedemption extends OrgRow { coupon_id: ID; patient_id?: ID | null; invoice_id?: ID | null; amount: number }
export interface Attendance extends OrgRow { member_id: ID; day: ISODate; status: 'present' | 'absent' | 'half_day' | 'leave' | 'holiday'; in_time?: string | null; out_time?: string | null; note?: string | null; marked_by?: ID | null }
/** DentoSys-wide settings (super admin). id 'messaging' = the HQ sender for lead messages. */
export interface PlatformSetting extends Row { value: Record<string, unknown> }
export interface LeadMessage extends Row { lead_id?: ID | null; to: string; body: string; status: 'queued' | 'sent' | 'delivered' | 'failed'; provider_id?: string | null; error?: string | null; sent_by?: ID | null }
export interface InventoryItem extends OrgRow {
  clinic_id: ID
  name: string
  sku?: string
  category: string
  unit: string
  stock: number
  reorder_level: number
  cost: number
  supplier_id?: ID | null
  expires_on?: ISODate | null
}
export interface StockMovement extends OrgRow { item_id: ID; qty: number; kind: 'in' | 'out' | 'adjust'; note?: string; moved_on: ISODate }

/* ── Communication ────────────────────────────────────────────────────────── */
export type Channel = 'whatsapp' | 'sms' | 'email'
export interface MessageTemplate extends OrgRow { key: string; name: string; channel: Channel; subject?: string; body: string; is_active: boolean }
export type AutomationTrigger =
  | 'appointment_booked' | 'appointment_reminder' | 'appointment_missed' | 'treatment_completed'
  | 'invoice_issued' | 'payment_due' | 'birthday' | 'recall_due' | 'review_request'
export interface Automation extends OrgRow {
  name: string
  trigger: AutomationTrigger
  offset_minutes: number
  template_id: ID
  channels: Channel[]
  is_active: boolean
}
export interface MessageLog extends OrgRow {
  patient_id?: ID | null
  channel: Channel
  to: string
  body: string
  status: 'queued' | 'sent' | 'delivered' | 'read' | 'failed' | 'opted_out'
  sent_at: ISODateTime
  automation_id?: ID | null
  /** File name only. Attachments are never stored (migration 0023). */
  attachment_name?: string | null
  ref?: string | null
  kind?: string | null
  provider_id?: string | null
  error?: string | null
}

export interface Notification extends OrgRow { clinic_id?: ID | null; member_id?: ID | null; kind: string; title: string; body?: string; link?: string; read_at?: ISODateTime | null }
export interface MessagingConfig { enabled: boolean; preset?: string; url: string; method: 'POST' | 'GET'; headers: string; body: string; country_code: string; app_url: string }
export interface Integration extends OrgRow { kind: 'messaging'; config: Partial<MessagingConfig> & Record<string, unknown> }

/* ── Platform ─────────────────────────────────────────────────────────────── */
export interface AuditLog extends OrgRow { actor_id?: ID | null; actor_name?: string | null; table_name: string; record_id: ID; action: 'insert' | 'update' | 'delete' | 'soft_delete'; summary?: string; diff?: Record<string, unknown> | null; before?: Record<string, unknown> | null; at: ISODateTime }
export interface Lead extends Row { name: string; clinic_name?: string; phone: string; email?: string; city?: string; plan?: PlanKey; message?: string; source?: string; utm?: string; notes?: string; follow_up_on?: ISODate | null; org_id?: ID | null; status: 'new' | 'contacted' | 'demo' | 'trial' | 'won' | 'lost' }
/* ── AI assistant (migration 0007) ───────────────────────────────────────── */
/** One shared daily allowance per organisation: trial 3 · starter 5 · growth 10 · enterprise 30. */
export interface AiUsage extends OrgRow { user_id?: ID | null; kind: 'chat' | 'summary'; ref?: string | null; day: ISODate }
export interface AiBrief { headline: string; alerts: string[]; last_visit: string; done_so_far: string[]; medicines: string[]; next_in_plan: string[]; today: string[]; money: string }
export interface AiSummary extends OrgRow { patient_id: ID; summary: AiBrief; model?: string | null; created_by?: ID | null }
/** Ask AI / brief history for super admin review; kept 30 days (migration 0009). */
export interface AiChatLog extends OrgRow {
  clinic_id?: ID | null; user_id?: ID | null; member_name?: string | null
  kind: 'chat' | 'summary'; status: 'answered' | 'off_topic' | 'error' | 'limit'
  question?: string | null; answer?: string | null; patient_id?: ID | null; patient_codes: string[]; model?: string | null; ms?: number | null
}
export interface AiQuota { limit: number; used: number; left: number; plan?: PlanKey; status?: OrgStatus }

export interface Subscription extends OrgRow { plan: PlanKey; status: 'active' | 'trialing' | 'past_due' | 'cancelled'; amount: number; interval: 'month' | 'year'; current_period_end: ISODate }

/* Table name → row type. Single source of truth used by the data layer. */
export interface Tables {
  organizations: Organization
  clinics: Clinic
  profiles: Profile
  roles: Role
  memberships: Membership
  member_pay: MemberPay
  time_blocks: TimeBlock
  org_features: OrgFeature
  patients: Patient
  patient_documents: PatientDocument
  chairs: Chair
  appointment_types: AppointmentType
  appointments: Appointment
  chart_entries: ChartEntry
  treatments: Treatment
  treatment_plans: TreatmentPlan
  plan_items: PlanItem
  clinical_notes: ClinicalNote
  medicines: Medicine
  prescriptions: Prescription
  lab_orders: LabOrder
  consent_templates: ConsentTemplate
  signed_consents: SignedConsent
  invoices: Invoice
  invoice_items: InvoiceItem
  payments: Payment
  expenses: Expense
  suppliers: Supplier
  inventory_items: InventoryItem
  stock_movements: StockMovement
  message_templates: MessageTemplate
  automations: Automation
  message_logs: MessageLog
  audit_logs: AuditLog
  leads: Lead
  subscriptions: Subscription
  notifications: Notification
  integrations: Integration
  ai_usage: AiUsage
  ai_summaries: AiSummary
  ai_chat_logs: AiChatLog
  follow_ups: FollowUp
  coupons: Coupon
  coupon_redemptions: CouponRedemption
  vendor_payments: VendorPayment
  attendance: Attendance
  platform_settings: PlatformSetting
  lead_messages: LeadMessage
  rx_templates: RxTemplate
  consultant_cases: ConsultantCase
  perio_charts: PerioChart
  ortho_cases: OrthoCase
  ortho_visits: OrthoVisit
  privacy_consents: PrivacyConsent
  data_requests: DataRequest
  privacy_incidents: PrivacyIncident
}
export type TableName = keyof Tables
