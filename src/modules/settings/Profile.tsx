import { useState } from 'react'
import { toast } from 'sonner'
import { db } from '@/data'
import { useSession } from '@/app/session'
import { useTenant } from '@/app/tenant'
import { Avatar, Button, Card, CardHeader, PageHeader } from '@/components/ui/core'
import { Input, Label, PhoneInput } from '@/components/ui/form'
import { SignaturePad } from '@/components/SignaturePad'
import { ChangePasswordCard } from '@/components/ChangePassword'
import type { Membership } from '@/data/types'

export default function Profile() {
  const { session } = useSession()
  const { role, membership, impersonating } = useTenant()
  const u = session?.user
  const [name, setName] = useState(u?.full_name ?? '')
  const [phone, setPhone] = useState(u?.phone ?? '')
  if (!u) return null
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="My profile" />
      <Card className="mb-3 flex items-center gap-4 p-5"><Avatar name={(impersonating ? membership?.full_name : u.full_name) ?? ""} size={60} color={membership?.color} /><div><div className="text-lg font-medium">{impersonating ? membership?.full_name : u.full_name}</div><div className="text-sm text-muted">{impersonating ? membership?.email : u.email} · {role?.name}</div></div></Card>
      {!impersonating && <Card className="mb-3 space-y-4 p-5">
        <div><Label>Full name</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div><Label>Mobile</Label><PhoneInput value={phone} onChange={setPhone} /></div>
        <div className="flex justify-end"><Button variant="primary" onClick={() => void db.table('profiles').update(u.id, { full_name: name, phone }).then(() => toast.success('Profile updated'))}>Save</Button></div>
      </Card>}
      {membership && <PrintProfile m={membership} />}
      {!impersonating && <ChangePasswordCard />}
    </div>
  )
}

/** What prints under the doctor's name on prescriptions & invoices, plus the signature image. */
function PrintProfile({ m }: { m: Membership }) {
  const [f, setF] = useState({ title: m.title ?? '', qualifications: m.qualifications ?? '', specialization: m.specialization ?? '', registration_no: m.registration_no ?? '', phone: m.phone ?? '' })
  const [busy, setBusy] = useState(false)
  const save = async (patch: Record<string, unknown>, msg = 'Saved') => {
    setBusy(true)
    try { await db.fn.call('update_my_membership', { patch: { id: m.id, ...patch } }); toast.success(msg) } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Card className="mb-3 pb-5">
      <CardHeader title="Prescription & print profile" subtitle="Printed on your prescriptions and invoices. Your mobile also gets the morning and night summaries." />
      <div className="grid gap-4 px-5 pt-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><Label>Qualifications</Label><Input value={f.qualifications} onChange={(e) => setF({ ...f, qualifications: e.target.value })} placeholder="BDS, MDS (Endodontics)" /></div>
        <div><Label>Designation</Label><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Consultant Endodontist" /></div>
        <div><Label>Speciality</Label><Input value={f.specialization} onChange={(e) => setF({ ...f, specialization: e.target.value })} placeholder="Root canal & implants" /></div>
        <div><Label>Registration no.</Label><Input value={f.registration_no} onChange={(e) => setF({ ...f, registration_no: e.target.value })} placeholder="DCI / State council no." /></div>
        <div><Label>Mobile (WhatsApp)</Label><PhoneInput value={f.phone} onChange={(v) => setF({ ...f, phone: v })} /></div>
        <div className="flex justify-end sm:col-span-2"><Button variant="primary" loading={busy} onClick={() => void save(f, 'Print profile saved')}>Save</Button></div>
        <div className="sm:col-span-2"><Label>Signature</Label><SignaturePad value={m.signature_url} onChange={(v) => void save({ signature_url: v }, v ? 'Signature saved' : 'Signature removed')} /></div>
      </div>
    </Card>
  )
}
