import { endOfDay, format, parseISO, startOfDay, differenceInMinutes } from 'date-fns'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowRight, CheckCircle2, MonitorPlay, Timer, UserCheck, UserX, Armchair, UserPlus, ReceiptIndianRupee, QrCode } from 'lucide-react'
import { toast } from 'sonner'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { db } from '@/data'
import type { Appointment, AppointmentStatus, Patient } from '@/data/types'
import { useTenant } from '@/app/tenant'
import { useIndex, useList } from '@/lib/hooks'
import { cn, fmtTime, fullName } from '@/lib/utils'
import { APPT_STATUS } from '@/config/status'
import { Avatar, Badge, Button, PageHeader } from '@/components/ui/core'
import { useCheckIn } from '@/components/declaration/useCheckIn'
import { confirmRequest } from './requests'
import { WalkInDrawer } from './WalkIn'
import { useT } from '@/lib/i18n'
import { useReadyToBill } from '@/modules/billing/ReadyToBill'
import { Modal } from '@/components/ui/overlay'
import { QRShareCard } from '@/components/QRCode'
import { appUrl } from '@/modules/print/share'
import { MedicalAlertChips } from '@/components/MedicalAlerts'

const COLS: { key: AppointmentStatus[]; title: string; next?: AppointmentStatus; nextLabel?: string; icon: React.ReactNode }[] = [
  { key: ['requested', 'scheduled', 'confirmed'], title: 'Expected', next: 'checked_in', nextLabel: 'Check in', icon: <Timer className="size-4" /> },
  { key: ['checked_in'], title: 'Waiting', next: 'in_progress', nextLabel: 'Send to chair', icon: <UserCheck className="size-4" /> },
  { key: ['in_progress'], title: 'In chair', next: 'completed', nextLabel: 'Complete', icon: <Armchair className="size-4" /> },
  { key: ['completed'], title: 'Done', icon: <CheckCircle2 className="size-4" /> },
]

