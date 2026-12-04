/* HQ → AI history: every Ask AI question and patient brief from the last 30 days (migration 0009, super admin only).
   Use it to review answers, spot misuse (off-topic questions) and see which clinics use AI. */
import { useMemo, useState } from 'react'
import { format, subDays } from 'date-fns'
import { motion } from 'framer-motion'
import { Search, Sparkles } from 'lucide-react'
import type { AiChatLog } from '@/data/types'
import { useList } from '@/lib/hooks'
import { cn, fmtDate } from '@/lib/utils'
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui/core'
import { BarChart, HBar } from '@/components/ui/charts'
import { Input, Select } from '@/components/ui/form'

const STATUS: Record<AiChatLog['status'], { label: string; tone: 'mint' | 'clay' | 'rose' | 'cream' }> = {
  answered: { label: 'Answered', tone: 'mint' }, off_topic: { label: 'Off-topic', tone: 'clay' },
  error: { label: 'Error', tone: 'rose' }, limit: { label: 'Limit reached', tone: 'cream' },
}

export default function HQAi() {
  const since = subDays(new Date(), 30).toISOString()
  const { rows, loading } = useList('ai_chat_logs', { filters: [{ column: 'created_at', op: 'gte', value: since }], order: [{ column: 'created_at', ascending: false }], limit: 2000 }, { scope: 'none' })
  const orgs = useList('organizations', {}, { scope: 'none' }).rows
  const orgName = useMemo(() => Object.fromEntries(orgs.map((o) => [o.id, o.name])), [orgs])
  const [q, setQ] = useState(''), [org, setOrg] = useState(''), [kind, setKind] = useState(''), [status, setStatus] = useState('')
  const [open, setOpen] = useState<string | null>(null)

  const list = useMemo(() => rows.filter((r) => (!org || r.org_id === org) && (!kind || r.kind === kind) && (!status || r.status === status)
    && (!q || `${r.question ?? ''} ${r.answer ?? ''} ${r.member_name ?? ''}`.toLowerCase().includes(q.toLowerCase()))), [rows, org, kind, status, q])

  const count = (s: AiChatLog['status']) => rows.filter((r) => r.status === s).length
  const offPct = rows.length ? Math.round((count('off_topic') / rows.length) * 100) : 0
  const days = useMemo(() => Array.from({ length: 30 }, (_, i) => {
    const d = format(subDays(new Date(), 29 - i), 'yyyy-MM-dd')
    return { label: format(subDays(new Date(), 29 - i), 'd'), value: rows.filter((r) => r.created_at?.slice(0, 10) === d).length, highlight: i === 29 }
  }), [rows])
  const byOrg = useMemo(() => {
    const m: Record<string, { n: number; off: number }> = {}
    rows.forEach((r) => { m[r.org_id] ??= { n: 0, off: 0 }; m[r.org_id].n++; if (r.status === 'off_topic') m[r.org_id].off++ })
    return Object.entries(m).sort((a, b) => b[1].n - a[1].n).slice(0, 6)
  }, [rows])
  const maxOrg = byOrg[0]?.[1].n ?? 1

  return (
    <div>
      <PageHeader title="AI history" subtitle="Ask AI questions and patient briefs from every clinic over the last 30 days. Older entries are deleted automatically." />
      <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Requests (30 days)" value={rows.length} />
        <Kpi label="Answered" value={count('answered')} />
        <Kpi label="Off-topic" value={count('off_topic')} sub={`${offPct}% of requests`} warn={offPct >= 20} />
        <Kpi label="Errors / limit reached" value={count('error') + count('limit')} warn={count('error') > 0} />
      </div>
      <div className="mb-3 grid gap-3 lg:grid-cols-[1.6fr_1fr]">
        <Card className="p-5"><div className="mb-3 text-sm">Requests per day</div><BarChart data={days} height={150} /></Card>
        <Card className="p-5">
          <div className="mb-3 text-sm">Top clinics</div>
          {byOrg.length ? <div className="space-y-3">{byOrg.map(([id, v]) => <HBar key={id} label={orgName[id] ?? 'Clinic'} sub={v.off ? `${v.off} off-topic` : undefined} value={v.n} max={maxOrg} color="rgb(var(--accent))" right={String(v.n)} />)}</div>
            : <div className="text-sm text-muted">No AI use yet.</div>}
        </Card>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" /><Input className="!pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search questions, answers, people" /></div>
        <Select className="!w-auto" value={org} onChange={(e) => setOrg(e.target.value)} placeholder="All clinics" options={orgs.map((o) => ({ value: o.id, label: o.name }))} />
        <Select className="!w-auto" value={kind} onChange={(e) => setKind(e.target.value)} placeholder="Chat & briefs" options={[{ value: 'chat', label: 'Ask AI chat' }, { value: 'summary', label: 'Patient briefs' }]} />
        <Select className="!w-auto" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="Any result" options={Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label }))} />
        <span className="ml-auto text-xs text-muted">{list.length} of {rows.length}</span>
      </div>
      {!loading && list.length === 0 ? <Card><EmptyState icon={<Sparkles />} title="Nothing here" body="AI questions and briefs from all clinics appear here for 30 days." /></Card> : (
        <Card className="divide-y divide-[rgb(var(--line)/0.07)] overflow-hidden">
          {list.slice(0, 300).map((r, i) => (
            <motion.button key={r.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(i, 12) * 0.02 }}
              onClick={() => setOpen(open === r.id ? null : r.id)} className="block w-full px-5 py-3.5 text-left hover:bg-[rgb(var(--line)/0.03)]">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                <span>{fmtDate(r.created_at, 'd MMM, h:mm a')}</span>·<span className="text-ink-2">{orgName[r.org_id] ?? 'Clinic'}</span>·<span>{r.member_name ?? 'Unknown'}</span>
                <Badge tone={r.kind === 'chat' ? 'sky' : 'violet'}>{r.kind === 'chat' ? 'Ask AI' : 'Brief'}</Badge>
                <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                {r.ms != null && <span>{(r.ms / 1000).toFixed(1)} s</span>}
              </div>
              <div className={cn('mt-1 text-sm', open === r.id ? '' : 'line-clamp-1')}>{r.kind === 'chat' ? r.question : `Patient brief${r.patient_codes?.length ? ` · ${r.patient_codes.join(', ')}` : ''}`}</div>
              {open === r.id && r.answer && <div className="mt-2 whitespace-pre-wrap rounded-2xl glass px-3.5 py-2.5 text-sm text-ink-2">{r.answer}</div>}
            </motion.button>
          ))}
        </Card>
      )}
    </div>
  )
}

function Kpi({ label, value, sub, warn }: { label: string; value: number; sub?: string; warn?: boolean }) {
  return <Card className="p-4"><div className="text-xs text-muted">{label}</div><div className={cn('mt-1 text-2xl font-medium num', warn && 'text-clay')}>{value}</div>{sub && <div className="text-xs text-muted">{sub}</div>}</Card>
}
