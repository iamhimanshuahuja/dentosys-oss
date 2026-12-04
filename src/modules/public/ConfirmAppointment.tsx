/* One-click link from WhatsApp reminders: /c/:token → confirm, reschedule or cancel. */
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { CalendarCheck2, CalendarX2, Clock, HeartPulse, MapPin, Phone, RefreshCw, Stethoscope } from 'lucide-react'
import type { ConsentTemplate } from '@/data/types'
import { DeclarationForm, type Answers } from '@/components/declaration/DeclarationForm'
import { toast } from 'sonner'
import { db } from '@/data'
import { Button } from '@/components/ui/core'
import { LogoMark } from '@/components/ui/Logo'
import { fmtPhone } from '@/lib/phone'

interface Appt { id: string; status: string; starts_at: string; confirmed_at?: string | null; patient?: string; doctor?: string; type?: string; clinic: { name?: string; address?: string; phone?: string; city?: string }; org: { name?: string; slug?: string; logo_url?: string | null } }

export default function ConfirmAppointment() {
  const { token } = useParams()
  const [a, setA] = useState<Appt | null>(null)
  const [state, setState] = useState<'loading' | 'ok' | 'missing'>('loading')
  const [busy, setBusy] = useState<'' | 'confirm' | 'cancel'>('')
  const [decl, setDecl] = useState<{ template: Pick<ConsentTemplate, 'name' | 'body' | 'questions'>; answers: Answers; filled: boolean } | null>(null)
  const [declOpen, setDeclOpen] = useState(false)
  const [declBusy, setDeclBusy] = useState(false)
  useEffect(() => { void db.fn.call<typeof decl>('public_declaration', { token }).then((d) => setDecl(d?.template ? d : null)).catch(() => undefined) }, [token])
  const submitDecl = async (answers: Answers) => {
    setDeclBusy(true)
    try { await db.fn.call('public_submit_declaration', { token, answers, agreed: true }); setDecl((d) => d && { ...d, filled: true }); setDeclOpen(false); toast.success('Health declaration received. Thank you!') }
    catch (e) { toast.error((e as Error).message) } finally { setDeclBusy(false) }
  }
  useEffect(() => { void db.fn.call<Appt | null>('public_appointment', { token }).then((r) => { setA(r); setState(r ? 'ok' : 'missing') }).catch(() => setState('missing')) }, [token])
  const act = async (action: 'confirm' | 'cancel') => {
    setBusy(action)
    try { setA(await db.fn.call<Appt>('public_appointment_action', { token, action })); toast.success(action === 'confirm' ? 'Confirmed — see you soon!' : 'Appointment cancelled') }
    catch (e) { toast.error((e as Error).message) } finally { setBusy('') }
  }
  if (state === 'loading') return <div className="grid min-h-dvh place-items-center"><div className="app-backdrop" /><LogoMark size={44} /></div>
  if (!a) return <div className="grid min-h-dvh place-items-center p-6 text-center"><div className="app-backdrop" /><div><LogoMark size={44} /><div className="mt-4 text-lg font-medium">This link has expired</div><p className="mt-1 text-sm text-muted">Please call the clinic to confirm your visit.</p></div></div>
  const d = new Date(a.starts_at)
  const done = a.status === 'confirmed' || !!a.confirmed_at
  const closed = ['cancelled', 'completed', 'no_show', 'checked_in', 'in_progress'].includes(a.status)
  return (
    <div className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="app-backdrop" />
      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="card w-full max-w-md p-6 sm:p-8">
        <div className="flex items-center gap-3">{a.org.logo_url ? <img src={a.org.logo_url} alt="" className="size-11 rounded-xl bg-white object-contain p-1" /> : <LogoMark size={40} />}<div><div className="font-medium">{a.org.name}</div><div className="text-xs text-muted">{a.clinic.name}</div></div></div>
        <h1 className="mt-6 text-2xl font-medium">Hi {a.patient}</h1>
        <p className="mt-1 text-ink-2">{a.status === 'cancelled' ? 'This appointment has been cancelled.' : done ? 'Your appointment is confirmed.' : 'Please confirm your upcoming appointment.'}</p>
        <div className="mt-5 space-y-2.5 rounded-2xl border hairline p-4 text-sm">
          <div className="flex items-center gap-2.5"><CalendarCheck2 className="size-4 text-accent-text" /><b>{d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</b></div>
          <div className="flex items-center gap-2.5"><Clock className="size-4 text-accent-text" />{d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}{a.type && <span className="text-muted">· {a.type}</span>}</div>
          {a.doctor && <div className="flex items-center gap-2.5"><Stethoscope className="size-4 text-accent-text" />{a.doctor}</div>}
          {a.clinic.address && <div className="flex items-start gap-2.5"><MapPin className="mt-0.5 size-4 shrink-0 text-accent-text" /><a className="underline-offset-2 hover:underline" target="_blank" rel="noreferrer" href={`https://maps.google.com/?q=${encodeURIComponent(`${a.clinic.address} ${a.clinic.city ?? ''}`)}`}>{a.clinic.address}</a></div>}
        </div>
        {!closed && (
          <div className="mt-6 grid gap-2">
            {!done && <Button variant="primary" size="lg" loading={busy === 'confirm'} icon={<CalendarCheck2 className="size-5" />} onClick={() => void act('confirm')}>Yes, I'll be there</Button>}
            {done && <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="rounded-2xl bg-mint/15 p-4 text-center font-medium text-mint">✓ Confirmed — see you soon!</motion.div>}
            <div className="grid grid-cols-2 gap-2">
              {a.org.slug && <a href={`/book/${a.org.slug}`}><Button className="w-full" icon={<RefreshCw className="size-4" />}>Reschedule</Button></a>}
              <Button variant="ghost" className="text-rose" loading={busy === 'cancel'} icon={<CalendarX2 className="size-4" />} onClick={() => { if (confirm('Cancel this appointment?')) void act('cancel') }}>Cancel</Button>
            </div>
          </div>
        )}
        {decl && !['cancelled', 'completed', 'no_show'].includes(a.status) && (
          decl.filled ? <div className="mt-5 flex items-center gap-2 text-sm text-mint"><HeartPulse className="size-4" />Health declaration received</div>
          : !declOpen ? <button onClick={() => setDeclOpen(true)} className="mt-5 flex w-full items-center gap-3 rounded-2xl border hairline p-3.5 text-left text-sm hover:border-accent"><HeartPulse className="size-5 shrink-0 text-accent-text" /><span><b className="font-medium">Fill your health declaration</b><br /><span className="text-muted">Optional, about 2 minutes. Saves time at the clinic.</span></span></button>
          : <div className="mt-5"><div className="mb-3 font-medium">{decl.template.name}</div><DeclarationForm questions={decl.template.questions} body={decl.template.body} initial={decl.answers} busy={declBusy} onSubmit={(x) => void submitDecl(x)} submitLabel="Submit" compact secondary={<Button variant="ghost" onClick={() => setDeclOpen(false)}>Later</Button>} /></div>
        )}
        {a.clinic.phone && <a href={`tel:${a.clinic.phone}`} className="mt-6 flex items-center justify-center gap-2 text-sm text-muted hover:text-ink"><Phone className="size-4" />Call {fmtPhone(a.clinic.phone)}</a>}
      </motion.div>
    </div>
  )
}
