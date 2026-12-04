/* Patient portal shell — left menu like the clinic app (bottom tabs on mobile), profile switcher, then pages.
   One login can hold several records (a family sharing a phone, the same person by phone and email, or several
   clinics): the switcher and the avatar menu pick whose details are shown. */
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Building2, CalendarDays, CalendarPlus, Check, ClipboardList, FileImage, Home, LogOut, MapPin, Phone, Pill, ReceiptIndianRupee, ShieldCheck, Users } from 'lucide-react'
import { differenceInYears, parseISO } from 'date-fns'
import { toast } from 'sonner'
import { db } from '@/data'
import type { Patient } from '@/data/types'
import { useSession } from '@/app/session'
import { useTenant } from '@/app/tenant'
import { useIndex, useList, useMediaQuery } from '@/lib/hooks'
import { cn, money } from '@/lib/utils'
import { Avatar, Button } from '@/components/ui/core'
import { Logo } from '@/components/ui/Logo'
import { Menu, useConfirm } from '@/components/ui/overlay'
import { Splash } from '@/App'
import { ImpersonationBar } from '@/components/layout/ImpersonationBar'
import { clearPortalOrg } from '@/lib/portalOrg'
import { ClinicPicker } from './ClinicPicker'
import { PortalDocuments, PortalPrivacy, PortalHome, PortalInvoices, PortalPlan, PortalPrescriptions, PortalVisits, type PortalCtx } from './PortalPages'

const ageOf = (p: Patient) => (p.dob ? differenceInYears(new Date(), parseISO(p.dob)) : null)

