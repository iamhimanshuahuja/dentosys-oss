/* Public booking page: dentosys.in/book/<clinic-slug>. No login. */
import { useEffect, useMemo, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { addDays, format, parseISO } from 'date-fns'
import { ArrowLeft, Check, Clock, HeartPulse, MapPin, Phone, Ticket } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import type { AppointmentType, Clinic, ConsentTemplate, Membership, Organization, OrgFeature } from '@/data/types'
import { DeclarationForm, type Answers } from '@/components/declaration/DeclarationForm'
import { cn } from '@/lib/utils'
import { Logo } from '@/components/ui/Logo'
import { Avatar, Button, Card } from '@/components/ui/core'
import { Input, Label, Textarea, PhoneInput } from '@/components/ui/form'
import { ACCENTS } from '@/app/theme'
import { fmtPhone } from '@/lib/phone'

interface PublicData { org: Organization; clinics: Clinic[]; types: AppointmentType[]; doctors: Pick<Membership, 'id' | 'full_name' | 'title' | 'color' | 'clinic_ids'>[]; feature?: OrgFeature }

export default function PublicBooking() {
  const { slug } = useParams()
  const [data, setData] = useState<PublicData | null | undefined>(undefined)
  const [step, setStep] = useState(0)
  const [sel, setSel] = useState<{ clinic?: Clinic; type?: AppointmentType; doctor?: string; date: string; slot?: string }>({ date: format(new Date(), 'yyyy-MM-dd') })
  const [slots, setSlots] = useState<string[] | null>(null)
  const [params] = useSearchParams()
  // from the patient portal: name and mobile come filled in (?name=&phone=)
  const [form, setForm] = useState(() => ({ name: (params.get('name') ?? '').slice(0, 80), phone: (params.get('phone') ?? '').replace(/[^\d+]/g, '').slice(0, 16), email: '', notes: '' }))
  const [busy, setBusy] = useState(false)
  const [coupon, setCoupon] = useState<{ code: string; open: boolean; ok?: boolean; title?: string; reason?: string }>({ code: (params.get('coupon') ?? '').toUpperCase(), open: !!params.get('coupon') })
  const [token, setToken] = useState<string | null>(null)
  const [decl, setDecl] = useState<{ template: Pick<ConsentTemplate, 'id' | 'name' | 'body' | 'questions'>; answers: Answers; filled: boolean } | null>(null)
  const [declStep, setDeclStep] = useState<'offer' | 'form' | 'done' | 'skipped'>('offer')

  useEffect(() => { void db.fn.call<PublicData | null>('public_clinic', { slug }).then((d) => { setData(d); if (d?.clinics.length === 1) setSel((s) => ({ ...s, clinic: d.clinics[0] })) }) }, [slug])
  useEffect(() => {
    if (data?.org) {
      const a = ACCENTS[data.org.settings.brand.accent] ?? ACCENTS.lime
      document.documentElement.style.setProperty('--accent', a.rgb); document.documentElement.style.setProperty('--accent-ink', a.ink)
      document.title = `Book an appointment · ${data.org.name}`
    }
  }, [data])
  useEffect(() => {
    if (!sel.clinic || !sel.type) return
    setSlots(null)
    void db.fn.call<string[]>('public_slots', { clinic_id: sel.clinic.id, doctor_id: sel.doctor, date: sel.date, duration: sel.type.duration }).then(setSlots)
  }, [sel.clinic, sel.type, sel.doctor, sel.date])

  const days = useMemo(() => Array.from({ length: Math.min(Math.max(Number(data?.feature?.config?.days_ahead ?? 30) || 30, 1), 90) + 1 }, (_, i) => addDays(new Date(), i)), [data])   // Settings → Online booking → Bookable days ahead (the server enforces it too)
  const doctors = data?.doctors.filter((d) => !d.clinic_ids || !sel.clinic || d.clinic_ids.includes(sel.clinic.id)) ?? []

  const book = async () => {
    if (!form.name || form.phone.replace(/\D/g, '').length < 10) return toast.error('Please enter your name and a valid mobile number')
    setBusy(true)
    try {
      const r = await db.fn.call<{ token?: string; coupon?: string | null }>('public_book', { org_id: data!.org.id, clinic_id: sel.clinic!.id, type_id: sel.type!.id, doctor_id: sel.doctor, starts_at: sel.slot, duration: sel.type!.duration, ...form, coupon_code: coupon.ok ? coupon.code : null })
      setStep(3)
      if (r?.token) { setToken(r.token); void db.fn.call<typeof decl>('public_declaration', { token: r.token }).then((d) => { if (d?.template) setDecl(d) }).catch(() => undefined) }
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }

  const checkCoupon = async () => {
    if (!coupon.code.trim()) return
    const r = await db.fn.call<{ ok: boolean; title?: string; reason?: string }>('public_check_coupon', { org_id: data!.org.id, code: coupon.code, phone: form.phone || null })
    setCoupon((c) => ({ ...c, ok: r.ok, title: r.title, reason: r.reason }))
  }
  const submitDecl = async (answers: Answers) => {
    setBusy(true)
    try { await db.fn.call('public_submit_declaration', { token, answers, agreed: true }); setDeclStep('done') }
    catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }

  if (data === undefined) return <div className="grid min-h-dvh place-items-center"><div className="app-backdrop" /><Logo /></div>
  if (!data) return <div className="grid min-h-dvh place-items-center p-6 text-center"><div className="app-backdrop" /><div><Logo className="justify-center" /><p className="mt-4 text-muted">This booking link isn't active.</p></div></div>

  const steps = ['Visit', 'Time', 'Details']
  return (
    <div className="min-h-dvh px-4 py-6 sm:py-10">
      <div className="app-backdrop" />
      <div className="mx-auto max-w-2xl">
        <div className="mb-6 flex items-center justify-between"><div className="text-sm font-medium">{data.org.name}</div><a href="/" className="opacity-70 hover:opacity-100"><Logo tag={false} /></a></div>
        <motion.h1 initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="text-3xl font-medium tracking-tight sm:text-4xl">{String(data.feature?.config?.headline ?? 'Book your visit')}</motion.h1>
        {sel.clinic && <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted"><span className="flex items-center gap-1"><MapPin className="size-4" />{sel.clinic.address}</span>{sel.clinic.phone && <a href={`tel:${sel.clinic.phone}`} className="flex items-center gap-1"><Phone className="size-4" />{fmtPhone(sel.clinic.phone)}</a>}</div>}

        {step < 3 && <div className="mt-6 flex gap-2">{steps.map((s, i) => <div key={s} className="flex-1"><div className="h-1 overflow-hidden rounded-full bg-[rgb(var(--line)/0.1)]"><motion.div className="h-full bg-accent" animate={{ width: i <= step ? '100%' : '0%' }} /></div><div className={cn('mt-1.5 text-xs', i === step ? 'text-ink' : 'text-muted')}>{s}</div></div>)}</div>}

        <Card className="mt-5 p-5 sm:p-6">
          <AnimatePresence mode="wait">
            <motion.div key={step} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.22 }}>
              {step === 0 && <div className="space-y-5">
                {data.clinics.length > 1 && <div><Label>Location</Label><div className="grid gap-2 sm:grid-cols-2">{data.clinics.map((c) => <button key={c.id} onClick={() => setSel({ ...sel, clinic: c })} className={cn('rounded-2xl border p-3 text-left transition', sel.clinic?.id === c.id ? 'border-accent bg-accent/10' : 'hairline')}><div className="font-medium">{c.name}</div><div className="text-xs text-muted">{c.city}</div></button>)}</div></div>}
                <div><Label>What do you need?</Label><div className="grid gap-2 sm:grid-cols-2">{data.types.map((t) => <button key={t.id} onClick={() => setSel({ ...sel, type: t })} className={cn('flex items-center gap-3 rounded-2xl border p-3 text-left transition', sel.type?.id === t.id ? 'border-accent bg-accent/10' : 'hairline')}><span className="size-3 rounded-full" style={{ background: t.color }} /><div className="flex-1"><div className="font-medium">{t.name}</div><div className="flex items-center gap-1 text-xs text-muted"><Clock className="size-3" />{t.duration} min</div></div></button>)}</div></div>
                <div><Label>Doctor (optional)</Label><div className="flex flex-wrap gap-2"><button onClick={() => setSel({ ...sel, doctor: undefined })} className={cn('rounded-full border px-3 py-1.5 text-sm', !sel.doctor ? 'border-transparent bg-accent text-accent-ink' : 'hairline')}>Any available</button>{doctors.map((d) => <button key={d.id} onClick={() => setSel({ ...sel, doctor: d.id })} className={cn('flex items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-sm', sel.doctor === d.id ? 'border-transparent bg-accent text-accent-ink' : 'hairline')}><Avatar name={d.full_name} size={24} color={d.color} />{d.full_name}</button>)}</div></div>
                <div className="flex justify-end"><Button variant="primary" disabled={!sel.clinic || !sel.type} onClick={() => setStep(1)}>Choose a time</Button></div>
              </div>}
              {step === 1 && <div className="space-y-4">
                <div className="scroll-x -mx-1 flex gap-2 px-1 pb-1">{days.map((d) => { const v = format(d, 'yyyy-MM-dd'); return <button key={v} onClick={() => setSel({ ...sel, date: v, slot: undefined })} className={cn('flex w-14 shrink-0 flex-col items-center rounded-2xl border py-2 transition', sel.date === v ? 'border-transparent bg-accent text-accent-ink' : 'hairline')}><span className="text-[10px] uppercase">{format(d, 'EEE')}</span><span className="text-lg font-medium num">{format(d, 'd')}</span></button> })}</div>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {slots === null ? Array.from({ length: 8 }).map((_, i) => <div key={i} className="shimmer h-10 rounded-xl" />) : slots.length === 0 ? <div className="col-span-full py-6 text-center text-sm text-muted">No free slots — try another day.</div>
                    : slots.map((s, i) => <motion.button initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.015 }} key={s} onClick={() => setSel({ ...sel, slot: s })} className={cn('rounded-xl border py-2.5 text-sm transition num', sel.slot === s ? 'border-transparent bg-accent text-accent-ink' : 'hairline hover:border-accent')}>{format(parseISO(s), 'h:mm a')}</motion.button>)}
                </div>
                <div className="flex justify-between"><Button variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={() => setStep(0)}>Back</Button><Button variant="primary" disabled={!sel.slot} onClick={() => setStep(2)}>Continue</Button></div>
              </div>}
              {step === 2 && <div className="space-y-4">
                <div className="rounded-2xl bg-accent/10 p-3 text-sm"><b>{sel.type?.name}</b> · {sel.slot && format(parseISO(sel.slot), 'EEEE d MMM, h:mm a')} · {sel.clinic?.name}</div>
                <div className="grid gap-3 sm:grid-cols-2"><div><Label required>Full name</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="name" /></div><div><Label required>Mobile (WhatsApp)</Label><PhoneInput value={form.phone} onChange={(v) => setForm({ ...form, phone: v })} /></div></div>
                <div><Label>Email</Label><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
                <div><Label>Anything we should know?</Label><Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="e.g. pain in lower right tooth" /></div>
                {!coupon.open ? <button className="flex items-center gap-1.5 text-sm text-accent-text" onClick={() => setCoupon({ ...coupon, open: true })}><Ticket className="size-4" />Have a coupon code?</button> : (
                  <div>
                    <Label>Coupon code</Label>
                    <div className="flex gap-2"><Input className="uppercase" value={coupon.code} onChange={(e) => setCoupon({ ...coupon, code: e.target.value.toUpperCase(), ok: undefined, reason: undefined })} onBlur={() => void checkCoupon()} placeholder="e.g. SMILE10" /><Button onClick={() => void checkCoupon()}>Apply</Button></div>
                    {coupon.ok && <p className="mt-1.5 text-sm text-mint">✓ {coupon.title}. It will be taken off your bill at the clinic.</p>}
                    {coupon.ok === false && <p className="mt-1.5 text-sm text-rose">{coupon.reason}</p>}
                  </div>
                )}
                <p className="text-xs text-muted" data-privacy-line>By booking, you agree that {data.org.name} keeps your details to treat you and to send visit messages, as explained in the <a href={`/privacy/${data.org.slug}`} target="_blank" rel="noopener" className="text-accent-text underline">privacy notice</a>. You can withdraw at any time.</p>
                <div className="flex justify-between"><Button variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={() => setStep(1)}>Back</Button><Button variant="primary" loading={busy} onClick={() => void book()}>Confirm booking</Button></div>
              </div>}
              {step === 3 && <div className="py-6 text-center">
                <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 14 }} className="mx-auto grid size-16 place-items-center rounded-full bg-accent text-accent-ink"><Check className="size-8" /></motion.div>
                <div className="mt-4 text-2xl font-medium">You're booked!</div>
                <p className="mt-1 text-muted">{data.feature?.config?.require_approval ? 'The clinic will confirm on WhatsApp shortly.' : 'A confirmation is on its way to your WhatsApp.'}</p>
                <p className="mt-3 text-sm">{sel.slot && format(parseISO(sel.slot), 'EEEE d MMMM · h:mm a')} · {sel.clinic?.name}</p>
                {coupon.ok && <p className="mt-2 text-sm text-mint">Coupon {coupon.code} saved with your booking.</p>}
                {decl && !decl.filled && declStep === 'offer' && (
                  <div className="mx-auto mt-6 max-w-md rounded-2xl border hairline p-4 text-left">
                    <div className="flex items-center gap-2 font-medium"><HeartPulse className="size-4 text-accent-text" />Save time at the clinic</div>
                    <p className="mt-1 text-sm text-ink-2">Fill your health declaration now (about 2 minutes). It is optional: you can also fill it when you arrive.</p>
                    <div className="mt-3 flex gap-2"><Button variant="primary" onClick={() => setDeclStep('form')}>Fill now</Button><Button variant="ghost" onClick={() => setDeclStep('skipped')}>Skip</Button></div>
                  </div>
                )}
                {declStep === 'done' && <p className="mt-5 text-sm text-mint">✓ Health declaration received. Thank you!</p>}
              </div>}
              {step === 3 && declStep === 'form' && decl && <div className="mt-2 text-left">
                <div className="mb-3 text-lg font-medium">{decl.template.name}</div>
                <DeclarationForm questions={decl.template.questions} body={decl.template.body} initial={decl.answers} busy={busy} onSubmit={(a) => void submitDecl(a)} submitLabel="Submit"
                  secondary={<Button variant="ghost" onClick={() => setDeclStep('skipped')}>Skip</Button>} />
              </div>}
            </motion.div>
          </AnimatePresence>
        </Card>
        <p className="mt-6 text-center text-xs text-muted">Powered by <a href="/" className="text-accent-text">DentoSys</a></p>
      </div>
    </div>
  )
}
