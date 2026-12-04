/* Clinic-specific patient login: dentosys.in/p/<portal_key>.
   The key is an opaque random token (not the slug or id) printed in the clinic's QR. It identifies the clinic,
   so after signing in the patient goes straight into that clinic's portal (no clinic picker).
   The page wears the clinic's logo, branches and theme. */
import { useEffect, useMemo, useState } from 'react'
import { Navigate, useNavigate, useParams, Link } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowRight, Mail, MapPin, Phone, Smartphone } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import type { Clinic, Organization } from '@/data/types'
import { useSession } from '@/app/session'
import { useTenant } from '@/app/tenant'
import { ACCENTS } from '@/app/theme'
import { setPortalOrg } from '@/lib/portalOrg'
import { getRemember, setRemember } from '@/lib/remember'
import { fmtPhone } from '@/lib/phone'
import { initials } from '@/lib/utils'
import { LogoMark } from '@/components/ui/Logo'
import { Button } from '@/components/ui/core'
import { Input, Label, PhoneInput } from '@/components/ui/form'
import { Tabs } from '@/components/ui/overlay'

interface PortalData {
  org: Pick<Organization, 'id' | 'name' | 'slug' | 'logo_url' | 'settings'>
  clinics: Pick<Clinic, 'id' | 'name' | 'city' | 'address' | 'phone'>[]
  portal_enabled: boolean
}

