import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { addMonths, format, startOfMonth, subMonths, isBefore, parseISO } from 'date-fns'
import { db } from '@/data'
import { useEffect, useState } from 'react'
import type { Lead, Organization, Subscription } from '@/data/types'
import { money, sum, fmtDate } from '@/lib/utils'
import { Badge, Card, CardHeader, PageHeader, Stagger, Stat } from '@/components/ui/core'
import { AnimatedNumber, BarChart, Donut } from '@/components/ui/charts'
import { fmtPhone } from '@/lib/phone'

export default function HQ() {
  const nav = useNavigate()
  const [orgs, setOrgs] = useState<Organization[]>([])
  const [subs, setSubs] = useState<Subscription[]>([])
  const [leads, setLeads] = useState<Lead[]>([])
  useEffect(() => { void Promise.all([db.table('organizations').list(), db.table('subscriptions').list(), db.table('leads').list({ order: [{ column: 'created_at', ascending: false }] })]).then(([o, s, l]) => { setOrgs(o.rows); setSubs(s.rows); setLeads(l.rows) }) }, [])
  const mrr = sum(subs.filter((s) => s.status === 'active').map((s) => (s.interval === 'year' ? s.amount * 0.8 : s.amount)))
  const growth = useMemo(() => Array.from({ length: 12 }, (_, i) => { const m = addMonths(startOfMonth(subMonths(new Date(), 11)), i); return { label: format(m, 'MMM'), value: orgs.filter((o) => o.created_at && isBefore(parseISO(o.created_at), addMonths(m, 1))).length, highlight: i === 11 } }), [orgs])
  const plans = ['starter', 'growth', 'enterprise'].map((p, i) => ({ label: p, value: orgs.filter((o) => o.plan === p).length, color: ['#8DB0E3', '#D2F26B', '#B9A3F7'][i] }))
  return (
    <div>
      <PageHeader title="DentoSys HQ" subtitle="Platform health across every clinic" />
      <Stagger className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card tint="blue" className="p-5"><div className="text-xs text-ink-2">MRR</div><div className="mt-1 text-2xl font-medium"><AnimatedNumber value={mrr} format={(n) => money(n)} /></div><div className="text-[11px] text-ink-2">ARR {money(mrr * 12, { compact: true })}</div></Card>
        <Card tint="olive" className="p-5"><Stat label="Organisations" value={orgs.length} hint={`${orgs.filter((o) => o.status === 'active').length} active`} /></Card>
        <Card tint="clay" className="p-5"><Stat label="Trials" value={orgs.filter((o) => o.status === 'trial').length} hint={`${orgs.filter((o) => o.status === 'past_due').length} past due`} /></Card>
        <Card className="cursor-pointer p-5" onClick={() => nav('/hq/leads')}><Stat label="New leads" value={leads.filter((l) => l.status === 'new').length} hint={`${leads.length} total`} /></Card>
      </Stagger>
      <div className="mt-3 grid gap-3 lg:grid-cols-[1.6fr_1fr]">
        <Card className="pb-5"><CardHeader title="Organisations (cumulative)" /><div className="px-5 pt-4"><BarChart data={growth} /></div></Card>
        <Card className="pb-5"><CardHeader title="Plan mix" /><div className="flex items-center gap-6 px-5 pt-4"><Donut data={plans} size={140} center={<div className="text-xl font-medium">{orgs.length}</div>} /><div className="space-y-1.5 text-sm">{plans.map((p) => <div key={p.label} className="flex items-center gap-2 capitalize"><span className="size-2 rounded-full" style={{ background: p.color }} />{p.label} <span className="text-muted num">{p.value}</span></div>)}</div></div></Card>
      </div>
      <Card className="mt-3 pb-3"><CardHeader title="Latest leads from dentosys.in" />
        <div className="mt-2 divide-y divide-[rgb(var(--line)/0.07)] px-2">{leads.slice(0, 6).map((l) => <div key={l.id} className="flex items-center gap-3 px-3 py-2.5 text-sm"><div className="flex-1"><div className="font-medium">{l.name} <span className="text-muted">· {l.clinic_name}</span></div><div className="text-xs text-muted">{l.city} · {fmtPhone(l.phone)} · {fmtDate(l.created_at)}</div></div><Badge tone="violet">{l.plan}</Badge><Badge tone={l.status === 'new' ? 'accent' : l.status === 'won' ? 'mint' : 'neutral'}>{l.status}</Badge></div>)}</div>
      </Card>
    </div>
  )
}
