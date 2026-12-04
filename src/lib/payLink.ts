/* Online payment links (Razorpay, Cashfree or Stripe, set in Settings → Online payments).
   The link is made server-side by the payment-link Edge Function, which holds the keys; the browser only gets the URL.
   Staff pass the invoice id; the patient's invoice page passes the invoice share token. */
import { db } from '@/data'

export async function getPayLink(a: { invoice_id: string } | { token: string }): Promise<string> {
  const r = await db.fn.call<{ url?: string }>('payment_link', a)
  if (!r?.url) throw new Error('Could not make the payment link')
  return r.url
}
