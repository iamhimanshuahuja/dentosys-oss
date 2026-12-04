/* ─────────────────────────────────────────────────────────────────────────────
   Feature registry. Every module/capability is a feature that can be switched on/off
   per organisation (Settings → Features) and carries its own config schema, which
   renders as a settings form automatically. Plans decide which features are
   available; org_features rows store the clinic's choices.
   ──────────────────────────────────────────────────────────────────────────── */
import type { FieldDef } from './fields'
import { opts } from './fields'
import type { PlanKey } from '@/data/types'

export interface FeatureDef {
  key: string
  name: string
  description: string
  category: 'Core' | 'Scheduling' | 'Clinical' | 'Billing' | 'Operations' | 'Growth' | 'Patient experience'
  /** cannot be switched off */
  core?: boolean
  /** only DentoSys HQ (super admin) can switch it on or off for a clinic; enforced by app.guard_hq_features (0028) */
  hqOnly?: boolean
  defaultOn: boolean
  minPlan: PlanKey
  requires?: string[]
  config?: FieldDef[]
}

export const FEATURES: FeatureDef[] = [
  /* Core */
  { key: 'patients', name: 'Patients', description: 'Patient records, families, tags and timeline.', category: 'Core', core: true, defaultOn: true, minPlan: 'starter',
    config: [
      { key: 'require_email', label: 'Email is mandatory', type: 'toggle', default: false },
      { key: 'family_linking', label: 'Link family members by phone', type: 'toggle', default: true },
      { key: 'sources', label: 'Referral sources', type: 'tags', default: ['Walk-in', 'Google', 'Instagram', 'Referral', 'Practo', 'Website'] },
      { key: 'tags', label: 'Patient tags', type: 'tags', default: ['VIP', 'Ortho', 'Anxious', 'Senior', 'Insurance'] },
    ] },
  { key: 'appointments', name: 'Appointments & calendar', description: 'Multi-doctor, multi-chair calendar with drag & drop.', category: 'Scheduling', core: true, defaultOn: true, minPlan: 'starter',
    config: [
      { key: 'slot_minutes', label: 'Calendar slot (minutes)', type: 'select', options: opts(['10', '10 min'], ['15', '15 min'], ['20', '20 min'], ['30', '30 min']), default: '15' },
      { key: 'day_start', label: 'Calendar starts', type: 'time', default: '09:00' },
      { key: 'day_end', label: 'Calendar ends', type: 'time', default: '20:00' },
      { key: 'allow_overlap', label: 'Allow double-booking a doctor', type: 'toggle', default: false },
      { key: 'use_chairs', label: 'Schedule by chair / operatory', type: 'toggle', default: true },
    ] },
  { key: 'queue', name: 'Walk-in queue & tokens', description: 'Token numbers, check-in and a waiting-room display.', category: 'Scheduling', defaultOn: true, minPlan: 'starter', requires: ['appointments'],
    config: [
      { key: 'token_prefix', label: 'Token prefix', type: 'text', default: 'A' },
      { key: 'reset_daily', label: 'Reset tokens every day', type: 'toggle', default: true },
      { key: 'whatsapp_token', label: 'Send the token number on WhatsApp at check-in', type: 'toggle', default: true },
      { key: 'self_checkin', label: 'Patients can check in by scanning a QR at reception', type: 'toggle', default: true },
      { key: 'display_message', label: 'Waiting-room message', type: 'textarea', default: 'Thank you for your patience. The doctor will see you shortly.' },
    ] },
  { key: 'online_booking', name: 'Online booking page', description: 'Public booking link & QR code for your clinic.', category: 'Patient experience', defaultOn: true, minPlan: 'starter', requires: ['appointments'],
    config: [
      { key: 'require_approval', label: 'Staff must approve online requests', type: 'toggle', default: true },
      { key: 'lead_hours', label: 'Minimum notice (hours)', type: 'number', min: 0, default: 2 },
      { key: 'days_ahead', label: 'Bookable days ahead', type: 'number', min: 1, default: 30 },
      { key: 'headline', label: 'Booking page headline', type: 'text', default: 'Book your visit in under a minute' },
    ] },
  { key: 'clinic_page', name: 'Clinic website (Google)', description: 'A fast public page for your clinic at dentosys.in/clinic/<your-link> that Google can show when people search for a dentist in your area: timings, map, doctors, treatments and online booking.', category: 'Growth', defaultOn: true, minPlan: 'starter',
    config: [
      { key: 'published', label: 'Show my page on the internet', type: 'toggle', default: false, help: 'Google can only find the page once it is on.' },
      { key: 'headline', label: 'One-line headline', type: 'text', placeholder: 'Gentle, painless dental care in Sector 21', span: 2 },
      { key: 'about', label: 'About the clinic', type: 'textarea', placeholder: 'Who you are, what you are known for, since when, which areas you serve. Write it in your own words; Google prefers original text.', help: 'Aim for 3 to 6 sentences (300+ characters). Leave a blank line between paragraphs.' },
      { key: 'services', label: 'Treatments you offer', type: 'tags', default: ['Root canal treatment', 'Dental implants', 'Braces and clear aligners', 'Teeth cleaning and scaling', 'Tooth-coloured fillings', 'Crowns and bridges', 'Tooth extraction and wisdom teeth', 'Teeth whitening', 'Kids dentistry', 'Dentures'], help: 'Use the words patients search for, e.g. "Root canal treatment", "Dental implants".' },
      { key: 'areas', label: 'Areas you serve', type: 'tags', placeholder: 'Sector 21, Palam Vihar, Lajpat Nagar…', help: 'Nearby sectors, colonies and towns your patients come from.' },
      { key: 'languages', label: 'Languages spoken', type: 'tags', default: ['English', 'Hindi'] },
      { key: 'established', label: 'Year the clinic started', type: 'number', min: 1950, max: 2100 },
      { key: 'fee_from', label: 'Consultation fee from (₹)', type: 'number', min: 0, help: 'Optional. Shown as "Consultation from ₹…".' },
      { key: 'emergency', label: 'We see dental emergencies', type: 'toggle', default: false },
      { key: 'gmb_url', label: 'Google Business Profile link', type: 'text', placeholder: 'https://maps.app.goo.gl/… or https://g.page/…', span: 2, help: 'Links your page to your Google listing.' },
      { key: 'instagram', label: 'Instagram', type: 'text', placeholder: 'https://instagram.com/…' },
      { key: 'facebook', label: 'Facebook', type: 'text', placeholder: 'https://facebook.com/…' },
      { key: 'youtube', label: 'YouTube', type: 'text', placeholder: 'https://youtube.com/@…' },
      { key: 'faq', label: 'Questions patients ask', type: 'textarea', placeholder: 'Do you accept insurance?\nYes, we accept cashless claims from most insurers.\n\nIs parking available?\nYes, free parking in front of the clinic.', help: 'Question on one line, the answer below it, a blank line between questions. Timings, address and booking questions are added for you.' },
    ] },

  /* Clinical */
  { key: 'dental_chart', name: 'Dental chart', description: 'Odontogram with surfaces, conditions and history.', category: 'Clinical', core: true, defaultOn: true, minPlan: 'starter',
    config: [
      { key: 'show_primary', label: 'Show primary (child) teeth toggle', type: 'toggle', default: true },
      { key: 'surfaces', label: 'Surface-level charting', type: 'toggle', default: true },
    ] },
  { key: 'treatment_plans', name: 'Treatment plans & estimates', description: 'Phased plans, estimates and patient approval.', category: 'Clinical', defaultOn: true, minPlan: 'starter',
    config: [
      { key: 'estimate_validity_days', label: 'Estimate valid for (days)', type: 'number', default: 30 },
      { key: 'estimate_footer', label: 'Estimate footer note', type: 'textarea', default: 'Estimates are indicative and may change based on clinical findings.' },
    ] },
  { key: 'clinical_notes', name: 'Clinical notes', description: 'SOAP and procedure notes with templates.', category: 'Clinical', defaultOn: true, minPlan: 'starter',
    config: [{ key: 'quick_phrases', label: 'Quick phrases', type: 'tags', default: ['Patient tolerated procedure well', 'Post-op instructions given', 'LA: 2% lignocaine with adrenaline', 'Review in 1 week'] }] },
  { key: 'prescriptions', name: 'Prescriptions', description: 'Branded Rx with medicine master and allergy alerts.', category: 'Clinical', defaultOn: true, minPlan: 'starter',
    config: [
      { key: 'allergy_alerts', label: 'Warn on allergy / contraindication match', type: 'toggle', default: true },
      { key: 'footer', label: 'Prescription footer', type: 'textarea', default: 'Take medicines after food unless advised otherwise.' },
    ] },
  { key: 'perio_chart', name: 'Periodontal chart', description: '6-point probing depth, bleeding, mobility and furcation, compared at every review.', category: 'Clinical', defaultOn: true, minPlan: 'starter' },
  { key: 'ortho', name: 'Ortho tracker', description: 'Braces and aligner cases: stage, monthly adjustment visits and per-visit billing.', category: 'Clinical', defaultOn: true, minPlan: 'starter' },
  { key: 'documents', name: 'Documents & imaging', description: 'X-rays, photos and files on the patient record.', category: 'Clinical', defaultOn: true, minPlan: 'starter' },
  { key: 'consents', name: 'Consent & health declaration', description: 'Self-declaration (medical questions + consent) at check-in and after online booking, plus consent templates signed on screen.', category: 'Clinical', defaultOn: true, minPlan: 'starter',
    config: [
      { key: 'declaration_at_checkin', label: 'Ask for the health declaration at check-in', type: 'toggle', default: true },
      { key: 'declaration_after_booking', label: 'Offer the declaration to patients after online booking', type: 'toggle', default: true },
    ] },
  { key: 'lab_orders', name: 'Lab work tracking', description: 'Crowns, aligners & dentures sent to labs, with due dates.', category: 'Clinical', defaultOn: true, minPlan: 'growth',
    config: [{ key: 'labs', label: 'Your labs', type: 'tags', default: ['Illusion Dental Lab', 'Dentcare', 'Smile Lab Gurgaon'] }] },

  /* Billing */
  { key: 'billing', name: 'Invoices & payments', description: 'GST-ready invoices, part payments, advances and refunds.', category: 'Billing', core: true, defaultOn: true, minPlan: 'starter',
    config: [
      { key: 'tax_enabled', label: 'Charge GST / tax', type: 'toggle', default: false },
      { key: 'default_tax', label: 'Default tax rate %', type: 'percent', default: 18, showIf: (v) => !!v.tax_enabled },
      { key: 'methods', label: 'Accepted payment methods', type: 'multiselect', options: opts(['cash', 'Cash'], ['upi', 'UPI'], ['card', 'Card'], ['bank', 'Bank transfer'], ['cheque', 'Cheque'], ['insurance', 'Insurance'], ['online', 'Online link']), default: ['cash', 'upi', 'card'] },
      { key: 'invoice_footer', label: 'Invoice footer', type: 'textarea', default: 'Thank you for choosing us. Keep smiling!' },
      { key: 'upi_id', label: 'UPI ID (for QR on invoice)', type: 'text', placeholder: 'clinic@okhdfc' },
      { key: 'payment_terms_days', label: 'Invoice due after (days)', type: 'number', default: 30 },
      { key: 'passbook', label: 'Patient passbook (staff only)', type: 'toggle', default: false, help: 'Off by default. Shows a Passbook of bills, payments, advances and refunds on each patient record and under Billing. Patients never see it.' },
      { key: 'upi_note', label: 'UPI payment note', type: 'text', default: '{invoice} - {patient} - Payment', help: 'Shown in the patient\'s UPI app. Use {patient} (first name only), {invoice} and {clinic}. Keep it under 50 characters.' },
    ] },
  { key: 'online_payments', name: 'Online payment links', description: 'Razorpay, Cashfree or Stripe payment links on invoices and reminders; paid bills update by themselves. Keys: Settings → Online payments.', category: 'Billing', defaultOn: false, minPlan: 'growth', requires: ['billing'], hqOnly: true },
  { key: 'expenses', name: 'Expenses', description: 'Clinic spend with approvals and receipts.', category: 'Billing', defaultOn: true, minPlan: 'starter',
    config: [
      { key: 'categories', label: 'Expense categories', type: 'tags', default: ['Rent', 'Salaries', 'Lab bills', 'Consumables', 'Equipment', 'Utilities', 'Marketing', 'Maintenance', 'Other'] },
      { key: 'approval_above', label: 'Needs approval above (₹)', type: 'money', default: 5000 },
    ] },
  { key: 'coupons', name: 'Coupons', description: '% off, ₹ off or free-service codes. Patients apply them when booking online; staff apply them on the invoice.', category: 'Billing', defaultOn: true, minPlan: 'starter', requires: ['billing'] },
  { key: 'attendance', name: 'Staff attendance & salary', description: 'Mark daily attendance, see monthly history and pay salaries as expenses.', category: 'Operations', defaultOn: true, minPlan: 'starter' },
  { key: 'privacy', name: 'Privacy & consent (DPDP Act)', description: 'Privacy notice at registration, a consent log, patient requests to see, correct or erase their data, a breach log and a grievance contact, as the DPDP Act 2023 asks.', category: 'Core', defaultOn: true, minPlan: 'starter',
    config: [
      { key: 'grievance_name', label: 'Grievance officer name', type: 'text', placeholder: 'Dr. Ananya Rao' },
      { key: 'grievance_email', label: 'Grievance email', type: 'email', placeholder: 'privacy@yourclinic.in' },
      { key: 'grievance_phone', label: 'Grievance phone', type: 'phone' },
      { key: 'retention_years', label: 'Keep records for (years after last visit)', type: 'number', min: 3, default: 3 },
      { key: 'notice_version', label: 'Notice version', type: 'text', default: '1', help: 'Change this when you change the notice. New consents record the version.' },
      { key: 'notice_extra', label: 'Anything else patients should know', type: 'textarea', placeholder: 'e.g. We share X-rays with your insurer only when you ask us to.' },
    ] },
  { key: 'accounting_export', name: 'Tally / Busy export', description: 'Download sales, receipts and paid expenses for any period as a Tally XML or Busy CSV file for your accountant.', category: 'Billing', defaultOn: true, minPlan: 'starter',
    config: [
      { key: 'tally_company', label: 'Company name in Tally (optional)', type: 'text' },
      { key: 'party_mode', label: 'Patient ledgers', type: 'select', options: opts(['per_patient', 'One ledger per patient'], ['single', 'One "Patients" ledger']), default: 'per_patient' },
      { key: 'patients', label: 'Patients ledger', type: 'text', default: 'Patients' },
      { key: 'sales', label: 'Sales ledger', type: 'text', default: 'Dental Treatment Income' },
      { key: 'cgst', label: 'Output CGST ledger', type: 'text', default: 'Output CGST' },
      { key: 'sgst', label: 'Output SGST ledger', type: 'text', default: 'Output SGST' },
      { key: 'cash', label: 'Cash ledger', type: 'text', default: 'Cash' },
      { key: 'bank', label: 'Bank ledger (UPI, card, bank, online)', type: 'text', default: 'Bank Account' },
      { key: 'insurance', label: 'Insurance ledger', type: 'text', default: 'Insurance Receivable' },
      { key: 'with_ledgers', label: 'Create missing ledgers in Tally', type: 'toggle', default: true },
    ] },
  { key: 'consultants', name: 'Visiting consultants', description: 'Endodontist, oral surgeon or orthodontist on call: record each case with a fixed fee or % payout, and pay it out as an expense.', category: 'Billing', defaultOn: true, minPlan: 'starter' },
  { key: 'commissions', name: 'Doctor commissions', description: 'Payout % per doctor computed from collections.', category: 'Billing', defaultOn: false, minPlan: 'growth' },

  /* Operations */
  { key: 'inventory', name: 'Inventory', description: 'Stock, low-stock alerts, expiry and suppliers.', category: 'Operations', defaultOn: true, minPlan: 'growth',
    config: [{ key: 'expiry_warn_days', label: 'Warn before expiry (days)', type: 'number', default: 45 }] },
  { key: 'reports', name: 'Reports & analytics', description: 'Revenue, collections, doctors, treatments, patients.', category: 'Operations', core: true, defaultOn: true, minPlan: 'starter' },
  { key: 'multi_clinic', name: 'Multiple branches', description: 'Run several clinics from one account.', category: 'Operations', defaultOn: true, minPlan: 'growth' },
  { key: 'audit_log', name: 'Audit log', description: 'Who changed what and when.', category: 'Operations', defaultOn: true, minPlan: 'growth' },

  /* Growth */
  { key: 'messaging', name: 'WhatsApp, SMS & email', description: 'Templates and a message log per patient.', category: 'Growth', defaultOn: true, minPlan: 'starter',
    config: [
      { key: 'whatsapp_provider', label: 'WhatsApp provider', type: 'select', options: opts(['meta', 'Meta Cloud API'], ['gupshup', 'Gupshup'], ['interakt', 'Interakt'], ['waha', 'WAHA (self-hosted)'], ['none', 'Not connected']), default: 'none' },
      { key: 'sms_provider', label: 'SMS provider', type: 'select', options: opts(['msg91', 'MSG91'], ['twilio', 'Twilio'], ['none', 'Not connected']), default: 'none' },
      { key: 'sender_name', label: 'Sender name', type: 'text', default: 'DENTOS' },
    ] },
  { key: 'automations', name: 'Automations & reminders', description: 'Reminders with one-tap confirm, follow-ups, review requests and doctor day summaries on autopilot.', category: 'Growth', defaultOn: true, minPlan: 'starter', requires: ['messaging'],
    config: [
      { key: 'reminders', label: 'Appointment reminders with confirm link', type: 'toggle', default: true },
      { key: 'reminder_hours', label: 'Send reminder (hours before)', type: 'number', min: 1, default: 24 },
      { key: 'follow_ups', label: 'Follow-up reminders (from Rx next visit)', type: 'toggle', default: true },
      { key: 'follow_up_days_before', label: 'Follow-up reminder (days before)', type: 'number', min: 0, default: 1 },
      { key: 'doctor_morning', label: 'Doctor morning brief', type: 'toggle', default: true },
      { key: 'morning_time', label: 'Morning brief time', type: 'text', default: '08:00' },
      { key: 'doctor_night', label: 'Doctor night summary', type: 'toggle', default: true },
      { key: 'night_time', label: 'Night summary time', type: 'text', default: '21:00' },
    ] },
  { key: 'campaigns', name: 'Recall & reactivation campaigns', description: '6-month check-up recalls, unfinished treatment plan nudges, birthday wishes and festival greetings on WhatsApp. Off until the owner switches it on.', category: 'Growth', defaultOn: false, minPlan: 'starter', requires: ['messaging'],
    config: [
      { key: 'checkup', label: '6-month check-up recall', type: 'toggle', default: true },
      { key: 'checkup_months', label: 'Recall after (months since last visit)', type: 'number', min: 1, default: 6 },
      { key: 'unfinished_plans', label: 'Unfinished treatment plans', type: 'toggle', default: true },
      { key: 'plan_days', label: 'Nudge after (days with no visit)', type: 'number', min: 7, default: 30 },
      { key: 'birthday', label: 'Birthday wishes', type: 'toggle', default: true },
      { key: 'festivals', label: 'Festival greetings', type: 'toggle', default: false },
      { key: 'festival_list', label: 'Festivals (YYYY-MM-DD Name)', type: 'tags', default: ['2026-12-25 Christmas', '2027-01-01 New Year', '2027-01-14 Makar Sankranti', '2027-03-22 Holi', '2027-10-29 Diwali'] },
      { key: 'send_hour', label: 'Send at (hour, 0–23)', type: 'number', min: 0, default: 10 },
      { key: 'checkup_message', label: 'Check-up message', type: 'textarea' },
      { key: 'plan_message', label: 'Unfinished plan message', type: 'textarea' },
      { key: 'birthday_message', label: 'Birthday message', type: 'textarea' },
      { key: 'festival_message', label: 'Festival message', type: 'textarea' },
    ] },
  { key: 'reviews', name: 'Google review requests', description: 'Ask happy patients for a review after their visit.', category: 'Growth', defaultOn: false, minPlan: 'growth', requires: ['messaging'],
    config: [{ key: 'review_url', label: 'Google review link', type: 'text', placeholder: 'https://g.page/r/…' }, { key: 'delay_minutes', label: 'Ask after visit (minutes)', type: 'number', min: 0, default: 120 }] },

  { key: 'ai', name: 'AI assistant', description: 'AI quick-look brief on every patient and “Ask DentoSys” chat about today’s patients, collections and history. Daily allowance by plan: Trial 3 · Starter 5 · Growth 10 · Enterprise 30.', category: 'Growth', defaultOn: true, minPlan: 'starter',
    config: [
      { key: 'patient_brief', label: 'AI brief on the patient Quick look tab', type: 'toggle', default: true },
      { key: 'chat', label: 'Ask DentoSys chat (top bar)', type: 'toggle', default: true },
    ] },

  /* Patient experience */
  { key: 'patient_portal', name: 'Patient portal', description: 'Patients log in with OTP to book, pay and see records.', category: 'Patient experience', defaultOn: true, minPlan: 'growth',
    config: [
      { key: 'show_invoices', label: 'Show invoices', type: 'toggle', default: true },
      { key: 'show_prescriptions', label: 'Show prescriptions', type: 'toggle', default: true },
      { key: 'show_documents', label: 'Show X-rays & documents', type: 'toggle', default: false },
      { key: 'allow_cancel', label: 'Patients can cancel appointments', type: 'toggle', default: true },
    ] },
]

export const featureByKey = Object.fromEntries(FEATURES.map((f) => [f.key, f])) as Record<string, FeatureDef>

export const PLAN_ORDER: PlanKey[] = ['starter', 'growth', 'enterprise']
export const planAllows = (plan: PlanKey, min: PlanKey) => PLAN_ORDER.indexOf(plan) >= PLAN_ORDER.indexOf(min)

export function defaultFeatureConfig(f: FeatureDef) {
  return Object.fromEntries((f.config ?? []).map((c) => [c.key, c.default]))
}
