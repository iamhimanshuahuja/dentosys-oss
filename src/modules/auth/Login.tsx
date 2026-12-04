import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowRight, Mail, Smartphone, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import { Logo } from '@/components/ui/Logo'
import { Avatar, Button } from '@/components/ui/core'
import { Input, Label, PhoneInput } from '@/components/ui/form'
import { Tabs } from '@/components/ui/overlay'
import { BarChart } from '@/components/ui/charts'
import { getRemember, setRemember } from '@/lib/remember'

export default function Login() {
  const nav = useNavigate()
  const loc = useLocation() as { state?: { from?: string } }
  const [mode, setMode] = useState<'email' | 'otp'>('email')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [phone, setPhone] = useState('')
  const [otp, setOtp] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [remember, setRem] = useState(getRemember())
  const toggleRemember = (v: boolean) => { setRem(v); setRemember(v) }
  const personas = db.auth.personas?.()

  const done = () => nav(loc.state?.from ?? '/app', { replace: true })
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); try { await fn() } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) } }

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <div className="app-backdrop" />
      {/* left: form */}
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <a href="/"><Logo /></a>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          <motion.h1 initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="text-3xl font-medium tracking-tight"><span className="accent-underline">Sign in</span></motion.h1>
          <p className="mt-2 text-sm text-muted">Sign in to run your clinic.</p>
          <Tabs id="login" className="mt-7" value={mode} onChange={(m) => { setMode(m); setSent(false) }} items={[{ value: 'email', label: <span className="flex items-center gap-1.5"><Mail className="size-3.5" />Email</span> }, { value: 'otp', label: <span className="flex items-center gap-1.5"><Smartphone className="size-3.5" />Mobile OTP</span> }]} />
          <AnimatePresence mode="wait">
            {mode === 'email' ? (
              <motion.form key="e" initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 10 }} className="mt-6 space-y-4"
                onSubmit={(e) => { e.preventDefault(); void run(async () => { await db.auth.signInWithPassword(email, password); done() }) }}>
                <div><Label>Email</Label><Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@clinic.in" required /></div>
                <div><Label>Password</Label><Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" /></div>
                <div className="flex justify-end"><button type="button" className="text-xs text-muted hover:text-ink" onClick={() => email ? void db.auth.resetPassword(email).then(() => toast.success('Reset link sent')) : toast.message('Enter your email first')}>Forgot password?</button></div>
                <Button variant="primary" size="lg" className="w-full justify-center" loading={busy} icon={<ArrowRight className="size-4" />}>Sign in</Button>
              </motion.form>
            ) : (
              <motion.form key="o" initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }} className="mt-6 space-y-4"
                onSubmit={(e) => { e.preventDefault(); void run(async () => { if (!sent) { await db.auth.signInWithOtp(phone); setSent(true); toast.success(db.name === 'demo' ? 'Demo OTP: 123456' : 'OTP sent') } else { await db.auth.verifyOtp(phone, otp); done() } }) }}>
                <div><Label>Mobile number</Label><PhoneInput value={phone} onChange={setPhone} required /></div>
                {sent && <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }}><Label>Enter 6-digit OTP</Label><Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} className="text-center text-lg tracking-[0.5em] num" autoFocus /></motion.div>}
                <Button variant="primary" size="lg" className="w-full justify-center" loading={busy}>{sent ? 'Verify & sign in' : 'Send OTP'}</Button>
                <p className="text-center text-xs text-muted">Patients sign in here too, to see appointments & invoices.</p>
              </motion.form>
            )}
          </AnimatePresence>

          <label className="mt-4 flex cursor-pointer select-none items-center gap-2.5 text-sm text-ink-2">
            <input type="checkbox" checked={remember} onChange={(e) => toggleRemember(e.target.checked)} className="size-4 accent-[rgb(var(--accent))]" />
            Keep me signed in <span className="text-xs text-muted">{remember ? '— stays logged in on this device' : '— signs out when the browser closes'}</span>
          </label>

          {personas && (
            <div className="mt-9">
              <div className="mb-3 flex items-center gap-2 text-xs text-muted"><Sparkles className="size-3.5 text-accent-text" />Demo mode — jump in as</div>
              <div className="grid grid-cols-2 gap-2">
                {personas.map((p, i) => (
                  <motion.button key={p.key} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 + i * 0.04 }}
                    onClick={() => void run(async () => { await db.auth.signInAsPersona!(p.key); nav(p.key === 'patient' ? '/portal' : p.key === 'super' ? '/hq' : '/app', { replace: true }) })}
                    className="glass flex items-center gap-2.5 rounded-2xl p-2.5 text-left transition hover:-translate-y-0.5">
                    <Avatar name={p.label} size={30} />
                    <span className="min-w-0"><span className="block truncate text-[12.5px] font-medium">{p.label}</span><span className="block truncate text-[11px] text-muted">{p.role}</span></span>
                  </motion.button>
                ))}
              </div>
            </div>
          )}
          <p className="mt-8 text-center text-sm text-muted">New clinic? <Link to="/app/onboarding" className="text-accent-text hover:underline">Start your free trial</Link></p>
        </div>
      </div>

      {/* right: product preview */}
      <div className="relative hidden overflow-hidden p-3 lg:block">
        <div className="card relative flex h-full flex-col justify-between overflow-hidden !rounded-[28px] bg-gradient-to-br from-tint-olive/70 via-tint-blue/40 to-tint-clay/50 p-10">
          <div>
            <div className="label !text-ink-2">Clinic OS for modern dentistry</div>
            <h2 className="mt-3 max-w-md text-4xl font-medium leading-tight tracking-tight">Calmer front desk. <span className="text-accent-text">Fuller</span> chairs.</h2>
          </div>
          <motion.div initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2, type: 'spring', stiffness: 120 }} className="card p-5">
            <div className="mb-1 flex items-baseline justify-between"><span className="text-sm">Collections</span><span className="text-xs text-muted">demo data</span></div>
            <div className="mb-4 text-2xl font-medium num">Every rupee, at a glance</div>
            <BarChart height={140} data={['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov'].map((l, i) => ({ label: l, value: [9, 11, 10, 12, 13, 12, 15, 18][i], highlight: i === 7 }))} target={14} />
          </motion.div>
          <div className="grid grid-cols-3 gap-3 text-sm">
            {[['WhatsApp', 'auto reminders'], ['1 tap', 'to bill a visit'], ['24×7', 'online booking']].map(([a, b], i) => (
              <motion.div key={b} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 + i * 0.08 }} className="card p-4"><div className="text-xl font-medium">{a}</div><div className="text-xs text-muted">{b}</div></motion.div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
