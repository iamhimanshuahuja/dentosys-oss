# Scaling DentoSys to 1 million users

"Users" here means the people who sign in across all clinics (staff and patients) plus the records behind them. Rough target: 1M patient records per year across a few thousand clinics, and tens of thousands of staff logins. The list is ordered by when each change is needed. Nothing below is built yet unless marked as already in place.

## Phase 0: fix before growth (now, a few hundred clinics)

1. **Make patient phone matching cheap.** `app.my_patient_ids()` (migration 0017) matches `right(regexp_replace(p.phone,'\D','','g'),10)` on every patient row. At 1M rows this scans the table on every portal query. Add a stored, indexed `phone_last10` column, maintained by the existing `norm_phone` trigger, and index it. Do the same for `lower(email)`.
2. **Stop the browser sending campaigns one patient at a time.** `sendBulk` in `src/modules/comms/Messages.tsx` loops over patients and calls `send_message` once each, from the browser. A 5,000-patient campaign is 5,000 round trips and fails halfway if the tab closes. Move it to one server call that queues the work (a `campaign_jobs` table plus a worker), and show progress from the table.
3. **Reports must aggregate in the database.** Reports (`src/modules/reports/Reports.tsx`) download every payment, invoice, appointment and patient in the period and sum them in the browser. PostgREST returns at most 1,000 rows per request by default, so large clinics see silently truncated numbers. Replace with SQL functions or views that return the totals per bucket, plus the lists needed for the tables.
4. **Page every list.** Screens that load "all rows" (Reports, Patients search, Messages, Billing) need cursor paging, with totals computed by the database.
5. **Cut the 45-second background refetch.** `src/lib/hooks.ts` refetches every open list every 45 seconds and on every tab focus. With 50 open screens across clinics this is most of the database load. Keep realtime for the few lists that must be live (queue, calendar today), and make the rest refresh on user action or on a longer interval.
6. **Trim realtime publication.** Migration 0005 publishes about 40 tables to realtime. Every write fans out to every subscriber whose screen is open. Publish only the tables a live screen subscribes to (queue, calendar, notifications).

## Phase 1: 10k to 100k patients

7. **Indexes for the real queries.** Add composite indexes on `(org_id, clinic_id, starts_at)` for appointments, `(org_id, issued_on)` and `(org_id, balance)` for invoices, `(org_id, received_on)` for payments, `(org_id, spent_on)` for expenses, `(org_id, sent_at)` for message logs, and `(org_id, created_at)` for patients. Check each with `EXPLAIN ANALYZE` on a copy of production data.
8. **Full-text search for patients.** The GIN index on the name, phone and code expression works, but phone and code searches with `ilike` do not use it. Use trigram indexes (`pg_trgm`) for partial matches.
9. **RLS cost.** Policies call `app.has_perm(...)` and `app.is_member(...)` per row. Use `(select app.uid())` and wrap membership lookups in `(select ...)` so Postgres evaluates them once per statement, and index `memberships (user_id, org_id, is_active)`.
10. **Retention and archival.** `audit_logs`, `message_logs`, `ai_chat_logs` and `payments` grow forever. Partition `message_logs` and `audit_logs` by month, drop or archive old partitions on a schedule, and keep the 30-day AI log rule (already in migration 0009).
11. **Scheduled jobs that scan everything.** `app.run_automations()` (every 5 minutes) and the follow-up and visit-roll jobs look across every organisation. Shard them by org, keep a `last_run` checkpoint per org, and skip orgs with no active automations.
12. **Connection pooling.** Use Supabase's pooled connection string for the Edge Functions (`ai`, `send-message`, `run-automations`, `mcp`) and set a max connection budget per function.
13. **Edge Function timeouts and retries.** Messaging provider calls, the AI call and the bulk jobs need timeouts, idempotency keys and a dead-letter state, so a provider outage does not create duplicate messages or stuck rows.
14. **Storage.** X-rays and scans are large. Serve them through signed URLs with a CDN, enforce per-clinic storage quotas, and move cold files to cheaper storage after a set age.

## Phase 2: 100k to 1M

15. **Read replicas for reporting.** Run reports and exports against a read replica, so clinic staff writes are not slowed by a dashboard.
16. **Precomputed summaries.** Daily totals per clinic (collections, billed, visits, new patients, message counts) in a summary table, updated by the writes that change them. Dashboards and reports read from there.
17. **Per-tenant sizing.** Put very large chains on their own database or project, and keep small clinics pooled. Route by `org_id` through a small directory table. Keep the schema identical so the app does not change.
18. **Queue for every external call.** WhatsApp, SMS, email, UPI callbacks, Google-style review requests and AI calls go through one queue with rate limits per provider and per clinic. The provider's own limits then never become our outage.
19. **Rate limits and abuse controls.** Public booking (`public_book`), lead forms, OTP requests (per phone and per IP), the MCP endpoint and AI requests need rate limits, with CAPTCHA on the public forms when they are attacked.
20. **Public key handling.** Clinic portal and booking links use random keys (`portal_key`, share tokens). Keep them unguessable, and add expiry for the share tokens on invoices and prescriptions.
21. **Observability.** Per-clinic error and latency dashboards, slow query logging, alerts on message failure rate and AI quota errors, and tracing from the browser through the Edge Function to the database.
22. **Backups and recovery.** Point-in-time recovery on, tested restores every quarter, and a documented recovery time per tier. The 30-day backup purge in the privacy policy must match the backup schedule.
23. **Load testing.** Before each phase, replay a realistic mix (morning booking rush, 1,000 concurrent portal sign-ins, a 10,000-message campaign) against a staging project. Record the numbers in this file.
24. **Compliance at scale.** Data-subject requests (access, erasure) need a tracked workflow with deadlines, not ad-hoc SQL. Sub-processor changes need notice. The DPDP grievance route in the privacy policy needs an owner and a log.

## Already in place (helps at scale)

- Row-level security on every tenant table, so no query can read another clinic's rows even when it is slow.
- Server-side messaging through `app.dispatch` and pg_net, so API keys never reach the browser.
- Per-org daily AI allowance enforced in the database.
- Realtime and polling are in the client hooks, so screens refresh without a page reload.
- The public booking page reads only the data it needs through RPCs (`public_clinic`, `public_slots`).

## What to measure first

- p95 latency of the 10 most-used queries (calendar day view, patient search, invoice list, portal home).
- Rows returned per report request, and whether any request hit the 1,000-row cap.
- Messages queued vs delivered per hour, per provider.
- Realtime messages per minute per clinic.
- Database CPU and connection count at the busiest hour of the day.

Decide the next phase from these numbers, not from the list above.
