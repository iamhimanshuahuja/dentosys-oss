/* Change the signed-in user's password. Used on My profile, HQ → My account and the reset-password page. */
import { useState } from 'react'
import { toast } from 'sonner'
import { db } from '@/data'
import { Button, Card, CardHeader } from '@/components/ui/core'
import { Input, Label } from '@/components/ui/form'

export function ChangePasswordCard({ title = 'Change password', cta = 'Update password', onDone }: { title?: string; cta?: string; onDone?: () => void }) {
  const [pw, setPw] = useState({ a: '', b: '' })
  const [busy, setBusy] = useState(false)
  const save = async () => {
    if (pw.a.length < 8) return toast.error('Use at least 8 characters')
    if (pw.a !== pw.b) return toast.error('Passwords do not match')
    setBusy(true)
    try { await db.auth.updatePassword(pw.a); toast.success('Password changed'); setPw({ a: '', b: '' }); onDone?.() }
    catch (e) { toast.error((e as Error).message || 'Could not change the password') }
    finally { setBusy(false) }
  }
  return (
    <Card className="pb-5">
      <CardHeader title={title} />
      <form className="space-y-3 px-5 pt-4" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <div><Label>New password</Label><Input type="password" autoComplete="new-password" value={pw.a} onChange={(e) => setPw({ ...pw, a: e.target.value })} /></div>
        <div><Label>Confirm new password</Label><Input type="password" autoComplete="new-password" value={pw.b} onChange={(e) => setPw({ ...pw, b: e.target.value })} /></div>
        <p className="text-xs text-muted">At least 8 characters.</p>
        <div className="flex justify-end"><Button type="submit" variant="primary" loading={busy}>{cta}</Button></div>
      </form>
    </Card>
  )
}
