import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Building2, Save } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import type { Clinic, OrgSettings, WorkingHours } from '@/data/types'
import { useTenant } from '@/app/tenant'
import { Button, Card, CardHeader, PageHeader } from '@/components/ui/core'
import { Input, Label, Select, Textarea, Toggle } from '@/components/ui/form'
import { QRShareCard } from '@/components/QRCode'

const DAYS: (keyof WorkingHours)[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']

export default function ClinicSettings() {
  const nav = useNavigate()
  const { org, clinics, updateOrg, has } = useTenant()
  const [name, setName] = useState('')
  const [s, setS] = useState<OrgSettings | null>(null)
  const [clinic, setClinic] = useState<Clinic | null>(null)
  useEffect(() => { if (org) { setName(org.name); setS(org.settings) } }, [org])
  useEffect(() => { if (!clinic && clinics[0]) setClinic(clinics[0]) }, [clinics, clinic])
  if (!s) return null
  const set = <K extends keyof OrgSettings>(k: K, v: OrgSettings[K]) => setS({ ...s, [k]: v })

  const save = async () => { await updateOrg({ name, settings: s }); toast.success('Settings saved') }
  const saveHours = async () => { if (clinic) { await db.table('clinics').update(clinic.id, { working_hours: clinic.working_hours, phone: clinic.phone, address: clinic.address }); toast.success('Branch updated') } }

  return (
    <div>
      <PageHeader title="Clinic profile" subtitle="Organisation details, numbering and locale" actions={<Button variant="primary" icon={<Save className="size-4" />} onClick={() => void save()}>Save</Button>} />
      <div className="space-y-3">
        {org && <div className="grid gap-3 xl:grid-cols-2">
          {has('online_booking') && <QRShareCard title="Online booking link & QR" subtitle="Put it on Google, Instagram, your reception desk and visiting cards" url={`${location.origin}/book/${org.slug}`} filename={`${org.slug}-booking-qr`} posterTitle={`Book at ${org.name}`} posterSubtitle="Scan to book your appointment in under a minute" />}
          {has('patient_portal') && <QRShareCard title="Patient portal QR" subtitle="Patients scan to see visits, prescriptions & bills" url={org.portal_key ? `${location.origin}/p/${org.portal_key}` : `${location.origin}/app/login`} filename={`${org.slug}-portal-qr`} posterTitle={org.name} posterSubtitle="Scan to log in with your mobile number" />}
        </div>}
        <Card className="grid gap-4 p-5 sm:grid-cols-2">
          <div className="sm:col-span-2"><Label>Organisation name</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div><Label>GSTIN</Label><Input value={s.gstin ?? ''} onChange={(e) => set('gstin', e.target.value)} placeholder="06ABCDE1234F1Z5" /></div>
          <div><Label help="for dashboard progress">Monthly collection target (₹)</Label><Input type="number" value={String((s as { monthly_target?: number }).monthly_target ?? 900000)} onChange={(e) => setS({ ...s, monthly_target: Number(e.target.value) })} /></div>
          <div><Label>Invoice prefix</Label><Input value={s.invoice_prefix} onChange={(e) => set('invoice_prefix', e.target.value)} /></div>
          <div><Label>Patient ID prefix</Label><Input value={s.patient_prefix} onChange={(e) => set('patient_prefix', e.target.value)} /></div>
          <div><Label>Tooth numbering</Label><Select value={s.tooth_numbering} onChange={(e) => set('tooth_numbering', e.target.value as 'fdi')} options={[{ value: 'fdi', label: 'FDI (11–48)' }, { value: 'universal', label: 'Universal (1–32)' }]} /></div>
          <div><Label>Currency</Label><Select value={s.currency} onChange={(e) => set('currency', e.target.value)} options={['INR', 'USD', 'AED', 'GBP', 'EUR', 'CAD'].map((c) => ({ value: c, label: c }))} /></div>
          <div><Label>Timezone</Label><Select value={s.timezone} onChange={(e) => set('timezone', e.target.value)} options={['Asia/Kolkata', 'Asia/Dubai', 'Europe/London', 'America/Toronto', 'America/New_York'].map((c) => ({ value: c, label: c }))} /></div>
          <div><Label>Week starts on</Label><Select value={String(s.week_starts_on)} onChange={(e) => set('week_starts_on', Number(e.target.value) as 0 | 1)} options={[{ value: '1', label: 'Monday' }, { value: '0', label: 'Sunday' }]} /></div>
        </Card>

        <Card className="pb-5">
          <CardHeader title="Branch hours" subtitle="Used by the calendar and the online booking page" action={has('multi_clinic') ? <Button size="sm" variant="ghost" icon={<Building2 className="size-4" />} onClick={() => nav('/app/settings/branches')}>Manage branches</Button> : undefined} />
          {clinic && <div className="space-y-4 px-5 pt-4">
            {clinics.length > 1 && <Select value={clinic.id} onChange={(e) => setClinic(clinics.find((c) => c.id === e.target.value) ?? null)} options={clinics.map((c) => ({ value: c.id, label: c.name }))} />}
            <div className="grid gap-3 sm:grid-cols-2"><div><Label>Phone</Label><Input value={clinic.phone ?? ''} onChange={(e) => setClinic({ ...clinic, phone: e.target.value })} /></div><div><Label>Address</Label><Textarea rows={2} value={clinic.address ?? ''} onChange={(e) => setClinic({ ...clinic, address: e.target.value })} /></div></div>
            <div className="divide-y divide-[rgb(var(--line)/0.07)] rounded-2xl border hairline">
              {DAYS.map((d) => {
                const h = clinic.working_hours[d]
                const upd = (patch: Partial<typeof h>) => setClinic({ ...clinic, working_hours: { ...clinic.working_hours, [d]: { ...h, ...patch } } })
                return (
                  <div key={d} className="flex items-center gap-4 px-4 py-2.5">
                    <span className="w-10 text-sm font-medium capitalize">{d}</span>
                    <Toggle size="sm" label={`${d} open`} checked={h.open} onChange={(v) => upd({ open: v })} />
                    {h.open ? <div className="flex items-center gap-2"><Input type="time" aria-label={`${d} opens`} className="!w-32 !py-1.5" value={h.from} onChange={(e) => upd({ from: e.target.value })} /><span className="text-muted">to</span><Input type="time" aria-label={`${d} closes`} className="!w-32 !py-1.5" value={h.to} onChange={(e) => upd({ to: e.target.value })} /></div> : <span className="text-sm text-muted">Closed</span>}
                  </div>
                )
              })}
            </div>
            <div className="flex justify-end"><Button size="sm" onClick={() => void saveHours()}>Save branch</Button></div>
          </div>}
        </Card>
      </div>
    </div>
  )
}
