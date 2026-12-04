# CLAUDE.md — DentoSys v2

Guide for AI assistants (and humans) working on this repo. Read this first.

## What this is
**DentoSys** (dentosys.in): a multi-clinic dental practice management SaaS. It's a Vite + React 18 + TypeScript SPA with a static SEO marketing
site, backed by **Supabase** (Postgres + RLS + Auth + Storage) through a **portable data layer**.

- Repo: `github.com/iamhimanshuahuja/dentosys-oss` (AGPL-3.0). Deploy branch: **`main`** (Netlify, auto-deploy).
- Supabase URL and publishable key are **not** in the repo: Netlify environment variables in production, `.env` locally
  (public by design, but kept out so forks never point at our database). The edge functions in `netlify/edge-functions` read the same variables.

## Commands
```bash
npm install
npm run dev          # site at /, app at /app (uses .env → Supabase; set VITE_DATA_PROVIDER=demo for offline seeded data)
npm run build        # tsc -b && vite build — must pass before every commit
npm run preview      # serve dist/ (SPA routes rewritten to app.html)
```
There's no unit-test runner yet. Verify with `npm run build` plus the Playwright smoke script described in `docs/QA.md`.

## Architecture rules (do not break)
1. **UI never imports a vendor SDK.** All data goes through `db` from `src/data/index.ts` (`DataProvider` in `src/data/provider.ts`).
   Only `src/data/adapters/supabase.ts` imports `@supabase/supabase-js`. The demo adapter (`adapters/demo`) must keep working.
2. **Types mirror SQL 1:1.** When you add or change a column, update `src/data/types.ts`, `supabase/migrations/*.sql`, `supabase/setup.sql`
   (regenerate: concatenate migrations) and the demo seed if relevant.
3. **Every tenant table has `org_id`** plus RLS: read = member, write = permission (map in `0002_security.sql`).
4. **Features are flags.** New modules go in `src/config/features.ts` (with a `config` schema if configurable), gated in routes (`<Gate feature=…>`),
   nav (`src/config/navigation.tsx`) and UI (`useTenant().has(key)` / `cfg(key, field)`).
5. **Permissions, not roles,** in code: `useTenant().can('billing.manage')`. Default roles live in `src/config/permissions.ts`.
   Never hard-code role ids; use `membership.is_clinician` for "is a doctor".
6. **Masters/CRUD screens** are data: add an `EntityDef` in `src/config/entities.tsx` and route `<EntityPage def={…}/>`.
7. **Impersonation:** HQ offers "View" (read-only) and "View & edit". `src/data/index.ts` blocks writes only while read-only
   (`isReadOnlyImpersonation`); the bar toggles editing. All edits are audited under the super admin. Keep write paths going through `db`.
11. **Phones are +91.** Stored as `+919811012345` (normalised in `src/data/index.ts` and by DB trigger `app.norm_phone`, migration 0006),
   shown with `fmtPhone()`, typed with `<PhoneInput>` (fixed +91 prefix). Never hand-roll phone inputs.
8. **Live refresh:** every write through `db` emits on the change bus (`onDataChange` in `src/data/index.ts`); `useList`/`useRow`
   refetch on it, on realtime, on tab focus and every 45 s. Don't add manual reload buttons — write through `db`.
9. **Messaging is server-side:** `send_message` / automations call `app.dispatch` in Postgres (generic HTTP provider from
   `integrations`, via pg_net). API keys never reach the browser. Automations run in `app.run_automations()` (pg_cron, 5 min).
12. **AI is server-side.** Patient briefs and "Ask AI" go through `db.fn.call('ai', …)` → Edge Function `supabase/functions/ai`
   (provider settings = Supabase Vault secrets `ai_provider/ai_api_key/ai_model/ai_base_url`, migration 0008 — or Edge Function secrets via `scripts/setup-ai.command`). Context comes only from `ai_patient_context` / `ai_clinic_context`
   (SQL, permission-checked); the per-org daily allowance is `app.ai_limit` (trial 3 · starter 5 · growth 10 · enterprise 30) — keep
   `src/config/plans.ts` in step. Never send data to a model from the browser.
   Ask AI is scoped to clinic data only (off-topic → 422 `off_topic`, still counted). Every chat/brief is logged to `ai_chat_logs`
   (super admin only, HQ → AI history, deleted after 30 days by pg_cron, migration 0009).
13. **Check-in goes through `useCheckIn()`** (`src/components/declaration/useCheckIn.tsx`): it asks for the health declaration first
   (feature `consents` → `declaration_at_checkin`). Every clinic keeps one active declaration (`kind='declaration'`, DB guard `app.keep_one_declaration`).
14. **Patient dues are server-side:** `patients.balance` = sum of balances on issued/partial invoices (trigger `app.sync_patient_balance`, 0011). Drafts don't count.
   `next_number` must be called with `org_id` (super admin in View & edit has no membership).
15. **Attachments are never stored.** A prescription PDF or campaign picture sent on WhatsApp goes browser → Edge Function `send-attachment` →
   the clinic's WAHA provider, from memory only (`db.fn.call('send_attachment', …)`; helpers in `src/lib/attachment.ts` and `src/modules/print/sendPdf.ts`).
   Don't upload it to Storage or a table, don't log the payload, and don't put a link in the caption. The log keeps the file *name* only.
   Needs WAHA (Settings → Messaging API URL ending `/api/sendText`).
10. The marketing site (`index.html` + `src/site/*`) is **static HTML for SEO.** Keep content crawlable without JS; the app (`app.html`) is `noindex`.