export default function Portal() {
  const nav = useNavigate()
  const loc = useLocation()
  const confirm = useConfirm()
  const isDesktop = useMediaQuery('(min-width: 1024px)')
  const { session, loading, signOut } = useSession()
  const { ready, persona, patient, patients, linkedClinics, linkedOrgs, chooseClinic, selectPatient, org, cfg, members, clinics, has } = useTenant()
  const pid = patient?.id ?? ''
  const appts = useList('appointments', { filters: [{ column: 'patient_id', op: 'eq', value: pid }], order: [{ column: 'starts_at', ascending: false }] }, { enabled: !!pid }).rows
  // drafts are not bills yet: patients never see them and they never count as dues (the database hides them too, migration 0025)
  const invoices = useList('invoices', { filters: [{ column: 'patient_id', op: 'eq', value: pid }, { column: 'status', op: 'neq', value: 'draft' }], order: [{ column: 'issued_on', ascending: false }] }, { enabled: !!pid }).rows
  const rx = useList('prescriptions', { filters: [{ column: 'patient_id', op: 'eq', value: pid }], order: [{ column: 'created_at', ascending: false }] }, { enabled: !!pid }).rows
  const plans = useList('treatment_plans', { filters: [{ column: 'patient_id', op: 'eq', value: pid }, { column: 'status', op: 'neq', value: 'draft' }], order: [{ column: 'created_at', ascending: false }] }, { enabled: !!pid }).rows
  const planIds = plans.map((p) => p.id)
  const planItems = useList('plan_items', { filters: [{ column: 'plan_id', op: 'in', value: planIds }] }, { enabled: planIds.length > 0 }).rows
  const showDocs = cfg('patient_portal', 'show_documents') === true
  const docs = useList('patient_documents', { filters: [{ column: 'patient_id', op: 'eq', value: pid }], order: [{ column: 'created_at', ascending: false }] }, { enabled: !!pid && showDocs }).rows
  const types = useIndex(useList('appointment_types').rows)
  const M = useIndex(members)

  if (loading || (session && !ready)) return <Splash />
  if (!session) return <Navigate to="/app/login" replace />
  if (persona === 'staff') return <Navigate to="/app" replace />
  // same number registered at several clinics: ask which one (a clinic link /p/<key> skips this)
  if (persona === 'patient' && !org && linkedOrgs.length > 1) return <ClinicPicker onSignOut={() => void signOut().then(() => { clearPortalOrg(); nav('/app/login') })} />
  if (!patient) return <div className="grid min-h-dvh place-items-center p-6 text-center"><div><Logo className="justify-center" /><p className="mt-4 text-muted">No patient record is linked to this login yet. Please contact your clinic.</p><Button className="mt-4" onClick={() => void signOut()}>Sign out</Button></div></div>
  if (!has('patient_portal')) return <div className="grid min-h-dvh place-items-center p-6 text-center text-muted">Your clinic hasn't enabled the patient portal.</div>

  const upcoming = appts.filter((a) => parseISO(a.starts_at) > new Date() && !['cancelled', 'no_show'].includes(a.status)).reverse()
  const past = appts.filter((a) => parseISO(a.starts_at) <= new Date())
  const due = invoices.reduce((s, i) => s + (i.status === 'issued' || i.status === 'partial' ? Number(i.balance) : 0), 0)
  const clinic = clinics.find((c) => c.id === patient.clinic_id) ?? null
  const multi = patients.length > 1
  const canBook = has('online_booking')
  const showInvoices = cfg('patient_portal', 'show_invoices') !== false
  const showRx = cfg('patient_portal', 'show_prescriptions') !== false
  // one line per profile: which clinic, age, record code (a login can span several clinics)
  const profileLine = (p: Patient) => [linkedClinics.find((c) => c.id === p.clinic_id)?.name, ageOf(p) != null ? `${ageOf(p)} yrs` : null, p.code].filter(Boolean).join(' · ')
  const switchTo = (id: string) => { if (id !== patient.id) void selectPatient(id) }

  const cancel = async (id: string) => {
    if (!(await confirm({ title: 'Cancel this appointment?', confirm: 'Yes, cancel', danger: true }))) return
    await db.table('appointments').update(id, { status: 'cancelled', cancel_reason: 'Cancelled by patient' }); toast.success('Appointment cancelled')
  }
  const out = () => void signOut().then(() => { clearPortalOrg(); nav('/app/login') })
  const multiClinic = linkedOrgs.length > 1

  const d: PortalCtx = {
    patient, patients, org, clinic, appts, upcoming, past, invoices, rx, due, types, M, canBook, showInvoices, showRx,
    plans, planItems: planIds.length ? planItems : [], docs: showDocs ? docs : [], showDocs,
    // the booking page opens with this patient's name and mobile filled in, so they only pick a time
    bookUrl: `/book/${org?.slug}?${new URLSearchParams({ name: [patient.first_name, patient.last_name].filter(Boolean).join(' '), phone: patient.phone ?? '' }).toString()}`,
    allowCancel: cfg('patient_portal', 'allow_cancel') !== false, upi: String(cfg('billing', 'upi_id') ?? ''), upiTpl: String(cfg('billing', 'upi_note') ?? ''), onCancel: (id) => void cancel(id),
  }

  const NAV = [
    { to: '/portal', label: 'Home', icon: <Home />, end: true },
    { to: '/portal/visits', label: 'Visits', icon: <CalendarDays /> },
    ...(showInvoices ? [{ to: '/portal/invoices', label: 'Invoices', icon: <ReceiptIndianRupee />, note: due > 0 ? money(due) : '' }] : []),
    ...(showRx ? [{ to: '/portal/prescriptions', label: 'Prescriptions', icon: <Pill /> }] : []),
  ]
  // the plan sits in the sidebar and the avatar menu (the phone tab bar keeps four tabs)
  const planNav: { to: string; label: string; icon: React.ReactNode; end?: boolean; note?: string }[] = [...(plans.length > 0 ? [{ to: '/portal/plan', label: 'Treatment plan', icon: <ClipboardList /> }] : []), ...(showDocs ? [{ to: '/portal/documents', label: 'X-rays & documents', icon: <FileImage /> }] : []), ...(has('privacy') ? [{ to: '/portal/privacy', label: 'Privacy & consent', icon: <ShieldCheck /> }] : [])]
  const isActive = (to: string, end?: boolean) => (end ? loc.pathname.replace(/\/$/, '') === to : loc.pathname.startsWith(to))

  const menuItems = [
    ...(canBook ? [{ label: 'Book an appointment', icon: <CalendarPlus className="size-4" />, onClick: () => nav(d.bookUrl) }] : []),
    ...(plans.length > 0 ? [{ label: 'Treatment plan', icon: <ClipboardList className="size-4" />, onClick: () => nav('/portal/plan') }] : []),
    ...(showDocs ? [{ label: 'X-rays & documents', icon: <FileImage className="size-4" />, onClick: () => nav('/portal/documents') }] : []),
    ...(has('privacy') ? [{ label: 'Privacy & consent', icon: <ShieldCheck className="size-4" />, onClick: () => nav('/portal/privacy') }] : []),
    ...(clinic?.address ? [{ label: 'Clinic directions', icon: <MapPin className="size-4" />, onClick: () => window.open(`https://maps.google.com/?q=${encodeURIComponent(clinic.address!)}`, '_blank', 'noopener') }] : []),
    ...(clinic?.phone ? [{ label: 'Call the clinic', icon: <Phone className="size-4" />, onClick: () => { window.location.href = `tel:${clinic.phone}` } }] : []),
    ...(multiClinic ? [{ label: 'Switch clinic', icon: <Building2 className="size-4" />, onClick: () => void chooseClinic(null) }] : []),
    ...(multi ? ['divider' as const, ...patients.map((p) => ({
      label: <span className="flex items-center gap-2"><span>{p.first_name}<span className="block text-xs text-muted">{profileLine(p)}</span></span>{p.id === patient.id && <Check className="size-3.5 text-accent-text" />}</span>,
      icon: <Avatar name={p.first_name} size={20} />,
      onClick: () => switchTo(p.id),
    }))] : []),
    'divider' as const,
    { label: 'Sign out', icon: <LogOut className="size-4" />, danger: true, onClick: out },
  ]

  const sidebar = (
    <aside className="card flex h-full w-[250px] flex-col overflow-hidden !rounded-[22px] p-3">
      <div className="px-1.5 pb-3 pt-1"><NavLink to="/portal"><Logo /></NavLink></div>
      <div className="label px-2 pb-2 pt-1">Menu</div>
      <nav className="space-y-0.5">
        {([...NAV, ...planNav] as typeof planNav).map((i) => {
          const active = isActive(i.to, i.end)
          return (
            <NavLink key={i.to} to={i.to} end={i.end} className={cn('relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] transition-colors', active ? 'text-ink' : 'text-ink-2 hover:text-ink')}>
              {active && <motion.span layoutId="portal-nav-active" className="absolute inset-0 rounded-xl bg-[rgb(var(--line)/0.08)] ring-1 ring-[rgb(var(--line)/0.06)]" transition={{ type: 'spring', stiffness: 420, damping: 36 }} />}
              <span className="relative [&>svg]:size-[18px]">{i.icon}</span>
              <span className="relative flex-1">{i.label}</span>
              {i.note && <span className="relative rounded-full bg-[rgb(var(--line)/0.1)] px-1.5 text-[11px] font-medium num">{i.note}</span>}
            </NavLink>
          )
        })}
      </nav>
      {canBook && <Button variant="primary" className="mt-4 w-full justify-center" icon={<CalendarPlus className="size-4" />} onClick={() => nav(d.bookUrl)}>Book appointment</Button>}
      <div className="mt-auto space-y-2 border-t hairline pt-3">
        {clinic && (
          <div className="px-2 text-xs text-muted">
            <div className="truncate font-medium text-ink-2">{org?.name}</div>
            <div className="truncate">{clinic.name}</div>
            {multiClinic && <button onClick={() => void chooseClinic(null)} className="mt-1 flex items-center gap-1.5 text-accent-text hover:underline"><Building2 className="size-3" />Switch clinic</button>}
            {clinic.phone && <a href={`tel:${clinic.phone}`} className="mt-0.5 flex items-center gap-1.5 hover:text-ink"><Phone className="size-3" />{clinic.phone}</a>}
          </div>
        )}
        <button onClick={out} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] text-ink-2 hover:text-ink"><LogOut className="size-[18px]" />Sign out</button>
      </div>
    </aside>
  )

  return (
    <>
    <ImpersonationBar />
    <div className="app-backdrop" />
    <div className="flex min-h-dvh gap-3 p-0 lg:p-3">
      {isDesktop && <div className="sticky top-3 h-[calc(100dvh-24px)] shrink-0">{sidebar}</div>}
      <div className="min-w-0 flex-1">
        <header className="no-print sticky top-0 z-30 flex items-center justify-between gap-3 bg-bg/70 px-4 py-3 backdrop-blur-xl lg:static lg:bg-transparent lg:px-2 lg:pt-1 lg:backdrop-blur-none">
          {isDesktop ? <span /> : <Logo tag={false} />}
          <Menu align="right" items={menuItems} trigger={
            <span className="flex items-center gap-2 rounded-full border hairline py-1 pl-1 pr-3 text-sm transition hover:bg-[rgb(var(--line)/0.04)]" aria-label="Open menu">
              <Avatar name={patient.first_name} size={28} />
              <span className="max-w-32 truncate">{patient.first_name}</span>
              <span className="text-muted">{multi ? `+${patients.length - 1}` : ''}</span>
            </span>
          } />
        </header>

        <main className="mx-auto max-w-4xl px-4 pb-28 pt-2 lg:px-2 lg:pb-8">
          {multi && (
            <section className="mb-6" aria-label="Profiles on this login">
              <div className="mb-2 flex items-center gap-2 text-sm text-ink-2"><Users className="size-4" />Viewing {patient.first_name}'s details</div>
              <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
                {patients.map((p) => {
                  const on = p.id === patient.id
                  return (
                    <button key={p.id} type="button" aria-pressed={on} onClick={() => switchTo(p.id)}
                      className={cn('flex shrink-0 items-center gap-2.5 rounded-2xl border px-3 py-2 text-left transition', on ? 'border-accent/60 bg-accent/15' : 'hairline hover:bg-[rgb(var(--line)/0.04)]')}>
                      <Avatar name={p.first_name} size={34} />
                      <span className="pr-1"><span className="block text-sm font-medium">{p.first_name}</span><span className="block text-xs text-muted">{profileLine(p)}</span></span>
                      {on && <Check className="size-4 text-accent-text" />}
                    </button>
                  )
                })}
              </div>
            </section>
          )}
          <Routes>
            <Route index element={<PortalHome d={d} />} />
            <Route path="visits" element={<PortalVisits d={d} />} />
            <Route path="invoices" element={showInvoices ? <PortalInvoices d={d} /> : <Navigate to="/portal" replace />} />
            <Route path="plan" element={<PortalPlan d={d} />} />
            <Route path="documents" element={showDocs ? <PortalDocuments d={d} /> : <Navigate to="/portal" replace />} />
            <Route path="privacy" element={has('privacy') ? <PortalPrivacy d={d} /> : <Navigate to="/portal" replace />} />
            <Route path="prescriptions" element={showRx ? <PortalPrescriptions d={d} /> : <Navigate to="/portal" replace />} />
            <Route path="*" element={<Navigate to="/portal" replace />} />
          </Routes>
        </main>
      </div>
    </div>

    {!isDesktop && (
      <nav className="no-print fixed inset-x-3 bottom-3 z-30 flex items-center justify-around rounded-2xl border hairline bg-surface/95 px-2 py-1.5 shadow-2xl backdrop-blur-xl" style={{ paddingBottom: 'max(6px, env(safe-area-inset-bottom))' }}>
        {NAV.map((i) => {
          const active = isActive(i.to, i.end)
          return (
            <NavLink key={i.to} to={i.to} end={i.end} className="relative flex flex-1 flex-col items-center gap-0.5 py-1.5 text-[11px]">
              {active && <motion.span layoutId="portal-tab-active" className="absolute inset-0 rounded-xl bg-accent/15" />}
              <span className={cn('relative [&>svg]:size-5', active ? 'text-accent-text' : 'text-muted')}>{i.icon}</span>
              <span className={cn('relative', active ? 'text-ink' : 'text-muted')}>{i.label}</span>
            </NavLink>
          )
        })}
      </nav>
    )}
    </>
  )
}
