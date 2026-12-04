import { useState } from 'react'
import { motion } from 'framer-motion'
import { Check } from 'lucide-react'
import { toast } from 'sonner'
import { useTenant } from '@/app/tenant'
import { PLANS, planByKey } from '@/config/plans'
import { useList } from '@/lib/hooks'
import { useAiQuota } from '@/lib/ai'
import { cn, money } from '@/lib/utils'
import { Badge, Button, Card, PageHeader, Progress } from '@/components/ui/core'
import { Tabs } from '@/components/ui/overlay'

export default function Subscription() {
  const { org, clinics, members, updateOrg, has } = useTenant()
  const [cycle, setCycle] = useState<'monthly' | 'yearly'>('yearly')
  const patients = useList('patients', { limit: 1 }).count
  const plan = planByKey[org?.plan ?? 'starter']
  const { quota } = useAiQuota(has('ai'))
  const usage = [
    { label: 'Branches', used: clinics.length, max: plan.limits.clinics },
    { label: 'Team members', used: members.length, max: plan.limits.staff },
    { label: 'Patients', used: patients, max: plan.limits.patients },
    ...(quota ? [{ label: `AI requests today${org?.status === 'trial' ? ' (trial)' : ''}`, used: quota.used, max: quota.limit }] : []),
  ]
  return (
    <div>
      <PageHeader title="Plan & billing" subtitle={<>You're on <b className="text-ink">{plan.name}</b> · status <Badge tone={org?.status === 'active' ? 'mint' : 'cream'}>{org?.status}</Badge></>} />
      <Card className="mb-4 grid gap-5 p-5 sm:grid-cols-2 lg:grid-cols-4">
        {usage.map((u) => <div key={u.label}><div className="flex justify-between text-sm"><span className="text-muted">{u.label}</span><span className="num">{u.used}{u.max ? ` / ${u.max}` : ' · unlimited'}</span></div><Progress className="mt-2" value={u.max ? (u.used / u.max) * 100 : 8} color={u.max && u.used / u.max > 0.85 ? 'rgb(var(--clay))' : undefined} /></div>)}
      </Card>
      <Tabs id="cycle" className="mb-4" value={cycle} onChange={setCycle} items={[{ value: 'monthly', label: 'Monthly' }, { value: 'yearly', label: 'Yearly · save 20%' }]} />
      <div className="grid gap-3 lg:grid-cols-3">
        {PLANS.map((p, i) => {
          const current = p.key === org?.plan
          return (
            <motion.div key={p.key} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.07 }}>
              <Card tint={p.featured ? 'olive' : 'plain'} className={cn('flex h-full flex-col p-6', current && 'ring-2 ring-accent')}>
                <div className="flex items-center justify-between"><div className="text-lg font-medium">{p.name}</div>{p.featured && <Badge tone="accent">Most popular</Badge>}</div>
                <div className="text-sm text-muted">{p.tagline}</div>
                <div className="mt-4 text-3xl font-medium num">{money(cycle === 'yearly' ? p.yearly : p.monthly)}<span className="text-sm text-muted">/mo</span></div>
                <ul className="mt-5 flex-1 space-y-2 text-sm">{p.highlights.map((h) => <li key={h} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-accent-text" />{h}</li>)}</ul>
                <Button className="mt-6 w-full justify-center" variant={current ? 'secondary' : 'primary'} disabled={current} onClick={() => void updateOrg({ plan: p.key }).then(() => toast.success(`Switched to ${p.name}. Razorpay checkout runs here in production.`))}>{current ? 'Current plan' : `Switch to ${p.name}`}</Button>
              </Card>
            </motion.div>
          )
        })}
      </div>
    </div>
  )
}
