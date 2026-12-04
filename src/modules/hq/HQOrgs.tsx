import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { CalendarPlus, ChevronRight, Eye, PencilLine, Search, ShieldCheck, UserRound } from 'lucide-react'
import { toast } from 'sonner'
import { db, onDataChange, rawDb } from '@/data'
import type { Clinic, Membership, Organization, Patient, Role } from '@/data/types'
import { fmtDate, fullName } from '@/lib/utils'
import { planByKey } from '@/config/plans'
import { setImpersonationEdit, startImpersonation } from '@/app/impersonation'
import { useSession } from '@/app/session'
import { Avatar, Badge, Button, Card, PageHeader } from '@/components/ui/core'
import { Drawer, Menu, Tabs } from '@/components/ui/overlay'
import { Select } from '@/components/ui/form'
import { fmtPhone } from '@/lib/phone'

export default function HQOrgs() {
  const [orgs, setOrgs] = useState<Organization[]>([])
  const [open, setOpen] = useState<Organization | null>(null)
  const load = () => void db.table('organizations').list({ order: [{ column: 'created_at', ascending: false }] }).then((r) => setOrgs(r.rows))
  useEffect(() => { load(); return onDataChange((t) => { if (t === 'organizations' || t === '*') load() }) }, [])
  const extend = (o: Organization, days: number) => {
    const base = o.trial_ends_at && new Date(o.trial_ends_at) > new Date() ? new Date(o.trial_ends_at) : new Date()
    return set(o, { status: 'trial', trial_ends_at: new Date(base.getTime() + days * 864e5).toISOString().slice(0, 10) })
  }
  const set = async (o: Organization, patch: Partial<Organization>) => { await db.table('organizations').update(o.id, patch); toast.success(`${o.name} updated`); load() }
  return (
    <div>
      <PageHeader title="Organisations" subtitle={`${orgs.length} clinics on DentoSys · click a clinic to view as any of its users`} />
      <Card className="divide-y divide-[rgb(var(--line)/0.07)] overflow-hidden">
        {orgs.map((o, i) => (
          <motion.div key={o.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: i * 0.03 }} className="flex flex-wrap items-center gap-4 px-5 py-3.5">
            <button onClick={() => setOpen(o)} className="flex min-w-[12rem] flex-1 items-center gap-4 text-left">
              <Avatar name={o.name} size={38} />
              <div className="min-w-0 flex-1"><div className="font-medium">{o.name}</div><div className="text-xs text-muted">/{o.slug} · since {fmtDate(o.created_at)}{o.trial_ends_at && ` · trial ends ${fmtDate(o.trial_ends_at)}`}</div></div>
            </button>
            <Badge tone={o.status === 'active' ? 'mint' : o.status === 'trial' ? 'accent' : o.status === 'past_due' ? 'clay' : 'rose'}>{o.status.replace('_', ' ')}</Badge>
            <Select aria-label={`Plan for ${o.name}`} className="!w-36 !py-1.5" value={o.plan} onChange={(e) => void set(o, { plan: e.target.value as Organization['plan'] })} options={(['starter', 'growth', 'enterprise'] as const).map((p) => ({ value: p, label: planByKey[p].name }))} />
            <Select aria-label={`Status for ${o.name}`} className="!w-36 !py-1.5" value={o.status} onChange={(e) => void set(o, { status: e.target.value as Organization['status'] })} options={['trial', 'active', 'past_due', 'suspended', 'cancelled'].map((s) => ({ value: s, label: s.replace('_', ' ') }))} />
            {(o.status === 'trial' || o.status === 'past_due' || o.status === 'suspended') && <Menu trigger={<Button size="sm" icon={<CalendarPlus className="size-4" />}>Extend trial</Button>} items={[7, 14, 30].map((d) => ({ label: `+${d} days`, onClick: () => void extend(o, d) }))} />}
            <Button size="sm" variant="ghost" icon={<Eye className="size-4" />} onClick={() => setOpen(o)}>View as…</Button>
          </motion.div>
        ))}
      </Card>
      <ViewAsDrawer org={open} onClose={() => setOpen(null)} />
    </div>
  )
}

