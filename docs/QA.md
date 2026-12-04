# QA guide

## Environments
| | URL | Data |
|---|---|---|
| Production | your Netlify site | your Supabase project |
| Local, live data | `npm run dev` with `.env` (Supabase keys) | same Supabase |
| Local demo | `VITE_DATA_PROVIDER=demo npm run dev` | seeded in the browser (localStorage) |

## Accounts (live Supabase)
Keep test logins out of git (for example in a git-ignored `qa-credentials.local.md`). A useful set: one super admin, and a
QA clinic with one account per role (owner, doctor, front desk, accounts, assistant).

Staff are invited from **Settings → Team** (email). Their account links automatically when they sign up with that email.

## Demo personas (no login needed)
On `/app/login` in demo mode: Dr. Ananya Rao (owner), Dr. Vikram Mehta (doctor), Priya Sharma (front desk), Rohan Gupta (accounts),
Meena Joshi (assistant), Aarav Sharma (patient portal; OTP `+91 98990 11223` / `123456`), DentoSys HQ (super admin).

## Regression checklist (run at 1440 laptop, 820 tablet, 390 mobile)
- [ ] Landing page renders; lead form submits and shows up in HQ → Leads
- [ ] Sign up / onboarding creates clinic, roles, features, price list, chairs
- [ ] Login with "Keep me signed in" on → survives browser restart; off → ends when the browser closes
- [ ] Dashboard cards and charts load; header pill shows org › branch · role
- [ ] Calendar: book (clash warning), drag to reschedule (undo), week view, approve online request
- [ ] Queue: check-in assigns token → chair → complete → bill prompt; TV display updates with booking QR
- [ ] Patient: register, chart a tooth (surfaces), treatment plan + estimate, note, Rx (allergy alert), upload file, sign consent
- [ ] Billing: invoice from plan, discount permission, collect UPI, PAID stamp, refund, void, dues reminder
- [ ] Expenses / Lab / Inventory CRUD; low-stock and expiry badges
- [ ] Reports tabs load; CSV export
- [ ] Settings: toggle a feature off → menu and route hidden; roles matrix change takes effect; branding accent applies to everyone
- [ ] QR: booking QR downloads and the poster prints; scanning opens `/book/<slug>`
- [ ] Public booking: pick branch, type, slot → request appears in Calendar → Requests
- [ ] Patient portal: next visit, cancel, dues, Rx
- [ ] HQ: View as each role → read-only (writes blocked), banner, exit, audit entry
- [ ] Role gating: doctor can't see expenses/settings; front desk can't see reports; accounts can't see the calendar; assistant can't see billing

## Automated smoke
The Playwright script used during development (laptop, tablet and mobile, every screen, every role, overflow and console-error checks)
produces the screenshots in `docs/screenshots/`. Last run: all screens passed with no page errors.

## Live QA clinic — set up 22 Nov 2026
- **QA Dental Clinic**, slug `qa-clinic`: branches **QA Clinic — Main** (QAM, Gurugram) and **QA Clinic — Branch** (QAB, New Delhi)
- 6 roles, 23 features, 31 treatments, 14 medicines, 3 chairs, 4 appointment types, templates, automation, consent form
- Sample data: patients QA-1001 (Riya, penicillin allergy) and QA-1002 (Arjun), appointments, chart entry on 36, treatment plan,
  Rx, SOAP note, invoice QA-INV-1001 (₹3,300, ₹2,000 paid by UPI), expense, inventory with a low-stock item, lab order, online request

### Live API / RLS results (29/29 passed)
| Check | Result |
|---|---|
| Front desk: register patient, book, check-in (token), bill + collect UPI | ✅ |
| Doctor: chart, plan, Rx, SOAP note; blocked from invoices, expenses, roles | ✅ |
| Accounts: expenses, refunds; blocked from booking | ✅ |
| Assistant: inventory, suppliers, lab orders; blocked from invoices and patient edits | ✅ |
| Front desk blocked from expenses | ✅ |
| Staff invites auto-link on signup (4/4) | ✅ |
| Public booking: clinic info, free slots, anonymous booking → request visible to front desk | ✅ |
| Anonymous cannot read patients; staff cannot read platform leads | ✅ |
| Website lead → HQ leads; super admin sees all orgs; "view as" audit-logged | ✅ |

### Not yet testable live
- Mobile OTP / patient-portal login: needs an SMS provider in Supabase → Auth → Phone (MSG91/Twilio).
- WhatsApp/SMS delivery: needs the `send-message` edge function and provider secrets. Until then messages are logged as *queued*.


## 2026-11-22 — prints, messaging, automations
- Local Postgres: 0001–0005 apply cleanly twice (idempotent); automations dedupe on second run; confirm link updates status + notifies;
  public_document returns null for bad tokens; messages stay `queued` without a provider/pg_net.
- Live Supabase after migration: 7 new RPCs, `notifications` + `integrations` tables, realtime on 33 tables, pg_net + pg_cron enabled.
- Demo E2E: A4 Rx/invoice print to 1-page A4 PDF; mobile public invoice scales to fit; confirm page (mobile) → notification;
  automations Run now → bell toast; messaging page; HQ lead → trial clinic + invite link; dropdown menus not clipped.
- Live: `/c/<token>` route served, anonymous `public_document` RPC returns 200, Clarity loaded.