## Map
```
src/app/           session · tenant (org/branch/role/features/impersonation) · theme · impersonation
src/config/        features · permissions · plans · navigation · entities · dental · status · fields
src/components/    ui/ (core, form, overlay, charts, Logo) · crud/EntityPage · layout/ (AppShell, CommandPalette, ImpersonationBar, AskAI) · QRCode · PatientPicker
src/modules/       dashboard · appointments · patients · clinical · billing · comms · reports · settings · portal · public · hq · auth · print
                   print/ = A4 Rx & invoice renderers (Documents.tsx, print.css), /app/print/:kind/:id, public /d/:kind/:token
                   patients/QuickLook (AI brief + health declaration) · patients/FollowUps · coupons/ · expenses/ (Vendors & group payments) · staff/ (attendance, salary)
                   components/declaration/ (self-declaration form, check-in hook useCheckIn) · settings/DeclarationSettings ·
                   patients/QuickLook (AI brief tab) · public/ConfirmAppointment = one-tap /c/:token · comms/MessagingSettings + Automations · hq/HQLeads (trials) · hq/HQAi (AI history)
src/lib/           ai (brief/chat/quota) · utils · hooks (useList/useRow live) · env (VITE_/NEXT_PUBLIC_) · remember (keep-me-signed-in storage)
                   upi (UPI deep links) · image (resize/trim) · bootstrapOrg (HQ trials) · analytics (Clarity) · hostBadge
supabase/          migrations 0001 schema · 0002 security/functions · 0003 supabase glue · 0004 prints/messaging/automations ·
                   0005 realtime for all tables + pg_net/pg_cron schedule · 0006 phone +91 normalisation · 0007 AI (usage, summaries, context fns) · 0008 AI settings from Vault · 0009 AI chat history (30 days) ·
                   0010 HQ lead messaging (platform_settings, lead_messages) · 0011 clinic ops (health declaration, follow-ups, coupons, vendor payments, attendance/salary, dues trigger, profile policy fix) · 0012 health (public.health for monitors, public_status, hq_system_status) · 0013 next_number takes org_id (super admin / multi-clinic), super admin file access · 0014 patient visit dates (last/next visit, for sorting the patient list) · 0015 patient do-not-disturb (all / promotional) enforced in app.dispatch · 0016 automated-message notice (no-reply + clinic phone) appended in app.dispatch ·
                   0023 WhatsApp attachments (message_logs.attachment_name, attachment_prepare) ·
                   0024 revenue access (permission revenue.view = owners; evening summary by role; Ask AI money gated) ·
                   0029 clinical + privacy (procedure/Rx templates, plan options, consultants, perio, ortho, lab bills, recall campaigns app.run_campaigns, DPDP consent log/requests/breaches, public /privacy/:slug)
                   0030 role access (doctor queue, Accounts messaging) · 0032 calendar doctors only (is_clinician needs owner or clinical.edit role, trigger) · 0031 clinic website (public /clinic/:slug[/:branch] rendered as HTML by Netlify Edge Function
                   netlify/edge-functions/clinic-page.ts from src/site/clinicPage.ts; /sitemap-clinics.xml; branch locality/pincode/state/map_url; public bucket site-media)
                   setup.sql (all-in-one) · functions/ (ai = AI assistant · send-attachment = WhatsApp files; others optional)
docs/              ARCHITECTURE · FEATURES · DESIGN · QA · screenshots/
```

## Ops notes
- Health: monitors poll `https://dentosys.in/api/health` (Netlify proxy → `rpc/health`; 200 = ok, error status = problem). People: public `/status` (no data). Super admin: HQ → Status.
- Netlify "Powered by Netlify" badge (`#nl-badge-frame`) is hidden for signed-in users and on print (`src/lib/hostBadge.ts`).
- Microsoft Clarity is optional: set `VITE_CLARITY_ID` and `vite.config.ts` injects the snippet into `index.html`/`app.html`; app text is masked (`data-clarity-mask`).
- Live DB migrated through 0013 on 2026-11-23 (0014–0016 pending: apply before deploying the patient sort and message opt-outs); Edge Function `ai` deployed from the dashboard editor. dentosys.in (apex → Netlify load balancer, www → dentosys.netlify.app) is live;
  links in messages default to https://dentosys.in (override per clinic: Prints & letterhead → Public link address, or Messaging API → App address).

## Design system
Dark glass cards, lime accent (`--accent`), tinted KPI cards, Outfit font, Framer Motion springs. Use tokens and classes from
`src/styles/index.css` (`card`, `glass`, `field`, `label`, `hairline`, `num`, `accent-underline`) and UI-kit components; don't hard-code colours.
Respect `prefers-reduced-motion`. See `docs/DESIGN.md`.
Colour themes (`src/app/palettes.ts`, 60-30-10): per device, Settings → Branding & theme. Each is 3 hex colours; tokens are derived and the sidebar (`.shell`) takes the 30% colour. Use tokens, never fixed colours, so themes keep working.

## Accounts
- Super admin: `admin@dentosys.in` (auto-promoted by trigger `app.promote_superadmin`).
- QA clinic and test accounts: see **`docs/QA.md`**. Passwords live only in the git-ignored `qa-credentials.local.md`. **Never commit passwords, keys, project refs or real clinic/patient data** (the repo is meant to be public).
- Demo mode personas (no backend): owner, doctor, front desk, accounts, assistant, patient, super admin (one click on the login page).

## Conventions
- Commits: imperative subject; end with the Co-Authored-By trailer when AI-assisted.
- Indian context: INR, `en-IN` formatting, GST, UPI, WhatsApp-first communication, FDI tooth numbering by default.
- Money is `numeric(12,2)` in SQL and `number` in TS; format with `money()` from `src/lib/utils.ts`.
