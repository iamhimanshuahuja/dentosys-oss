/* HQ → My account: the super admin's own name, mobile and password (HQ has no clinic profile page). */
import { useState } from 'react'
import { toast } from 'sonner'
import { db } from '@/data'
import { useSession } from '@/app/session'
import { Avatar, Button, Card, PageHeader } from '@/components/ui/core'
import { Input, Label, PhoneInput } from '@/components/ui/form'
import { ChangePasswordCard } from '@/components/ChangePassword'
import { QRShareCard } from '@/components/QRCode'

export default function HQAccount() {
  const { session } = useSession()
  const u = session?.user
  const [name, setName] = useState(u?.full_name ?? '')
  const [phone, setPhone] = useState(u?.phone ?? '')
  if (!u) return null
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="My account" subtitle="Your super admin login." />
      <Card className="mb-3 flex items-center gap-4 p-5"><Avatar name={u.full_name ?? u.email ?? ''} size={60} /><div><div className="text-lg font-medium">{u.full_name}</div><div className="text-sm text-muted">{u.email} · Super admin</div></div></Card>
      <Card className="mb-3 space-y-4 p-5">
        <div><Label>Full name</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div><Label>Mobile</Label><PhoneInput value={phone} onChange={setPhone} /></div>
        <div className="flex justify-end"><Button variant="primary" onClick={() => void db.table('profiles').update(u.id, { full_name: name, phone }).then(() => toast.success('Profile updated'), (e: Error) => toast.error(e.message))}>Save</Button></div>
      </Card>
      <ChangePasswordCard />
      <div className="mt-3">
        <QRShareCard title="Quick-setup QR: start a free trial" subtitle="Show or print this at demos and dental events. Scanning opens the 14-day free trial sign-up."
          url={`${window.location.origin}/app/onboarding?ref=qr`} filename="dentosys-free-trial-qr" posterTitle="Try DentoSys free for 14 days" posterSubtitle="Scan to set up your clinic in 2 minutes" />
      </div>
    </div>
  )
}
