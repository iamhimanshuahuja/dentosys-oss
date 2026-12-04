# DentoSys v2 — feature inventory

✅ built in v2 · 🔜 next

## Core platform
- ✅ Multi-tenant organisations → branches → staff; super-admin HQ (orgs, plans, MRR, leads)
- ✅ **Super-admin “View as”** — log in as any staff member or portal patient of any clinic to see exactly what they see; read-only (writes blocked in the data layer), banner with exit, every session audit-logged
- ✅ Header clinic indicator: organisation › branch · role, with a branch switcher
- ✅ “Keep me signed in” (stay logged in on this device, or end the session when the browser closes)
- ✅ QR codes: clinic booking link and patient portal (copy, download PNG, print poster) and a “Scan to book” QR on the waiting-room TV
- ✅ Roles with an editable permission matrix (25 permissions) plus custom roles
- ✅ Feature flags per organisation (23 modules), each with its own settings form; gated by plan
- ✅ Email/password and mobile OTP login; self-serve onboarding wizard (seeds price list, medicines, chairs, roles)
- ✅ Audit log (database trigger, with diffs)
- ✅ Branding: 6 accent colours, dark/light/system, live preview
- ✅ ⌘K command palette, global "New" menu, notifications, collapsible sidebar, mobile tab bar
- ✅ Portable data layer (Supabase today, any backend tomorrow) and a full demo mode

## Patients
- ✅ Records with allergies, conditions, emergency contact, tags, VIP, source, family linking by phone
- ✅ Patient timeline (visits, bills, payments, prescriptions, notes)
- ✅ Documents and X-rays (drag and drop), digital consent forms with on-screen signature
- 🔜 Excel/CSV import wizard

## Scheduling
- ✅ Day/week calendar by doctor or chair, drag-and-drop reschedule with undo, clash detection, "now" line
- ✅ Online booking requests inbox (confirm, decline, reschedule, plus WhatsApp to the patient)
- ✅ Walk-in queue (Expected → Waiting → In chair → Done) with tokens and a waiting-room TV display
- ✅ Public booking page `/book/<slug>` (branch, visit type, doctor, live free slots)
- 🔜 Recurring appointments, waitlist

## Clinical
- ✅ Odontogram: FDI/Universal, permanent/primary, 5 surfaces, 15 conditions, per-tooth history
- ✅ Treatment plans: phases, status, printable estimate, patient acceptance, bill completed work
- ✅ SOAP, procedure and free-text notes with quick phrases
- ✅ Prescriptions: medicine master, favourites, allergy/contraindication alerts, branded print, WhatsApp
- ✅ Prescription diagnoses: quick-pick tags (basic dental list for every clinic) that doctors tap, edit and combine before saving; clinics manage the list in Settings → Diagnoses (rename, hide, restore, add)
- ✅ Lab work tracking with due/late indicators
- 🔜 Perio charting, image annotation

## Billing and finance
- ✅ Invoice builder from price list, plan or appointment; GST; line and extra discounts (permission-gated)
- ✅ Payments (cash/UPI/card/bank/…), advances, refunds, void, UPI link, amount in words, PAID stamp, print/PDF
- ✅ Dues list with one-tap WhatsApp reminders; collection-method breakdown
- ✅ Expenses with approval statuses; P&L
- ✅ Doctor commissions report
- 🔜 Razorpay payment links and subscription checkout, insurance claims

## Operations and growth
- ✅ Inventory with low-stock and expiry alerts; suppliers
- ✅ Message templates, automations (reminders, missed visits, post-op, reviews, birthdays, recalls), campaigns
- ✅ Reports: collections vs expenses, P&L, doctors, treatment mix, no-shows, patient sources and growth
- ✅ Patient portal: next visit, cancel, dues with UPI pay, invoices, prescriptions, book
- ✅ SEO marketing site and lead capture
- 🔜 Hindi UI, PWA offline cache, AI voice notes

## Screenshots
A few screens (demo data) are in [`docs/screenshots/`](screenshots/).


## Added 2026-11-22
- **A4 prescriptions** on the clinic letterhead (or a pre-printed pad): patient strip, complaints, diagnosis, Rx table with 1-0-1 dosage,
  timing / frequency / duration, optional Hindi, next visit, doctor signature & registration no., footer band, medico-legal line.