function ViewAsDrawer({ org, onClose }: { org: Organization | null; onClose: () => void }) {
  const nav = useNavigate()
  const { session } = useSession()
  const [tab, setTab] = useState<'staff' | 'patients'>('staff')
  const [q, setQ] = useState('')
  const [members, setMembers] = useState<Membership[]>([])
  const [roles, setRoles] = useState<Record<string, Role>>({})
  const [clinics, setClinics] = useState<Record<string, Clinic>>({})
  const [patients, setPatients] = useState<Patient[]>([])

  useEffect(() => {
    if (!org) return
    setQ(''); setTab('staff')
    const f = [{ column: 'org_id', op: 'eq' as const, value: org.id }]
    void Promise.all([db.table('memberships').list({ filters: f, order: [{ column: 'full_name' }] }), db.table('roles').list({ filters: f }), db.table('clinics').list({ filters: f }),
      db.table('patients').list({ filters: [...f, { column: 'user_id', op: 'notnull', value: null }] })])
      .then(([m, r, c, p]) => { setMembers(m.rows); setRoles(Object.fromEntries(r.rows.map((x) => [x.id, x]))); setClinics(Object.fromEntries(c.rows.map((x) => [x.id, x]))); setPatients(p.rows.filter((x) => x.user_id)) })
  }, [org])

  const list = useMemo(() => members.filter((m) => !q || `${m.full_name} ${m.email} ${roles[m.role_id]?.name}`.toLowerCase().includes(q.toLowerCase())), [members, q, roles])
  const pats = useMemo(() => patients.filter((p) => !q || `${fullName(p)} ${p.phone}`.toLowerCase().includes(q.toLowerCase())), [patients, q])

  const viewAs = async (target: { user_id: string; name: string; role: string; kind: 'staff' | 'patient' }, edit = false) => {
    if (!org) return
    // audit trail (always recorded)
    try { await rawDb.fn.call('log_impersonation', { org_id: org.id, target_user_id: target.user_id, target_name: edit ? `${target.name} — editing enabled` : target.name, actor_name: session?.user.full_name }) } catch { /* logging must never block support */ }
    startImpersonation({ ...target, org_id: org.id, org_name: org.name })
    if (edit) setImpersonationEdit(true)
    localStorage.removeItem('dentosys.clinic')
    toast.success(`Now ${edit ? 'editing' : 'viewing'} as ${target.name}`, { description: edit ? 'Changes are saved to the live clinic and audited under your account.' : 'Read-only. Switch on editing from the bar at the top.' })
    nav(target.kind === 'patient' ? '/portal' : '/app')
  }

  return (
    <Drawer open={!!org} onClose={onClose} width={560} title={org ? `View ${org.name} as…` : ''} subtitle="See exactly what each person sees. “View” is read-only; “View & edit” lets you make changes for the clinic. Both are audited.">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs id="viewas" size="sm" value={tab} onChange={setTab} items={[{ value: 'staff', label: 'Team', count: members.length }, { value: 'patients', label: 'Portal patients', count: patients.length }]} />
        <div className="relative flex-1"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" className="field !rounded-full !py-2 pl-9" /></div>
      </div>
      <div className="space-y-2">
        {tab === 'staff' && list.map((m, i) => {
          const role = roles[m.role_id]
          const branches = m.clinic_ids ? m.clinic_ids.map((id) => clinics[id]?.code ?? '?').join(', ') : 'All branches'
          return (
            <motion.div key={m.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.03 }}
              className={`flex w-full flex-wrap items-center gap-3 rounded-2xl border hairline p-3 text-left transition hover:border-violet/60 ${!m.is_active || !m.user_id ? 'opacity-50' : ''}`}>
              <Avatar name={m.full_name} size={38} color={m.color} />
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{m.full_name}</div>
                <div className="truncate text-xs text-muted">{m.title ?? '—'} · {branches}</div>
              </div>
              <Badge tone={(role?.color as never) ?? 'neutral'}><ShieldCheck className="size-3" />{role?.name}</Badge>
              {m.user_id && m.is_active ? (
                <div className="flex gap-1.5">
                  <Button size="sm" variant="ghost" icon={<Eye className="size-3.5" />} onClick={() => void viewAs({ user_id: m.user_id, name: m.full_name ?? 'User', role: role?.name ?? 'Member', kind: 'staff' })}>View</Button>
                  <Button size="sm" icon={<PencilLine className="size-3.5" />} onClick={() => void viewAs({ user_id: m.user_id, name: m.full_name ?? 'User', role: role?.name ?? 'Member', kind: 'staff' }, true)}>View &amp; edit</Button>
                </div>
              ) : <span className="text-xs text-muted">{m.is_active ? 'Not signed up yet' : 'Inactive'}</span>}
            </motion.div>
          )
        })}
        {tab === 'patients' && pats.map((p) => (
          <button key={p.id} onClick={() => void viewAs({ user_id: p.user_id!, name: fullName(p), role: 'Patient portal', kind: 'patient' })}
            className="group flex w-full items-center gap-3 rounded-2xl border hairline p-3 text-left transition hover:border-violet/60 hover:bg-violet/5">
            <span className="grid size-[38px] place-items-center rounded-full bg-[rgb(var(--line)/0.08)]"><UserRound className="size-4 text-muted" /></span>
            <div className="min-w-0 flex-1"><div className="truncate font-medium">{fullName(p)}</div><div className="text-xs text-muted">{p.code} · {fmtPhone(p.phone)}</div></div>
            <span className="flex items-center text-xs text-violet opacity-0 transition group-hover:opacity-100">View portal<ChevronRight className="size-3.5" /></span>
          </button>
        ))}
        {tab === 'staff' && list.length === 0 && <div className="py-8 text-center text-sm text-muted">No team members.</div>}
        {tab === 'patients' && pats.length === 0 && <div className="py-8 text-center text-sm text-muted">No patients with portal logins yet.</div>}
      </div>
    </Drawer>
  )
}
