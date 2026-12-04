/* Self check-in at reception: the patient scans the clinic's QR (/checkin/<clinic id>), types their mobile number
   (and name if they are new) and gets a token on their own phone. If the clinic asks for a health declaration,
   they fill it here too. The server (public_self_checkin, migration 0026) never shows back anything stored about them. */
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { CheckCircle2, HeartPulse, Phone } from 'lucide-react'
import { toast } from 'sonner'
import type { ConsentTemplate } from '@/data/types'
import { db } from '@/data'
import { Button } from '@/components/ui/core'
import { Input, Label, PhoneInput } from '@/components/ui/form'
import { LogoMark } from '@/components/ui/Logo'
import { DeclarationForm, type Answers } from '@/components/declaration/DeclarationForm'
import { fmtPhone } from '@/lib/phone'

interface Info { clinic: string; org: string; logo_url?: string | null; phone?: string | null; enabled: boolean }
interface Result { token?: number; link?: string; already?: boolean; declaration?: boolean; need_name?: boolean }

export default function SelfCheckIn() {
  const { clinicId } = useParams()
  const [info, setInfo] = useState<Info | null | undefined>(undefined)
  const [phone, setPhone] = useState('')
  const [name, setName] = useState('')
  const [askName, setAskName] = useState(false)
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<Result | null>(null)
  const [decl, setDecl] = useState<{ template: Pick<ConsentTemplate, 'name' | 'body' | 'questions'>; answers: Answers; filled: boolean } | null>(null)
  const [declDone, setDeclDone] = useState(false)

  useEffect(() => { void db.fn.call<Info | null>('public_checkin_info', { clinic_id: clinicId }).then(setInfo).catch(() => setInfo(null)) }, [clinicId])

  const submit = async () => {
    if (phone.replace(/\D/g, '').length < 10) return toast.error('Please enter your 10-digit mobile number')
    if (askName && name.trim().length < 2) return toast.error('Please enter your full name')
    setBusy(true)
    try {
      const r = await db.fn.call<Result>('public_self_checkin', { clinic_id: clinicId, phone, name: askName ? name.trim() : null })
      if (r.need_name) { setAskName(true); toast.message('First visit? Please add your name.'); return }
      toast.dismiss(); setRes(r)
      if (r.declaration && r.link) void db.fn.call<typeof decl>('public_declaration', { token: r.link }).then((d) => { if (d?.template && !d.filled) setDecl(d) }).catch(() => undefined)
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  const sendDecl = async (answers: Answers) => {
    setBusy(true)
    try { await db.fn.call('public_submit_declaration', { token: res!.link, answers, agreed: true }); setDeclDone(true); setDecl(null); toast.success('Thank you! The doctor will see your answers.') }
    catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }

  if (info === undefined) return <div className="grid min-h-dvh place-items-center"><div className="app-backdrop" /><LogoMark size={44} /></div>
  if (!info) return <div className="grid min-h-dvh place-items-center p-6 text-center"><div className="app-backdrop" /><div><LogoMark size={44} /><div className="mt-4 text-lg font-medium">This check-in code is not valid</div><p className="mt-1 text-sm text-muted">Please check in at the reception desk.</p></div></div>

  return (
    <div className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="app-backdrop" />
      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="card w-full max-w-md p-6 sm:p-8">
        <div className="flex items-center gap-3">{info.logo_url ? <img src={info.logo_url} alt="" className="size-11 rounded-xl bg-white object-contain p-1" /> : <LogoMark size={40} />}<div className="min-w-0"><div className="truncate font-medium">{info.org}</div><div className="truncate text-xs text-muted">{info.clinic}</div></div></div>

        {!info.enabled ? (
          <p className="mt-6 text-ink-2">Self check-in is switched off here. Please check in at the reception desk.</p>
        ) : !res ? (
          <>
            <h1 className="mt-6 text-2xl font-medium">Check in</h1>
            <p className="mt-1 text-sm text-muted">Type your mobile number. You will get your token number here.</p>
            <div className="mt-5 space-y-4">
              <div><Label required>Mobile number</Label><PhoneInput value={phone} onChange={setPhone} autoFocus /></div>
              {askName && <div><Label required>Full name</Label><Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoComplete="name" autoFocus /></div>}
              <Button variant="primary" size="lg" className="w-full justify-center" loading={busy} onClick={() => void submit()}>Check in</Button>
            </div>
          </>
        ) : (
          <>
            <div className="mt-6 text-center">
              <CheckCircle2 className="mx-auto size-8 text-mint" />
              <div className="mt-2 text-sm text-ink-2">{res.already ? 'You are already checked in' : 'You are checked in'}</div>
              <div className="mt-3 text-xs uppercase tracking-wide text-muted">Your token</div>
              <div className="num text-7xl font-semibold text-accent-text">{res.token}</div>
              <p className="mt-2 text-sm text-muted">Please take a seat. We will call your token shortly.</p>
            </div>
            {decl && (
              <div className="mt-6 border-t hairline pt-5">
                <div className="mb-1 flex items-center gap-2 font-medium"><HeartPulse className="size-4 text-accent-text" />{decl.template.name}</div>
                <p className="mb-3 text-xs text-muted">Please answer before you see the doctor. It takes about 2 minutes.</p>
                <DeclarationForm questions={decl.template.questions} body={decl.template.body} initial={decl.answers} busy={busy} onSubmit={(x) => void sendDecl(x)} submitLabel="Submit" compact />
              </div>
            )}
            {declDone && <div className="mt-5 flex items-center justify-center gap-2 text-sm text-mint"><HeartPulse className="size-4" />Health declaration received</div>}
          </>
        )}
        {info.phone && <a href={`tel:${info.phone}`} className="mt-6 flex items-center justify-center gap-2 text-sm text-muted hover:text-ink"><Phone className="size-4" />{fmtPhone(info.phone)}</a>}
      </motion.div>
    </div>
  )
}
