/* ─────────────────────────────────────────────────────────────────────────────
   DataProvider — the ONLY contract the UI talks to.

   ┌──────────── UI / hooks ────────────┐
   │   db.table('patients').list(...)   │
   └───────────────┬────────────────────┘
                   │  DataProvider (this file)
        ┌──────────┴───────────┬─────────────────────┐
   SupabaseAdapter        DemoAdapter          (future) RestAdapter / Firebase / …
   adapters/supabase.ts   adapters/demo/*      implement the same interface

   Nothing outside src/data/adapters may import a vendor SDK. Moving off Supabase
   = write one new adapter + point VITE_DATA_PROVIDER at it. The SQL schema in
   /supabase/migrations is plain Postgres and runs on any Postgres host.
   ──────────────────────────────────────────────────────────────────────────── */
import type { ID, Profile, TableName, Tables } from './types'

export type FilterOp = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'in' | 'contains' | 'is' | 'notnull'
export interface Filter { column: string; op: FilterOp; value: unknown }

export interface ListQuery {
  filters?: Filter[]
  /** free-text search across the given columns (case-insensitive) */
  search?: { term: string; columns: string[] }
  /** nulls: where NULL values sort (default: database default) */
  order?: { column: string; ascending?: boolean; nulls?: 'first' | 'last' }[]
  limit?: number
  offset?: number
}

export interface ListResult<T> { rows: T[]; count: number }

export interface Repository<T extends { id: ID }> {
  list(q?: ListQuery): Promise<ListResult<T>>
  get(id: ID): Promise<T | null>
  insert(row: Partial<T>): Promise<T>
  insertMany(rows: Partial<T>[]): Promise<T[]>
  update(id: ID, patch: Partial<T>): Promise<T>
  remove(id: ID): Promise<void>
  /** subscribe to changes (realtime where supported); returns unsubscribe */
  subscribe?(cb: () => void): () => void
}

export interface Session { user: Profile; accessToken?: string }

export interface AuthPort {
  getSession(): Promise<Session | null>
  onChange(cb: (s: Session | null) => void): () => void
  signInWithPassword(email: string, password: string): Promise<Session>
  signInWithOtp(phoneOrEmail: string): Promise<void>
  verifyOtp(phoneOrEmail: string, token: string): Promise<Session>
  signUp(input: { email: string; password: string; full_name: string; phone?: string }): Promise<Session | null>
  resetPassword(email: string): Promise<void>
  updatePassword(password: string): Promise<void>
  signOut(): Promise<void>
  /** demo adapter only: quick persona login */
  personas?(): { key: string; label: string; role: string; email: string }[]
  signInAsPersona?(key: string): Promise<Session>
}

export interface StoragePort {
  upload(bucket: string, path: string, file: File | Blob): Promise<{ path: string; url: string }>
  getUrl(bucket: string, path: string): Promise<string>
  remove(bucket: string, path: string): Promise<void>
  /** Permanent link for a file in a public bucket (e.g. site-media). Empty when the adapter has none (demo keeps data URLs). */
  publicUrl(bucket: string, path: string): string
}

/** Server-side operations that must be atomic (numbering, onboarding…). */
export interface FunctionsPort {
  call<R = unknown>(name: ServerFn, args: Record<string, unknown>): Promise<R>
}
export type ServerFn =
  | 'create_organization'      // onboarding: org + first clinic + owner membership + defaults
  | 'next_number'              // atomic counter: invoice / patient codes / tokens
  | 'soft_delete_invoice'      // owner only: hides an invoice and its payments, audit keeps them (migration 0021)
  | 'soft_delete_payment'      // owner only: hides a payment and recalculates its invoice
  | 'public_clinic'            // public booking: clinic info + bookable types + doctors
  | 'public_portal'            // clinic-specific patient login page (/p/<portal_key>): name, logo, theme, branches
  | 'public_slots'             // public booking: free slots for date
  | 'public_book'              // public booking: create patient (if new) + requested appointment (validated + rate limited, migration 0025)
  | 'portal_members'           // patient portal: doctor names and titles only (migration 0025)
  | 'save_diagnoses'           // Settings → Diagnoses for masters.manage (migration 0026)
  | 'public_checkin_info'      // self check-in page: clinic name and whether it is on (migration 0026)
  | 'public_self_checkin'      // self check-in: patient types their mobile, gets a token (migration 0026)
  | 'payment_link'             // online payment link for an invoice balance: Edge Function payment-link (migration 0027)
  | 'save_payment_keys'        // Settings → Online payments: save provider keys; secrets are never read back (0027)
  | 'payment_keys_status'      // which payment keys are set, without the secrets (0027)
  | 'choose_plan_option'       // patient signs one treatment-plan option; the others are declined (migration 0029)
  | 'privacy_notice'           // public privacy notice page /privacy/<slug> (0029)
  | 'clinic_site'              // public clinic website /clinic/<slug> (0031)
  | 'clinic_sitemap'           // published clinic pages for /sitemap-clinics.xml (0031)
  | 'portal_privacy_request'   // patient portal: access / correct / erase request or withdraw consent (0029)
  | 'privacy_erase_patient'    // anonymise a patient's personal details, keep clinical and billing records (0029)
  | 'run_campaigns_now'        // Settings → Campaigns: send due recall / birthday / festival messages now (0029)
  | 'send_message'             // send WhatsApp/SMS/email through configured provider
  | 'send_attachment'          // send a file (Rx PDF, image) on WhatsApp as an attachment. Edge Function; the file is never stored (migration 0023)
  | 'submit_lead'              // marketing site lead
  | 'log_impersonation'        // super admin started a read-only "view as" session (audit)
  | 'update_my_membership'     // doctor edits own print profile (signature, qualifications, reg. no.)
  | 'public_document'          // shared invoice / prescription by token (WhatsApp link, no login)
  | 'public_appointment'       // one-click confirm page: appointment by token
  | 'public_appointment_action'// confirm / cancel by token → notifies the clinic
  | 'message_delivery'         // provider delivery status for a message log
  | 'run_automations_now'      // run reminders / follow-ups / reviews / doctor summaries immediately
  | 'ai'                       // AI: { task: 'patient_summary', patient_id } | { task: 'chat', org_id, clinic_id, question, history } (Edge Function)
  | 'public_declaration'       // public: declaration form for an appointment confirm token
  | 'public_submit_declaration'// public: save declaration answers for that appointment
  | 'check_coupon'             // staff: is this coupon valid for this patient?
  | 'public_check_coupon'      // public booking: coupon check
  | 'send_coupon'              // WhatsApp a coupon to patients
  | 'send_follow_up_now'       // send a scheduled follow-up immediately
  | 'hq_send_lead_messages'    // super admin: WhatsApp leads
  | 'hq_send_test'             // super admin: test the HQ sender
  | 'hq_message_delivery' | 'health' | 'public_status' | 'hq_system_status'      // super admin: delivery status of a lead message
  | 'ai_quota'                 // AI: today's shared allowance { limit, used, left }

export interface DataProvider {
  readonly name: string
  readonly auth: AuthPort
  readonly storage: StoragePort
  readonly fn: FunctionsPort
  table<K extends TableName>(name: K): Repository<Tables[K]>
  /** wipe & re-seed (demo only) */
  reset?(): Promise<void>
}
