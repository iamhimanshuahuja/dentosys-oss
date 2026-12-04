# DentoSys 🦷

> **Streamlining smiles, simplifying clinics.** Hosted version: [dentosys.in](https://dentosys.in)

A configurable, multi-clinic **dental practice management system** built for Indian clinics: calendar and queue,
dental chart, treatment plans, prescriptions, GST billing with UPI and online payment links, expenses, inventory,
lab work, WhatsApp messaging and automations, reports, Ask AI, a patient portal, public booking and clinic websites,
DPDP privacy tools, and a static SEO marketing site.

Stack: **Vite + React 18 + TypeScript** in the browser, **Supabase** (Postgres + Row Level Security + Auth + Storage +
Edge Functions) on the server, **Netlify** for hosting. All data goes through a portable data layer
(`src/data`), so the UI never talks to Supabase directly and a fully in-browser **demo mode** needs no backend at all.

## Screenshots (demo data)

| | |
|---|---|
| ![Dashboard](docs/screenshots/dashboard.jpg) | ![Calendar](docs/screenshots/calendar.jpg) |
| ![Patient](docs/screenshots/patient.jpg) | ![Billing](docs/screenshots/billing.jpg) |

---

## 1. Try it in 2 minutes (demo mode, no backend)

```bash
git clone https://github.com/<you>/DentoSys.git && cd DentoSys
npm install
echo "VITE_DATA_PROVIDER=demo" > .env
npm run dev            # http://localhost:5173 (marketing site) · http://localhost:5173/app (the product)
```

Demo mode seeds a two-branch clinic with about 100 patients and 12 months of billing in your browser's local storage.
On the login screen pick a persona: owner, doctor, front desk, accounts, assistant, **patient portal** or
**super admin**. Demo patient OTP: `+91 98990 11223` / `123456`. All names and numbers in the demo are made up.

## 2. Deploy your own copy

You need free accounts on [Supabase](https://supabase.com) and [Netlify](https://netlify.com), Node 22, and the
[Supabase CLI](https://supabase.com/docs/guides/cli) (`npx supabase` works without installing).

### Step 1 · Create the Supabase project

1. Create a project (region close to your users, e.g. Mumbai `ap-south-1`).
2. From **Project Settings → API** note:
   - the **Project URL** `https://<project-ref>.supabase.co`
   - the **publishable key** `sb_publishable_…` (or the legacy anon key). This one is public by design.
   - the **secret / service role key**. Never put it in `.env`, Netlify or the browser. Edge Functions get it automatically.
3. **Database → Extensions:** turn on `pg_net` and `pg_cron` (messages, reminders, follow-ups and campaigns need them).
   The migrations try to enable them too, and skip quietly where that isn't allowed.

### Step 2 · Choose your super admin email (do this before running the SQL)

The platform super admin (HQ screens: every clinic, leads, "View as", AI history) is promoted automatically by email.
The default list holds the upstream project's address, so **change it to your own** before you run anything:

```bash
# macOS: sed -i '' …   Linux: sed -i …
sed -i "s/in ('admin@dentosys.in')/in ('you@yourdomain.com')/" supabase/migrations/0002_security.sql supabase/setup.sql
```

If you have already run the SQL, do it by hand in the SQL editor instead:

```sql
create or replace function app.promote_superadmin() returns trigger language plpgsql as $$
begin
  if lower(coalesce(new.email, '')) in ('you@yourdomain.com') then new.is_superadmin := true; end if;
  return new;
end $$;
update public.profiles set is_superadmin = (lower(email) = 'you@yourdomain.com');
```

### Step 3 · Create the database

Pick **one** of these:

- **SQL editor (simplest):** open `supabase/setup.sql`, paste it into **SQL Editor → New query** and run it once.
  It is every migration in `supabase/migrations` concatenated in order.
- **psql:** `psql "<connection string from Project Settings → Database>" -f supabase/setup.sql`
- **Supabase CLI:** `npx supabase link --project-ref <project-ref>` then `npx supabase db push`
  (runs `supabase/migrations/0001_…` to the latest file in numeric order).

Run migrations **in number order** and never skip one. When you update later, apply only the new files, in order.
Most later migrations are safe to re-run; 0001 and 0002 are not, so run the full setup only on an empty database.

| Range | What it adds |
|---|---|
| 0001–0003 | schema, RLS and permissions, Supabase glue (auth trigger, `patient-files` bucket, realtime) |
| 0004–0005 | prints, messaging, automations; realtime on all tables, pg_net and pg_cron schedules |
| 0006–0010 | +91 phone normalisation, AI (usage, summaries, Vault settings, 30-day chat log), HQ lead messaging |
| 0011–0018 | clinic ops (health declaration, follow-ups, coupons, vendors, attendance, dues), `/api/health`, patient visits, do-not-disturb, portal |
| 0019–0024 | name tidying, billing soft delete, WhatsApp attachments, revenue access by role |
| 0025–0028 | access and billing safety, calendar blocks, **online payments**, medical alerts |
| 0029–0032 | clinical templates and charts, DPDP privacy tools and recall campaigns, role access, **clinic websites** (`site-media` bucket), calendar shows doctors only |

### Step 4 · Configure Auth

In **Authentication → URL Configuration**:

- **Site URL:** `https://your-domain` (your Netlify URL until you attach a domain)
- **Redirect URLs:** add `https://your-domain/app/*` and `http://localhost:5173/app/*`

In **Authentication → Providers**:

- **Email:** on. Turn **Confirm email** on for production, so nobody can sign up with an address they don't own.
- **Phone:** on, if you want patients to log in to the portal with an OTP. Either pick an SMS provider there
  (MSG91, Twilio, …) or deliver OTPs over WhatsApp with the `send-otp-whatsapp` function (Step 5).

### Step 5 · Deploy the Edge Functions

```bash
npx supabase login
npx supabase link --project-ref <project-ref>

npx supabase functions deploy ai                                 # Ask AI and patient briefs
npx supabase functions deploy send-attachment                    # prescription PDFs and pictures on WhatsApp
npx supabase functions deploy payment-link     --no-verify-jwt   # online payment links (Razorpay, Cashfree, Stripe)
npx supabase functions deploy payment-webhook  --no-verify-jwt   # marks invoices paid when the provider calls back
npx supabase functions deploy send-otp-whatsapp --no-verify-jwt  # optional: login OTPs over WhatsApp
npx supabase functions deploy mcp              --no-verify-jwt   # optional: MCP server for AI assistants (docs/MCP.md)
```

`send-message` and `run-automations` are older optional helpers. Messages and automations normally run inside Postgres
(`app.dispatch`, `app.run_automations()` on pg_cron), so you don't need them.

**Function secrets** (Project Settings → Edge Functions → Secrets, or `npx supabase secrets set KEY=value`):

| Secret | Needed for | Notes |
|---|---|---|
| `AI_PROVIDER` | `ai` | `anthropic` (default), `openai` or `gemini` |
| `AI_API_KEY` | `ai` | your provider's API key |
| `AI_MODEL`, `AI_BASE_URL` | `ai` | optional overrides |
| `SEND_SMS_HOOK_SECRET` | `send-otp-whatsapp` | the `v1,whsec_…` value from Auth → Hooks → Send SMS hook |
| `MCP_ALLOW_WRITES` | `mcp` | optional, `true` to allow writes |

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are provided to every function by Supabase.
`scripts/setup-ai.command` sets the AI secrets and deploys `ai` for you from your `.env`. Alternatively keep the AI
settings in Supabase Vault (`select vault.create_secret('<key>', 'ai_api_key');`, see migration 0008).

### Step 6 · Deploy the web app on Netlify

1. **Add new site → Import an existing project** and pick your fork. Build settings come from `netlify.toml`
   (`npm run build`, publish `dist`, Node 22).
2. **Site configuration → Environment variables** (scope: **Builds and Functions**):

   | Variable | Value |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | `https://<project-ref>.supabase.co` |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_…` |
   | `SITE_URL` | `https://your-domain` (used by clinic pages and the sitemap) |
   | `VITE_CLARITY_ID` | optional, your Microsoft Clarity project id |
   | `VITE_DATA_PROVIDER` | optional, `demo` to publish the demo instead |

   `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` work too.
3. Deploy. The edge functions in `netlify/edge-functions` are picked up automatically:

   | Path | Function | What it does |
   |---|---|---|
   | `/clinic/<slug>[/<branch>]` | `clinic-page.ts` | each clinic's public website as plain HTML, for Google |
   | `/sitemap-clinics.xml` | `clinic-sitemap.ts` | sitemap of published clinic pages |
   | `/api/health` | `health.ts` | uptime check (200 = ok), proxied to `rpc/health` |
   | `/mcp`, `/mcp/*` | `mcp-proxy.ts` | proxies the `mcp` Supabase function |

   SPA routes (`/app`, `/portal`, `/hq`, `/book`, `/d`, `/c`, `/p`, …) are rewritten to `app.html` by `netlify.toml`.
   A `vercel.json` with the same rewrites is included if you prefer Vercel (edge functions and the health proxy are Netlify-only).
4. Attach your domain, then put the same domain in Supabase Auth (Step 4) and in `SITE_URL`.

To deploy from your own machine instead of Netlify's builders, fill in `.env` and run `scripts/deploy-netlify.command`.

### Step 7 · First login

1. Open `https://your-domain/app/login`, sign up with the super admin email from Step 2, and confirm it.
2. **HQ** (`/hq`) now shows every clinic, leads from the marketing site, AI history and system status.
3. To run a clinic, sign up with another email (or start a trial from HQ → Leads). Onboarding creates the clinic,
   default roles, features, price list and chairs. Invite staff from **Settings → Team**.

### Step 8 · Messaging, payments and other integrations (per clinic)

Keys for these are stored per clinic in the `integrations` table (readable only by people with `settings.manage`, used
server-side by Postgres and the Edge Functions). They never reach the browser of other staff or patients.

- **WhatsApp / SMS:** Settings → Messaging API. Any HTTP provider works (a template for the URL, headers and body).
  WhatsApp attachments need [WAHA](https://waha.devlike.pro) (URL ending in `/api/sendText`). A Meta WhatsApp Business
  wizard is under Settings → WhatsApp Business. Messages are sent by Postgres through `pg_net`.
- **Online payment links** (Razorpay, Cashfree or Stripe): only the super admin can switch the feature on for a clinic
  (HQ → clinic → features). The clinic then opens **Settings → Online payments**, pastes its own keys, and copies the
  **webhook URL** shown there into the provider's dashboard:

  ```
  https://<project-ref>.supabase.co/functions/v1/payment-webhook?org=<organisation id>
  ```

  | Provider | Dashboard event | Secret the webhook checks |
  |---|---|---|
  | Razorpay | `payment_link.paid` | the webhook secret you set in Razorpay |
  | Cashfree | Payment link events | the client secret (no separate webhook secret) |
  | Stripe | `checkout.session.completed` | the signing secret `whsec_…` |

  Every call is signature-checked before an invoice is marked paid, and repeating a call is safe.
- **Ask AI:** works for every clinic once the `ai` function and its secrets are set. Daily limits per plan are in
  `app.ai_limit` (SQL) and `src/config/plans.ts`.
- **Uptime monitoring:** point UptimeRobot, Better Stack or similar at `https://your-domain/api/health`.

### Make it yours

- The marketing site (`index.html`, `src/site/*`) and some defaults (`https://dentosys.in` as the fallback link in
  messages, `supabase/config.toml` site URL) describe the hosted DentoSys service. Replace the branding, founder
  section and contact addresses with your own before you publish.
- Clinics can set their own public link address under Prints & letterhead or Messaging API → App address.

## 3. Local development against your Supabase

```bash
cp .env.example .env      # fill in NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
npm run dev
npm run build             # tsc -b && vite build, must pass before every commit
```

`.env` is git-ignored. Never commit keys, passwords, project refs or real clinic or patient data.

## Project layout

```
index.html              SEO marketing site (static HTML, JSON-LD, lead form)
app.html                React SPA entry (/app, /portal, /hq, /book/:slug, /display/:clinic, …)
src/
  data/                 backend-agnostic data layer: types.ts (mirrors SQL 1:1), provider.ts,
                        adapters/supabase.ts (the only file importing @supabase/supabase-js), adapters/demo/
  config/               features, permissions, plans, navigation, entities, dental data
  app/                  session, tenant (org/branch/role/features/impersonation), theme
  components/           UI kit, CRUD engine, layout shell
  modules/              dashboard, appointments, patients, clinical, billing, comms, reports, settings,
                        portal, public booking, hq (super admin), auth/onboarding, print
  site/                 marketing site JS/CSS and the clinic page renderer
supabase/
  migrations/           0001 … 0032, run in order
  setup.sql             all migrations concatenated (one-shot install)
  functions/            Edge Functions: ai, send-attachment, payment-link, payment-webhook, send-otp-whatsapp, mcp, …
netlify/edge-functions/ clinic-page, clinic-sitemap, health, mcp-proxy
scripts/                deploy-netlify.command, setup-ai.command
docs/                   ARCHITECTURE · FEATURES · DESIGN · QA · SCALING · MCP · screenshots
```

See **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** for the data layer and how to move off Supabase, and
**[CLAUDE.md](CLAUDE.md)** for the architecture rules contributors (human or AI) must follow.

✅ [Feature list](docs/FEATURES.md) · 🧪 [QA guide](docs/QA.md)

## License

[GNU AGPL-3.0](LICENSE). You may use, change and self-host DentoSys. If you run a modified version for
other people over a network, you must offer them the source code of your version under the same licence.

## Security

Found a vulnerability? Please don't open a public issue. Email **security@dentosys.in** instead.