- **A4 invoices**: fixed-column table, totals, amount in words, UPI scan-to-pay QR for the exact balance, payments, PAID/VOID stamp.
- **Settings → Prints & letterhead** with live preview and logo upload; **My profile → print profile** with signature pad (draw/upload).
- **UPI QR** for any amount (UPI ID from Settings → Features → Invoices & payments).
- **Share on WhatsApp**: invoice / prescription as a patient link (`/d/...`), via "Open WhatsApp" or the connected API.
- **Messaging API**: connect any WhatsApp/SMS tool with an HTTP API (URL, method, headers, JSON body, placeholders, test send).
- **Automations** (run in the database every 5 min): reminder with one-tap confirm/reschedule/cancel link (`/c/...`) + instant staff
  notification, follow-up reminder from Rx next-visit date, Google review request, doctor morning brief & night summary.
- **Notifications bell** with live toasts; **auto-refresh** everywhere; top progress bar while saving.
- **HQ Leads**: pipeline stages, notes, follow-up dates, WhatsApp, one-click trial clinic with owner invite link, trial extension.
- Microsoft Clarity analytics (masked in-app).

## AI assistant (added 2026-11-22, migration 0007)
- **Patient → Quick look tab**: instant cards from the records (medical alerts, last visit + its note, treatment done, last
  prescription with follow-up, next in plan with prices, coming up / open lab work / dues) plus an **AI brief**: headline, "for today",
  last visit, done so far, medicines, next in plan, billing. The brief is cached per patient (`ai_summaries`) and flags when newer
  records exist; refreshing spends one request.
- **Ask AI** (top bar): chat over the clinic's own data — today's appointments, collections by mode, dues, new patients, follow-ups,
  last 31 days by day, and any patient named in the question (name, code or mobile). Respects the branch selector; amounts only for
  users with `billing.view`; patient history only with `clinical.view`. Answers link to the patients they mention.
- **Daily allowance per clinic (summaries + questions together)**: Trial 3 · Starter 5 · Growth/Pro 10 · Enterprise 30, reset at
  local midnight (`app.ai_limit`, enforced server-side in `ai_consume`; failed AI calls are refunded). Shown in the drawer, on the brief
  and in Plan & billing.
- Runs in the `ai` Edge Function; provider (Anthropic/OpenAI/Gemini) and key are Supabase secrets — set up with
  `scripts/setup-ai.command`. Feature `ai` (Settings → Features) can switch the brief or the chat off. Demo mode simulates answers.
- **Scope guard**: Ask AI answers only questions about the clinic's own data (appointments, patients, treatment, prescriptions, billing,
  dues, expenses, follow-ups, lab work). Anything else is refused with an error and still uses a request, to discourage misuse.
- **HQ → AI history** (super admin): every question, answer and brief from all clinics for 30 days, with totals, off-topic rate,
  requests per day, top clinics and filters. Rows older than 30 days are deleted daily (`ai_chat_logs`, migration 0009).


## Added in 0011 (Nov 2026)
- **Health declaration** (bilingual EN/HI, 8 questions + consent). Default for every clinic, editable in Settings → Health declaration, at least one must stay active.
  Asked at check-in (Queue and Dashboard; "Skip" allowed), prefilled from the last answers, saved with date, time and who filled it. Shown on Quick look
  (anything answered "Yes" is highlighted) and given to the AI patient brief. Patients can fill it after booking online or from the /c/ confirm link (optional).
- **Follow-ups** tab on each patient: queue a WhatsApp follow-up (date from a prescription or picked), optional pending-amount line, sends automatically
  (pg_cron every 5 min, `app.run_follow_ups`), send now / cancel / retry. Shares the Rx reminder's ref, so a patient never gets both.
- **Coupons**: % off, ₹ off, or a free service; exclude services, minimum bill, validity, total and per-patient limits, everyone or selected patients.
  Patients enter codes while booking online (kept on the appointment and auto-applied on the invoice); staff can pick/apply in the invoice editor; send to
  patients on WhatsApp; optionally added to invoice / prescription WhatsApp messages.
- **Invoice editor**: extra discount in ₹ or %, coupon, "Show UPI QR" when UPI is selected, "Issue + pay later" and "Issue & collect".
- **Expenses → Vendors & dues**: pick or add a vendor inline, bill no. and pay-by date, unpaid totals per vendor, one payment that settles several bills.
- **Staff**: mark attendance daily (present, half day, absent, leave, holiday), monthly history grid, salary set on Team and paid as a "Salaries" expense
  (pro-rated for absences on request).
- **HQ**: WhatsApp sender for leads (own settings, WAHA preset), bulk messages to selected leads with templates, per-lead history, free-trial QR on My account.
- **Health & status**: `dentosys.in/api/health` for uptime monitors (200 when OK, error with the reason when the database or scheduled jobs are down);
  public `dentosys.in/status` page (no login, no data); HQ → Status for the super admin (jobs, messages, follow-ups, AI, clinics).