export default function Queue() {
  const nav = useNavigate()
  const { org, clinicId, clinics, members, membership, has, can, cfg } = useTenant()
  // doctors without "see all doctors" get their own patients; owners, front desk and assistants see the whole queue
  const mine = !can('appointments.view_all') && !!membership?.is_clinician
  const [qr, setQr] = useState(false)
  const { t } = useT()
  const [walkIn, setWalkIn] = useState(false)
  const [extra, setExtra] = useState<Record<string, Patient>>({})   // walk-ins added here, before the patient list refetches
  const canBill = has('billing') && can('billing.manage')
  const toBill = new Set(useReadyToBill(canBill).map((a) => a.id))
  const now = new Date()
  const { rows } = useList('appointments', { filters: [{ column: 'starts_at', op: 'gte', value: startOfDay(now).toISOString() }, { column: 'starts_at', op: 'lte', value: endOfDay(now).toISOString() }, ...(mine ? [{ column: 'doctor_id', op: 'eq' as const, value: membership!.id }] : [])], order: [{ column: 'starts_at' }] }, { scope: 'clinic' })
  const ids = rows.map((r) => r.patient_id)
  const P = { ...extra, ...useIndex(useList('patients', { filters: [{ column: 'id', op: 'in', value: ids }] }, { enabled: ids.length > 0 }).rows) }
  const T = useIndex(useList('appointment_types').rows)
  const M = useIndex(members)

  const { checkIn, modal } = useCheckIn((a) => fullName(P[a.patient_id]))
  const approve = (a: Appointment) => confirmRequest(a, P[a.patient_id])

  const advance = async (a: Appointment, to: AppointmentStatus) => {
    if (to === 'checked_in') { checkIn(a); return }
    const patch: Partial<Appointment> = { status: to }
    await db.table('appointments').update(a.id, patch)
    toast.success(`${fullName(P[a.patient_id])} → ${APPT_STATUS[to].label}`)
    // whoever bills can do it now; otherwise the visit waits in Billing → "waiting for a bill" (and in Done below)
    if (to === 'completed' && has('billing')) {
      if (canBill) toast(t('Create the invoice now?'), { action: { label: t('Bill'), onClick: () => nav(`/app/billing/new?patient=${a.patient_id}&appointment=${a.id}`) } })
      else toast(t('Sent to the billing desk'), { description: 'The front desk sees it under Billing.' })
    }
  }

  const displayClinic = clinicId === 'all' ? clinics[0]?.id : clinicId

  return (
    <div>
      <PageHeader title={mine ? t('My queue') : t("Today's queue")} subtitle={`${format(now, 'EEEE, d MMM')} · ${rows.filter((r) => r.status === 'checked_in').length} ${t('waiting')}`}
        actions={<>
          {can('appointments.manage') && <Button variant="primary" size="sm" icon={<UserPlus className="size-4" />} onClick={() => setWalkIn(true)}>{t('Add walk-in')}</Button>}
          {displayClinic && <Button variant="secondary" size="sm" icon={<MonitorPlay className="size-4" />} onClick={() => window.open(`/display/${displayClinic}`, '_blank')}>{t('Waiting-room display')}</Button>}
          {displayClinic && can('appointments.manage') && cfg('queue', 'self_checkin') !== false && <Button variant="secondary" size="sm" icon={<QrCode className="size-4" />} onClick={() => setQr(true)}>{t('Self check-in QR')}</Button>}
        </>} />
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {COLS.map((c) => {
          const list = rows.filter((r) => c.key.includes(r.status))
          return (
            <div key={c.title} className="card flex min-h-[200px] flex-col p-3">
              <div className="mb-3 flex items-center gap-2 px-1"><span className="text-muted">{c.icon}</span><span className="font-medium">{t(c.title)}</span><span className="ml-auto rounded-full bg-[rgb(var(--line)/0.08)] px-2 text-xs num">{list.length}</span></div>
              <div className="flex-1 space-y-2">
                <AnimatePresence initial={false}>
                  {list.map((a) => {
                    const wait = a.status === 'checked_in' ? differenceInMinutes(now, parseISO(a.updated_at ?? a.starts_at)) : null
                    return (
                      <motion.div layout layoutId={a.id} key={a.id} initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                        className="rounded-2xl border hairline bg-surface-2/70 p-3">
                        <div className="flex items-start gap-2.5">
                          {a.token_no ? <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-sm font-semibold text-accent-ink num">{a.token_no}</div> : <Avatar name={fullName(P[a.patient_id])} size={40} />}
                          <button onClick={() => nav(`/app/patients/${a.patient_id}`)} className="min-w-0 flex-1 text-left">
                            <div className="truncate text-sm font-medium">{fullName(P[a.patient_id]) || '…'}</div>
                            <div className="truncate text-[11px] text-muted">{fmtTime(a.starts_at)} · {T[a.type_id ?? '']?.name ?? 'Visit'}</div>
                            <div className="truncate text-[11px] text-muted">{M[a.doctor_id]?.full_name}</div>
                          </button>
                        </div>
                        {a.status === 'requested' && <Badge tone="cream" className="mt-2">{t('Booked online · needs approval')}</Badge>}
                        <MedicalAlertChips patient={P[a.patient_id]} className="mt-2" />
                        {wait != null && <div className={cn('mt-2 text-[11px]', wait > 20 ? 'text-rose' : 'text-muted')}>{t('Waiting {n} min', { n: wait })}</div>}
                        <div className="mt-2.5 flex gap-1.5">
                          {c.next && <Button size="sm" variant="primary" className="flex-1 justify-center" onClick={() => void advance(a, c.next!)}>{t(c.nextLabel ?? '')}<ArrowRight className="size-3.5" /></Button>}
                          {a.status === 'requested' && <Button size="sm" title="Approve the online booking and tell the patient on WhatsApp" onClick={() => void approve(a)}>{t('Approve')}</Button>}
                          {c.title === 'Expected' && <Button size="sm" variant="ghost" title={t('Mark no-show')} aria-label={t('Mark no-show')} onClick={() => void advance(a, 'no_show')}><UserX className="size-4" /></Button>}
                          {a.status === 'completed' && toBill.has(a.id) && <Button size="sm" variant="primary" className="flex-1 justify-center" icon={<ReceiptIndianRupee className="size-3.5" />} onClick={() => nav(`/app/billing/new?patient=${a.patient_id}&appointment=${a.id}`)}>{t('Bill')}</Button>}
                        </div>
                      </motion.div>
                    )
                  })}
                </AnimatePresence>
                {list.length === 0 && <div className="grid h-24 place-items-center rounded-2xl border border-dashed hairline text-xs text-muted">{t('Empty')}</div>}
              </div>
            </div>
          )
        })}
      </div>
      {modal}
      <Modal open={qr} onClose={() => setQr(false)} title={t('Self check-in QR')} subtitle="Print it for the reception desk. Patients scan it, type their mobile number and get a token on their phone.">
        {displayClinic && <QRShareCard title={clinics.find((c) => c.id === displayClinic)?.name ?? 'Self check-in'} subtitle="Works only while the queue's self check-in setting is on" url={`${appUrl(org)}/checkin/${displayClinic}`} filename={`checkin-${displayClinic.slice(0, 8)}`} posterTitle="Self check-in" posterSubtitle="Scan, type your mobile number, get your token" />}
      </Modal>
      <WalkInDrawer open={walkIn} onClose={() => setWalkIn(false)} onCreated={(a, p) => { setExtra((m) => ({ ...m, [p.id]: p })); checkIn(a) }} />
    </div>
  )
}
