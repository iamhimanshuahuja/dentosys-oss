# Architecture

## Principles

1. **Backend-agnostic UI.** Screens only talk to `db` (`src/data/index.ts`) through the `DataProvider` interface.
   Vendor SDKs are confined to `src/data/adapters/*`.
2. **Configuration over code.** Modules are *features* (`src/config/features.ts`) that are switched on and off per organisation
   and carry their own settings schema. Access is controlled by *permissions* that are grouped into editable *roles*.
   Masters (treatments, medicines, chairs, templates…) are *entity definitions* (`src/config/entities.tsx`) that generate
   full CRUD screens.
3. **Security in the database.** Every table has `org_id`. Row-level security enforces isolation and permissions,
   so the same rules hold no matter which client or adapter talks to it.

## Data flow

```
React screens ──► hooks (useList/useRow, live via subscribe)
                     │
                     ▼
              DataProvider  ── auth · table<T>() · storage · fn.call()
           ┌─────────┴─────────┐
   SupabaseAdapter         DemoAdapter            ← add RestAdapter / FirebaseAdapter / … here
   (PostgREST + RLS)       (localStorage)
```

## Multi-tenancy

| Concept | Table | Notes |
|---|---|---|
| Organisation (tenant) | `organizations` | plan, status, settings (currency, numbering, brand) |
| Branch | `clinics` | working hours, chairs |
| Staff | `memberships` | role, `clinic_ids` (null = all), `is_clinician`, commission |
| Role | `roles` | `permissions text[]`, editable matrix in Settings |
| Features | `org_features` | `enabled` + `config jsonb` per feature |
| Patients (portal) | `patients.user_id` | linked automatically on OTP sign-in by phone |
| Super admin | `profiles.is_superadmin` | `/hq`: orgs, plans, MRR, leads |

## Super-admin “View as” (impersonation)

`/hq/clinics` → pick a clinic → choose any team member or portal patient. The tenant context (`src/app/tenant.tsx`) then loads
*that* user’s membership, role, branches and feature flags, so menus, dashboards and permissions match theirs exactly. The view is
**read-only**: `src/data/index.ts` wraps the provider and rejects every write while impersonating. Each session is recorded with
`log_impersonation()` (super-admin-only SQL function) in the clinic’s audit log. State lives in `sessionStorage` (per tab), and signing
out always ends it.

## Moving off Supabase (when you need to)

Everything except `0003_supabase.sql` and `adapters/supabase.ts` is portable.

1. **Database.** Run `0001` and `0002` on any Postgres 15+ (Neon, RDS, Cloud SQL, self-hosted). RLS reads the user id
   from the standard PostgREST claim `request.jwt.claims.sub` (`app.uid()`), so it works behind PostgREST, or behind your own
   API if you `set_config('request.jwt.claims', …)` per request.
2. **API.** Either run PostgREST (the Supabase adapter keeps working with a different URL), or write
   `src/data/adapters/rest.ts` implementing `DataProvider` against your own API (Node/Go/…). Server functions map 1:1
   to the SQL functions `next_number`, `create_organization`, `public_clinic`, `public_slots`, `public_book`, `submit_lead`.
3. **Auth.** Implement `AuthPort` with your provider (Clerk, Auth0, Cognito, Firebase Auth, Keycloak). Mint JWTs whose `sub`
   is the profile id. Replace the `auth.users` trigger with a webhook that inserts into `profiles`.
4. **Storage.** Implement `StoragePort` with S3, R2 or GCS signed URLs; the path convention is `<org_id>/<patient_id>/<file>`.
5. **Realtime and cron.** `subscribe()` is optional (screens refetch on writes). Run `run-automations` from any scheduler.
6. Switch the app with `VITE_DATA_PROVIDER=rest`, adding one `case` in `src/data/index.ts`.

## Testing the security model

`supabase/migrations` was verified on PostgreSQL 16 with an automated scenario covering cross-clinic isolation (read and write),
role limits (front desk can't bill), patient-portal scoping, anonymous public booking (creates the patient and occupies the slot),
lead capture, atomic numbering and audit logging.

## Marketing site and SEO

`index.html` is static, pre-rendered HTML (crawlable without JavaScript) with a canonical URL, Open Graph and Twitter tags,
`hreflang` en-IN, and JSON-LD (`Organization`, `WebSite`, `SoftwareApplication` with INR offers, `FAQPage`). `robots.txt`
blocks app routes, and `sitemap.xml` lists the public pages. The app shell is `noindex`. Leads post to `submit_lead` and appear in
HQ → Leads. A `gtag('event','generate_lead')` hook fires if GA4 is installed.

After deploying, submit `https://dentosys.in/sitemap.xml` in Google Search Console and verify the domain there.
