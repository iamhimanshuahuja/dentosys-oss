/* "Pay online" on the patient's invoice page and in the portal: asks the server for a payment link, then opens it. */
import { useState } from 'react'
import { CreditCard } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/core'
import { getPayLink } from '@/lib/payLink'

export function PayOnlineButton({ token, amount, variant = 'secondary' }: { token: string; amount: number; variant?: 'primary' | 'secondary' }) {
  const [busy, setBusy] = useState(false)
  const go = async () => {
    setBusy(true)
    try { window.location.href = await getPayLink({ token }) }
    catch (e) { toast.error((e as Error).message); setBusy(false) }
  }
  return <Button size="sm" variant={variant} loading={busy} icon={<CreditCard className="size-4" />} onClick={() => void go()}>Pay ₹{amount.toLocaleString('en-IN')} online</Button>
}
