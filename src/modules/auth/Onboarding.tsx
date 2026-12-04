/* Self-serve clinic onboarding: account → clinic → preferences. Creates org, branch, roles, features, masters. */
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowLeft, ArrowRight, Check } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import { useSession } from '@/app/session'
import { Logo } from '@/components/ui/Logo'
import { Button } from '@/components/ui/core'
import { Input, Label, MultiSelect, Select, PhoneInput } from '@/components/ui/form'
import { FEATURES, defaultFeatureConfig } from '@/config/features'
import { DEFAULT_ROLES } from '@/config/permissions'
import { DEFAULT_MEDICINES, DEFAULT_TREATMENTS } from '@/config/dental'
import { DEFAULT_SETTINGS } from '@/data/adapters/demo/seed'
import { ACCENTS } from '@/app/theme'
import type { AccentKey } from '@/data/types'
import { cn } from '@/lib/utils'

const STEPS = ['Your account', 'Your clinic', 'Make it yours']

export default function Onboarding() {
  const nav = useNavigate()
  const { session } = useSession()
  const [sp] = useSearchParams()
  const invite = sp.get('invite') === '1'
  const [step, setStep] = useState(session ? 1 : 0)
  const [busy, setBusy] = useState(false)
  const [a, setA] = useState({ full_name: sp.get('name') ?? '', email: sp.get('email') ?? '', password: '', phone: sp.get('phone') ?? '' })

  /** Invited owner / staff: create the login only — the trigger links the waiting membership. */
  const join = async () => {
    setBusy(true)
    try {
      const s = await db.auth.signUp(a)
      if (!s) { toast.success('Account created — please sign in.'); nav('/app/login'); return }
      toast.success(`Welcome to ${sp.get('clinic') ?? 'DentoSys'}`)
      window.location.href = '/app'
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  const [c, setC] = useState({ name: '', city: '', phone: '', chairs: '2', doctors: '1' })
  const [p, setP] = useState({ accent: 'lime' as AccentKey, modules: FEATURES.filter((f) => !f.core && f.defaultOn).map((f) => f.key) })

  const finish = async () => {
    setBusy(true)
    try {
      let userId = session?.user.id
      if (!userId) { const s = await db.auth.signUp(a); userId = s?.user.id }
      if (!userId) { toast.success('Check your email to confirm your account, then sign in.'); nav('/app/login'); return }
      // already invited to a clinic? go there instead of creating another one
      const linked = (await db.table('memberships').list({ filters: [{ column: 'user_id', op: 'eq', value: userId }] })).rows
      if (linked.length) { window.location.href = '/app'; return }
      const slug = c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || `clinic-${Date.now()}`
      const settings = { ...DEFAULT_SETTINGS, brand: { accent: p.accent, theme: 'dark' as const }, patient_prefix: `${slug.slice(0, 3).toUpperCase()}-` }
      const { id: orgId } = await db.fn.call<{ id: string }>('create_organization', { name: c.name, slug, settings, owner_id: userId })
      const clinic = await db.table('clinics').insert({ org_id: orgId, name: c.name, code: slug.slice(0, 3).toUpperCase(), city: c.city, phone: c.phone, color: 'lime', is_active: true,
        working_hours: { mon: { open: true, from: '10:00', to: '20:00' }, tue: { open: true, from: '10:00', to: '20:00' }, wed: { open: true, from: '10:00', to: '20:00' }, thu: { open: true, from: '10:00', to: '20:00' }, fri: { open: true, from: '10:00', to: '20:00' }, sat: { open: true, from: '10:00', to: '18:00' }, sun: { open: false, from: '10:00', to: '14:00' } } })
      // create_organization bootstraps the owner role + membership; add the rest idempotently
      const existing = (await db.table('roles').list({ filters: [{ column: 'org_id', op: 'eq', value: orgId }] })).rows
      const created = await db.table('roles').insertMany(DEFAULT_ROLES.filter((r) => !existing.some((e) => e.key === r.key)).map((r) => ({ org_id: orgId, key: r.key, name: r.name, description: r.description, permissions: r.permissions, color: r.color, is_system: true })))
      const owner = [...existing, ...created].find((r) => r.key === 'owner')!
      const ownerDef = DEFAULT_ROLES.find((r) => r.key === 'owner')!
      await db.table('roles').update(owner.id, { permissions: ownerDef.permissions, description: ownerDef.description })
      const me = (await db.table('memberships').list({ filters: [{ column: 'org_id', op: 'eq', value: orgId }, { column: 'user_id', op: 'eq', value: userId }] })).rows[0]
      const profile = { full_name: a.full_name || session?.user.full_name, email: a.email || session?.user.email, phone: a.phone || session?.user.phone, title: 'Owner', is_clinician: true }
      if (me) await db.table('memberships').update(me.id, profile)
      else await db.table('memberships').insert({ org_id: orgId, user_id: userId, role_id: owner.id, clinic_ids: null, is_active: true, ...profile })
      await db.table('org_features').insertMany(FEATURES.map((f) => ({ org_id: orgId, feature_key: f.key, enabled: f.core || p.modules.includes(f.key), config: defaultFeatureConfig(f) })))
      await db.table('treatments').insertMany(DEFAULT_TREATMENTS.map((t) => ({ ...t, org_id: orgId, tax_rate: 0, is_active: true })))
      await db.table('medicines').insertMany(DEFAULT_MEDICINES.map((m) => ({ ...(m as object), org_id: orgId, is_active: true })) as never)
      await db.table('chairs').insertMany(Array.from({ length: Number(c.chairs) || 1 }, (_, i) => ({ org_id: orgId, clinic_id: clinic.id, name: `Chair ${i + 1}`, color: ['#D2F26B', '#8DB0E3', '#B9A3F7', '#7FE3C3'][i % 4], is_active: true })))
      await db.table('appointment_types').insertMany([
        { org_id: orgId, name: 'Consultation', duration: 20, color: '#D2F26B', price: 500, is_active: true, online_bookable: true },
        { org_id: orgId, name: 'Cleaning', duration: 30, color: '#7FE3C3', price: 1500, is_active: true, online_bookable: true },
        { org_id: orgId, name: 'Treatment', duration: 45, color: '#8DB0E3', is_active: true, online_bookable: false },
        { org_id: orgId, name: 'Emergency / pain', duration: 30, color: '#F2B36B', price: 700, is_active: true, online_bookable: true },
      ])
      toast.success('Your clinic is ready')
      window.location.href = '/app'
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }

  const canNext = step === 0 ? a.full_name && a.email && a.password.length >= 6 : step === 1 ? c.name && c.city : true

  return (
    <div className="min-h-dvh px-5 py-8">
      <div className="app-backdrop" />
      <div className="mx-auto max-w-xl">
        <div className="flex items-center justify-between"><a href="/"><Logo /></a><span className="text-xs text-muted">14-day free trial · no card</span></div>
        <div className="mt-10 flex gap-2">
          {STEPS.map((s, i) => (
            <div key={s} className="flex-1">
              <div className="h-1.5 overflow-hidden rounded-full bg-[rgb(var(--line)/0.1)]"><motion.div className="h-full bg-accent" animate={{ width: i <= step ? '100%' : '0%' }} transition={{ duration: 0.5 }} /></div>
              <div className={cn('mt-2 text-xs', i === step ? 'text-ink' : 'text-muted')}>{s}</div>
            </div>
          ))}
        </div>
        <div className="card mt-6 p-6 sm:p-8">
          <AnimatePresence mode="wait">
            <motion.div key={step} initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={{ duration: 0.25 }} className="space-y-4">
              {step === 0 && <>
                <h2 className="text-2xl font-medium">{invite ? `Join ${sp.get('clinic') ?? 'your clinic'}` : 'Create your account'}</h2>
                {invite && <p className="text-sm text-ink-2">Your clinic is already set up. Choose a password to sign in. Use the email your invite was sent to.</p>}
                <div><Label required>Full name</Label><Input value={a.full_name} onChange={(e) => setA({ ...a, full_name: e.target.value })} placeholder="Dr. Ananya Rao" /></div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div><Label required>Email</Label><Input type="email" value={a.email} onChange={(e) => setA({ ...a, email: e.target.value })} /></div>
                  <div><Label>Mobile</Label><PhoneInput value={a.phone} onChange={(v) => setA({ ...a, phone: v })} /></div>
                </div>
                <div><Label required help="min 6 characters">Password</Label><Input type="password" value={a.password} onChange={(e) => setA({ ...a, password: e.target.value })} /></div>
              </>}
              {step === 1 && <>
                <h2 className="text-2xl font-medium">Tell us about your clinic</h2>
                <div><Label required>Clinic name</Label><Input value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} placeholder="Demo Dental Care" /></div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div><Label required>City</Label><Input value={c.city} onChange={(e) => setC({ ...c, city: e.target.value })} placeholder="Gurugram" /></div>
                  <div><Label>Clinic phone</Label><Input value={c.phone} onChange={(e) => setC({ ...c, phone: e.target.value })} /></div>
                  <div><Label>Chairs</Label><Select value={c.chairs} onChange={(e) => setC({ ...c, chairs: e.target.value })} options={['1', '2', '3', '4', '5', '6'].map((v) => ({ value: v, label: v }))} /></div>
                  <div><Label>Doctors</Label><Select value={c.doctors} onChange={(e) => setC({ ...c, doctors: e.target.value })} options={['1', '2-3', '4-8', '9+'].map((v) => ({ value: v, label: v }))} /></div>
                </div>
              </>}
              {step === 2 && <>
                <h2 className="text-2xl font-medium">Make it yours</h2>
                <div><Label>Accent colour</Label>
                  <div className="flex flex-wrap gap-2">
                    {(Object.keys(ACCENTS) as AccentKey[]).map((k) => (
                      <button key={k} onClick={() => setP({ ...p, accent: k })} className={cn('grid size-11 place-items-center rounded-2xl ring-2 ring-offset-2 ring-offset-[rgb(var(--surface))] transition', p.accent === k ? 'ring-[rgb(var(--ink))]' : 'ring-transparent')} style={{ background: `rgb(${ACCENTS[k].rgb})` }}>
                        {p.accent === k && <Check className="size-4 text-black" />}
                      </button>
                    ))}
                  </div>
                </div>
                <div><Label help="change anytime in Settings">Modules to start with</Label>
                  <MultiSelect value={p.modules} onChange={(m) => setP({ ...p, modules: m })} options={FEATURES.filter((f) => !f.core).map((f) => ({ value: f.key, label: f.name }))} />
                </div>
              </>}
            </motion.div>
          </AnimatePresence>
          <div className="mt-8 flex justify-between">
            <Button variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={() => (step ? setStep(step - 1) : nav('/app/login'))}>Back</Button>
            {invite && step === 0 ? <Button variant="primary" disabled={!canNext} loading={busy} onClick={() => void join()}>Join {sp.get('clinic') ?? 'my clinic'} <ArrowRight className="size-4" /></Button>
              : step < 2 ? <Button variant="primary" disabled={!canNext} onClick={() => setStep(step + 1)}>Continue <ArrowRight className="size-4" /></Button>
              : <Button variant="primary" loading={busy} onClick={() => void finish()}>Create my clinic</Button>}
          </div>
        </div>
      </div>
    </div>
  )
}
