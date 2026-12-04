/* Public status page: dentosys.in/status. No login, no clinic or patient data, just up/down per component.
   Uptime monitors should poll /api/health (JSON, error status when down); this page is for people. */
import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, RefreshCw, TriangleAlert, XCircle } from 'lucide-react'
import { db } from '@/data'
import { Logo } from '@/components/ui/Logo'
import { cn, fmtDateTime } from '@/lib/utils'

interface Comp { key: string; name: string; ok: boolean }
interface PublicStatus { status: 'ok' | 'degraded'; time: string; components: Comp[] }

export default function StatusPage() {
  const [s, setS] = useState<PublicStatus | null>(null)
  const [dbDown, setDbDown] = useState(false)
  const [busy, setBusy] = useState(false)
  const [at, setAt] = useState<Date | null>(null)
  const load = useCallback(async () => {
    setBusy(true)
    try { setS(await db.fn.call<PublicStatus>('public_status', {})); setDbDown(false) } catch { setDbDown(true); setS(null) }
    setAt(new Date()); setBusy(false)
  }, [])
  useEffect(() => { document.title = 'DentoSys status'; void load(); const t = setInterval(() => void load(), 60_000); return () => clearInterval(t) }, [load])

  const comps: Comp[] = [{ key: 'web', name: 'Website & app', ok: true }, ...(s?.components ?? (dbDown ? [{ key: 'database', name: 'Database & sign-in', ok: false }] : []))]
  const allOk = !!at && !dbDown && s?.status === 'ok'
  return (
    <div className="min-h-dvh px-4 py-10">
      <div className="app-backdrop" />
      <div className="mx-auto max-w-xl">
        <div className="mb-8 flex items-center justify-between"><a href="/"><Logo tag={false} /></a><button onClick={() => void load()} className="flex items-center gap-1.5 text-sm text-muted hover:text-ink"><RefreshCw className={cn('size-4', busy && 'animate-spin')} />Refresh</button></div>
        <div className={cn('card flex items-center gap-4 p-6', !at ? '' : allOk ? 'bg-mint/10' : 'bg-clay/10')}>
          {!at ? <RefreshCw className="size-9 animate-spin text-muted" /> : allOk ? <CheckCircle2 className="size-9 text-mint" /> : <TriangleAlert className="size-9 text-clay" />}
          <div><h1 className="text-2xl font-medium">{!at ? 'Checking…' : allOk ? 'All systems running' : 'Some services have a problem'}</h1>
            <p className="text-sm text-muted">{at ? `Checked ${fmtDateTime(at)} · updates every minute` : ' '}</p></div>
        </div>
        <ul className="card mt-4 divide-y divide-line p-0">
          {comps.map((c) => (
            <li key={c.key} className="flex items-center gap-3 px-5 py-4">
              <span className="flex-1 font-medium">{c.name}</span>
              {c.ok ? <span className="flex items-center gap-1.5 text-sm text-mint"><CheckCircle2 className="size-4" />Running</span> : <span className="flex items-center gap-1.5 text-sm text-rose"><XCircle className="size-4" />Problem</span>}
            </li>
          ))}
        </ul>
        <p className="mt-6 text-center text-xs text-muted">For automatic alerts, point an uptime monitor at <code className="font-mono">https://dentosys.in/api/health</code>.</p>
      </div>
    </div>
  )
}