export default function PortalLogin() {
  const { key } = useParams()
  const nav = useNavigate()
  const { session, loading } = useSession()
  const { ready, persona } = useTenant()
  const [data, setData] = useState<PortalData | null | undefined>(undefined)
  const [mode, setMode] = useState<'otp' | 'email'>('otp')
  const [phone, setPhone] = useState('')
  const [otp, setOtp] = useState('')
  const [sent, setSent] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [remember, setRem] = useState(getRemember())

  useEffect(() => { void db.fn.call<PortalData | null>('public_portal', { key }).then(setData).catch(() => setData(null)) }, [key])

  // clinic theme: accent + dark/light as chosen in Settings → Branding. Restored when leaving the page.
  const brand = data?.org.settings.brand
  useEffect(() => {
    if (!data) return
    const root = document.documentElement
    const prev = { dark: root.classList.contains('dark'), accent: root.style.getPropertyValue('--accent'), ink: root.style.getPropertyValue('--accent-ink'), text: root.style.getPropertyValue('--accent-text'), glow: root.style.getPropertyValue('--bg-glow-1') }
    const a = ACCENTS[brand?.accent ?? 'lime'] ?? ACCENTS.lime
    const t = brand?.theme ?? 'dark'
    const dark = t === 'system' ? window.matchMedia('(prefers-color-scheme: dark)').matches : t === 'dark'
    root.classList.toggle('dark', dark)
    root.style.setProperty('--accent', a.rgb); root.style.setProperty('--accent-ink', a.ink); root.style.setProperty('--bg-glow-1', a.rgb)
    if (!dark) root.style.setProperty('--accent-text', a.lightText); else root.style.removeProperty('--accent-text')
    document.title = `Patient login · ${data.org.name}`
    return () => {
      root.classList.toggle('dark', prev.dark)
      for (const [k, v] of [['--accent', prev.accent], ['--accent-ink', prev.ink], ['--accent-text', prev.text], ['--bg-glow-1', prev.glow]] as const) { if (v) root.style.setProperty(k, v); else root.style.removeProperty(k) }
    }
  }, [data, brand])

  // the link already names the clinic: remember it for this session so the portal opens straight into it
  useEffect(() => { if (data?.org.id) setPortalOrg(data.org.id) }, [data])

  const branches = useMemo(() => data?.clinics ?? [], [data])
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); try { await fn() } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) } }
  const done = () => nav('/portal', { replace: true })

  if (data === undefined || loading) return <div className="grid min-h-dvh place-items-center"><LogoMark size={44} /></div>
  if (!data) return <div className="grid min-h-dvh place-items-center p-6 text-center"><div><LogoMark size={44} /><div className="mt-4 text-lg font-medium">This link is no longer valid</div><p className="mt-1 text-sm text-muted">Please ask the clinic for their latest QR code, or <Link className="text-accent-text hover:underline" to="/app/login">sign in here</Link>.</p></div></div>
  // already signed in as a patient: straight in
  if (session && ready && persona === 'patient') return <Navigate to="/portal" replace />
  const { org } = data

  return (
    <div className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="app-backdrop" />
      <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-md">
        {/* clinic identity, up front */}
        <div className="text-center">
          {org.logo_url
            ? <img src={org.logo_url} alt="" className="mx-auto size-20 rounded-2xl bg-white object-contain p-1.5 shadow-lg" />
            : <div className="mx-auto grid size-20 place-items-center rounded-2xl bg-accent text-2xl font-semibold text-accent-ink shadow-lg">{initials(org.name)}</div>}
          <h1 className="mt-4 text-2xl font-medium tracking-tight">{org.name}</h1>
          <p className="mt-1 text-sm text-muted">Patient portal · visits, prescriptions &amp; bills</p>
        </div>

        {branches.length > 0 && (
          <div className="mt-5 space-y-2">
            {branches.map((c) => (
              <div key={c.id} className="flex items-start gap-3 rounded-2xl border hairline p-3 text-sm">
                <MapPin className="mt-0.5 size-4 shrink-0 text-accent-text" />
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{c.name}</div>
                  {(c.address || c.city) && <div className="text-xs text-muted">{c.address && c.city && !c.address.toLowerCase().includes(c.city.toLowerCase()) ? `${c.address}, ${c.city}` : c.address ?? c.city}</div>}
                  {c.phone && <a href={`tel:${c.phone}`} className="mt-1 inline-flex items-center gap-1 text-xs text-ink-2 hover:text-ink"><Phone className="size-3" />{fmtPhone(c.phone)}</a>}
                </div>
              </div>
            ))}
          </div>
        )}

        {!data.portal_enabled ? (
          <div className="card mt-5 p-5 text-center text-sm text-muted">The patient portal isn't switched on for this clinic yet. Please contact the clinic.</div>
        ) : (
          <div className="card mt-5 p-5">
            <Tabs id="portal-login" value={mode} onChange={(m) => { setMode(m); setSent(false) }} items={[
              { value: 'otp', label: <span className="flex items-center gap-1.5"><Smartphone className="size-3.5" />Mobile OTP</span> },
              { value: 'email', label: <span className="flex items-center gap-1.5"><Mail className="size-3.5" />Email</span> },
            ]} />
            <AnimatePresence mode="wait">
              {mode === 'otp' ? (
                <motion.form key="o" initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }} className="mt-5 space-y-4"
                  onSubmit={(e) => { e.preventDefault(); void run(async () => { if (!sent) { await db.auth.signInWithOtp(phone); setSent(true); toast.success(db.name === 'demo' ? 'Demo OTP: 123456' : 'OTP sent') } else { await db.auth.verifyOtp(phone, otp); done() } }) }}>
                  <div><Label>Mobile number</Label><PhoneInput value={phone} onChange={setPhone} required /></div>
                  {sent && <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }}><Label>Enter 6-digit OTP</Label><Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} className="text-center text-lg tracking-[0.5em] num" autoFocus /></motion.div>}
                  <Button variant="primary" size="lg" className="w-full justify-center" loading={busy} icon={<ArrowRight className="size-4" />}>{sent ? 'Verify & open my records' : 'Send OTP'}</Button>
                </motion.form>
              ) : (
                <motion.form key="e" initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 10 }} className="mt-5 space-y-4"
                  onSubmit={(e) => { e.preventDefault(); void run(async () => { await db.auth.signInWithPassword(email, password); done() }) }}>
                  <div><Label>Email</Label><Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required /></div>
                  <div><Label>Password</Label><Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" required /></div>
                  <Button variant="primary" size="lg" className="w-full justify-center" loading={busy} icon={<ArrowRight className="size-4" />}>Sign in</Button>
                </motion.form>
              )}
            </AnimatePresence>
            <label className="mt-4 flex cursor-pointer select-none items-center gap-2.5 text-sm text-ink-2">
              <input type="checkbox" checked={remember} onChange={(e) => { setRem(e.target.checked); setRemember(e.target.checked) }} className="size-4 accent-[rgb(var(--accent))]" />
              Keep me signed in
            </label>
          </div>
        )}
        <p className="mt-6 flex items-center justify-center gap-1.5 text-xs text-muted"><LogoMark size={16} />Secure patient portal by DentoSys</p>
      </motion.div>
    </div>
  )
}
