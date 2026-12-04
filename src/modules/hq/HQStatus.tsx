/* HQ → System status (super admin only): is everything up? Checks run from this browser (website, database API, the public
   health URL) plus server detail from hq_system_status() (scheduled jobs, message sending, follow-ups, AI, tenants).
   The public health URL is what an uptime monitor polls to alert you. */
import { useCallback, useEffect, useState } from 'react'
import { Activity, CheckCircle2, Copy, RefreshCw, TriangleAlert, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import { SUPABASE_KEY, SUPABASE_URL } from '@/lib/env'
import { ago, cn, fmtDateTime } from '@/lib/utils'
import { Badge, Button, Card, CardHeader, PageHeader, Skeleton } from '@/components/ui/core'

interface Job { name: string; schedule: string; active: boolean; last_run: string | null; last_status: string | null; last_message: string | null; failed_24h: number; runs_24h: number }
interface Status {
  time: string; problems: string[]
  database: { version: string; size: string; connections: number }
  extensions: Record<string, boolean>; jobs: Job[]
  http_recent: { total: number; ok: number; failed: number } | null
  messages_24h: Record<string, number>; messaging_enabled_clinics: number
  follow_ups: { overdue: number; failed_24h: number; queued: number }
  ai: { key_in_vault: boolean; last_24h: Record<string, number>; last_answer: string | null }
  tenants: Record<string, number>
}
type Check = { name: string; ok: boolean | null; detail: string; ms?: number }

export const HEALTH_URL = 'https://dentosys.in/api/health'
const DIRECT_URL = SUPABASE_URL ? `${SUPABASE_URL}/rest/v1/rpc/health?apikey=${SUPABASE_KEY}` : ''

async function timed<T>(f: () => Promise<T>) { const t = performance.now(); const v = await f(); return { v, ms: Math.round(performance.now() - t) } }

export default function HQStatus() {
  const [s, setS] = useState<Status | null>(null)
  const [err, setErr] = useState('')
  const [checks, setChecks] = useState<Check[]>([])
  const [busy, setBusy] = useState(false)
  const [at, setAt] = useState<Date | null>(null)

  const run = useCallback(async () => {
    setBusy(true)
    const out: Check[] = []
    try { const r = await timed(() => fetch('/', { method: 'HEAD', cache: 'no-store' })); out.push({ name: 'Website', ok: r.v.ok, detail: r.v.ok ? 'dentosys.in is serving pages' : `HTTP ${r.v.status}`, ms: r.ms }) }
    catch (e) { out.push({ name: 'Website', ok: false, detail: (e as Error).message }) }
    try { const r = await timed(() => db.fn.call<Status>('hq_system_status', {})); setS(r.v); setErr(''); out.push({ name: 'Database API', ok: true, detail: 'Supabase is answering', ms: r.ms }) }
    catch (e) { setErr((e as Error).message); out.push({ name: 'Database API', ok: false, detail: (e as Error).message }) }
    if (db.name === 'demo') out.push({ name: 'Health URL', ok: null, detail: 'Demo mode: no server to check' })
    else {
      for (const [name, url] of [['Health URL (dentosys.in)', '/api/health'], ['Health URL (Supabase direct)', DIRECT_URL]] as const) {
        if (!url) continue
        try {
          const r = await timed(() => fetch(url, { cache: 'no-store' }))
          const body = await r.v.text()
          let msg = body; try { const j = JSON.parse(body); msg = j.message ?? j.status ?? body } catch { /* not json */ }
          out.push({ name, ok: r.v.ok, detail: r.v.ok ? 'Returns "ok": monitors will see it as up' : `HTTP ${r.v.status}: ${String(msg).slice(0, 200)}`, ms: r.ms })
        } catch (e) { out.push({ name, ok: false, detail: (e as Error).message }) }
      }
    }
    setChecks(out); setAt(new Date()); setBusy(false)
  }, [])
  useEffect(() => { void run(); const t = setInterval(() => void run(), 60_000); return () => clearInterval(t) }, [run])

  const down = checks.filter((c) => c.ok === false).length + (s?.problems.length ?? 0)
  const copy = (t: string) => void navigator.clipboard.writeText(t).then(() => toast.success('Copied'))
  const m = s?.messages_24h ?? {}
  const msgFailed = (m.failed ?? 0); const msgTotal = Object.values(m).reduce((a, b) => a + b, 0)

  return (
    <div>
      <PageHeader title="System status" subtitle={at ? `Checked ${fmtDateTime(at)} · refreshes every minute` : 'Checking…'}
        actions={<Button icon={<RefreshCw className={cn('size-4', busy && 'animate-spin')} />} onClick={() => void run()}>Check now</Button>} />

      <Card tint={!at ? 'plain' : down ? 'clay' : 'olive'} className="mb-3 flex items-center gap-4 p-5">
        {!at ? <Activity className="size-8 text-muted" /> : down ? <TriangleAlert className="size-8 text-clay" /> : <CheckCircle2 className="size-8 text-mint" />}
        <div><div className="text-xl font-medium">{!at ? 'Checking…' : down ? `${down} problem${down === 1 ? '' : 's'} found` : 'All systems running'}</div>
          {s?.problems.length ? <ul className="mt-1 list-disc pl-5 text-sm text-ink-2">{s.problems.map((p) => <li key={p}>{p}</li>)}</ul> : <div className="text-sm text-ink-2">Website, database, scheduled jobs and the health URL.</div>}
        </div>
      </Card>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card className="pb-3">
          <CardHeader title="Live checks" subtitle="Run from this browser" />
          <ul className="divide-y divide-line px-5">
            {checks.length === 0 ? <Skeleton className="my-4 h-24" /> : checks.map((c) => (
              <li key={c.name} className="flex items-start gap-3 py-3 text-sm">
                {c.ok === null ? <Activity className="mt-0.5 size-4 text-muted" /> : c.ok ? <CheckCircle2 className="mt-0.5 size-4 text-mint" /> : <XCircle className="mt-0.5 size-4 text-rose" />}
                <div className="min-w-0 flex-1"><div className="font-medium">{c.name}</div><div className="break-words text-xs text-muted">{c.detail}</div></div>
                {c.ms != null && <span className="text-xs text-muted num">{c.ms} ms</span>}
              </li>
            ))}
          </ul>
        </Card>

        <Card className="pb-5">
          <CardHeader title="Alerts on your phone" subtitle="Point a free uptime monitor at the health URL" />
          <div className="space-y-3 px-5 pt-3 text-sm">
            <p className="text-ink-2">Public page for people (no login, no data): <a className="text-accent-text underline-offset-2 hover:underline" href="/status" target="_blank" rel="noreferrer">dentosys.in/status</a>. For monitors, use this URL:</p>
            <div className="flex items-center gap-2 rounded-xl bg-[rgb(var(--line)/0.05)] p-2.5"><code className="flex-1 truncate font-mono text-xs">{HEALTH_URL}</code><Button size="sm" variant="ghost" icon={<Copy className="size-3.5" />} onClick={() => copy(HEALTH_URL)}>Copy</Button></div>
            <p className="text-ink-2">It answers <b>200</b> with <code className="font-mono text-xs">"status":"ok"</code> when the database and scheduled jobs (reminders, follow-ups) are fine, and an <b>error code</b> with the reason when they aren't. It shows no clinic or patient data.</p>
            <ol className="list-decimal space-y-1 pl-5 text-ink-2">
              <li>Create a free monitor in UptimeRobot, Better Stack or similar: type <b>HTTP(s)</b>, every 5 minutes.</li>
              <li>Paste the URL. Optionally add a keyword check for <code className="font-mono text-xs">ok</code>.</li>
              <li>Pick where alerts go: email, WhatsApp, Telegram or the monitor's app.</li>
            </ol>
            {DIRECT_URL && <details className="text-xs text-muted"><summary className="cursor-pointer">Backup URL (straight to Supabase, works even if the website is down)</summary><div className="mt-2 flex items-center gap-2"><code className="flex-1 break-all font-mono">{DIRECT_URL}</code><Button size="sm" variant="ghost" icon={<Copy className="size-3.5" />} onClick={() => copy(DIRECT_URL)} aria-label="Copy backup URL" /></div></details>}
          </div>
        </Card>

        <Card className="pb-3 lg:col-span-2">
          <CardHeader title="Scheduled jobs" subtitle="pg_cron in the database" />
          {err ? <p className="px-5 py-4 text-sm text-rose">{err}</p> : !s ? <Skeleton className="mx-5 my-4 h-24" /> : s.jobs.length === 0 ? <p className="px-5 py-4 text-sm text-muted">No jobs found{s.extensions.pg_cron ? '' : ': pg_cron is not enabled'}.</p> : (
            <div className="overflow-x-auto px-5"><table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-muted"><th className="py-2 font-normal">Job</th><th className="font-normal">Schedule</th><th className="font-normal">Last run</th><th className="font-normal">Result</th><th className="text-right font-normal">Runs / failed (24 h)</th></tr></thead>
              <tbody>{s.jobs.map((j) => (
                <tr key={j.name} className="border-t hairline">
                  <td className="py-2.5 font-medium">{j.name.replace('dentosys-', '')}{!j.active && <Badge tone="rose" className="ml-2">paused</Badge>}</td>
                  <td className="font-mono text-xs">{j.schedule}</td>
                  <td className="text-ink-2">{j.last_run ? ago(j.last_run) : 'not yet'}</td>
                  <td>{j.last_status ? <Badge tone={j.last_status === 'succeeded' ? 'mint' : j.last_status === 'failed' ? 'rose' : 'neutral'} dot>{j.last_status}</Badge> : '—'}{j.last_status === 'failed' && j.last_message && <div className="mt-1 max-w-md truncate text-xs text-rose" title={j.last_message}>{j.last_message}</div>}</td>
                  <td className="text-right num">{j.runs_24h} / <span className={j.failed_24h ? 'text-rose' : ''}>{j.failed_24h}</span></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </Card>

        {s && <>
          <Tile title="Messages (24 h)" bad={msgTotal > 4 && msgFailed / msgTotal > 0.3} rows={[
            ['Sent / delivered', (m.sent ?? 0) + (m.delivered ?? 0)], ['Failed', msgFailed], ['Queued (sending off)', m.queued ?? 0],
            ['Clinics with sending on', s.messaging_enabled_clinics],
            ...(s.http_recent ? [['Provider calls (last few hours)', `${s.http_recent.ok} ok · ${s.http_recent.failed} failed`] as [string, string]] : []),
          ]} />
          <Tile title="Follow-ups" bad={s.follow_ups.overdue > 0} rows={[['Queued', s.follow_ups.queued], ['Overdue (should have sent)', s.follow_ups.overdue], ['Failed (24 h)', s.follow_ups.failed_24h]]} />
          <Tile title="AI" bad={!s.ai.key_in_vault && !s.ai.last_answer} rows={[
            ['Key in Vault', s.ai.key_in_vault ? 'yes' : 'no (Edge Function secrets?)'], ['Answered (24 h)', s.ai.last_24h.answered ?? 0],
            ['Errors (24 h)', s.ai.last_24h.error ?? 0], ['Off-topic (24 h)', s.ai.last_24h.off_topic ?? 0], ['Last answer', s.ai.last_answer ? ago(s.ai.last_answer) : '—'],
          ]} />
          <Tile title="Database" rows={[['Postgres', s.database.version], ['Size', s.database.size], ['Connections', s.database.connections],
            ...Object.entries(s.extensions).map(([k, v]) => [k, v ? 'on' : 'off'] as [string, string])]} />
          <Tile title="Clinics" rows={[['Total', s.tenants.clinics], ['Active', s.tenants.active], ['On trial', s.tenants.trial], ['New this week', s.tenants.signups_7d], ['Appointments today', s.tenants.appointments_today], ['New leads', s.tenants.leads_new]]} />
        </>}
      </div>
    </div>
  )
}

function Tile({ title, rows, bad }: { title: string; rows: [string, string | number][]; bad?: boolean }) {
  return (
    <Card tint={bad ? 'clay' : 'plain'} className="p-5">
      <div className="label mb-2 flex items-center gap-1.5">{bad && <TriangleAlert className="size-3.5 text-clay" />}{title}</div>
      <dl className="space-y-1.5 text-sm">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="text-ink-2">{k}</dt><dd className="font-medium num">{v}</dd></div>)}</dl>
    </Card>
  )
}
