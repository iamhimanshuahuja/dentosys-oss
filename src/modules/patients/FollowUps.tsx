/* Patient → Follow-ups: schedule a WhatsApp reminder for the next visit. It sends on its own at the chosen time
   (pg_cron, every 5 min); the list shows what is queued, sent or failed. Pending dues can be added to the message. */
import { useMemo, useState } from 'react'
import { addDays, format, parseISO, setHours, setMinutes } from 'date-fns'
import { BellRing, CalendarClock, Pill, Send, Wallet, X } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import { useTenant } from '@/app/tenant'
import { useSession } from '@/app/session'
import { useList } from '@/lib/hooks'
import { fmtDate, fmtDateTime, money, renderTemplate } from '@/lib/utils'
import { Badge, Button, Card, CardHeader, EmptyState } from '@/components/ui/core'
import { Input, Label, Select, Textarea, Toggle } from '@/components/ui/form'
import { useConfirm } from '@/components/ui/overlay'
import type { FollowUp, Patient } from '@/data/types'

const DEFAULT_MSG = 'Hi {{name}}, this is a reminder from {{clinic}}: your follow-up visit is due on {{date}}. Book your slot in one tap: {{link}}'
const TONE: Record<FollowUp['status'], 'accent' | 'mint' | 'rose' | 'neutral'> = { scheduled: 'accent', sent: 'mint', failed: 'rose', cancelled: 'neutral' }
const LABEL: Record<FollowUp['status'], string> = { scheduled: 'Queued', sent: 'Sent', failed: 'Failed', cancelled: 'Cancelled' }

export function FollowUps({ p }: { p: Patient }) {
  const { org, can, clinic } = useTenant()
  const { session } = useSession()
  const confirm = useConfirm()
  const list = useList('follow_ups', { filters: [{ column: 'patient_id', op: 'eq', value: p.id }], order: [{ column: 'send_at', ascending: false }] }).rows
  const rxs = useList('prescriptions', { filters: [{ column: 'patient_id', op: 'eq', value: p.id }], order: [{ column: 'created_at', ascending: false }], limit: 20 }).rows
  const rxWithDate = rxs.filter((r) => r.follow_up_on)
  const [form, setForm] = useState(() => ({ prescription_id: rxWithDate[0]?.id ?? '', due_on: rxWithDate[0]?.follow_up_on ?? format(addDays(new Date(), 7), 'yyyy-MM-dd'), days_before: 1, time: '10:00', message: DEFAULT_MSG, include_dues: true }))
  const [busy, setBusy] = useState(false)
  const balance = Number(p.balance ?? 0)

  const sendAt = useMemo(() => {
    const [h, m] = form.time.split(':').map(Number)
    let d = setMinutes(setHours(addDays(parseISO(form.due_on), -Number(form.days_before || 0)), h || 10), m || 0)
    if (d < new Date()) d = new Date()
    return d
  }, [form.due_on, form.days_before, form.time])
  const preview = renderTemplate(form.message, { name: p.first_name, clinic: org?.name, date: fmtDate(form.due_on, 'd MMM'), link: `https://dentosys.in/book/${org?.slug}` })
    + (form.include_dues && balance > 0 ? `\n\nPending amount: ${money(balance)}. You can pay at the clinic or by UPI.` : '')

  const pickRx = (id: string) => {
    const rx = rxs.find((r) => r.id === id)
    setForm((f) => ({ ...f, prescription_id: id, due_on: rx?.follow_up_on ?? f.due_on }))
  }
  const schedule = async () => {
    if (!p.phone) return toast.error('This patient has no mobile number')
    if (!form.message.trim()) return toast.error('Write the message')
    setBusy(true)
    try {
      await db.table('follow_ups').insert({ org_id: org!.id, clinic_id: p.clinic_id ?? clinic?.id ?? null, patient_id: p.id, prescription_id: form.prescription_id || null,
        due_on: form.due_on, send_at: sendAt.toISOString(), message: form.message.trim(), include_dues: form.include_dues, status: 'scheduled', created_by: session?.user.id })
      toast.success(`Follow-up queued for ${fmtDateTime(sendAt)}`)
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  const sendNow = async (f: FollowUp) => {
    try {
      const r = await db.fn.call<string>('send_follow_up_now', { follow_up_id: f.id })
      if (r === 'sent') toast.success('Follow-up sent on WhatsApp'); else toast.error('Could not send. See the reason in the list.')
    } catch (e) { toast.error((e as Error).message) }
  }
  const cancel = async (f: FollowUp) => {
    if (!(await confirm({ title: 'Cancel this follow-up?', body: 'The message will not be sent.', confirm: 'Cancel follow-up', danger: true }))) return
    await db.table('follow_ups').update(f.id, { status: 'cancelled' })
  }
  const canSend = can('comms.send')

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.1fr]">
      <Card className="p-5">
        <CardHeader className="p-0 pb-4" title="Schedule a follow-up" subtitle="Sent on WhatsApp automatically at the time you pick." />
        {balance > 0 && <div className="mb-4 flex items-center gap-2 rounded-2xl bg-clay/12 p-3 text-sm"><Wallet className="size-4 text-clay" />Pending payment: <b className="num">{money(balance)}</b></div>}
        {!canSend ? <p className="text-sm text-muted">You need the "Send messages" permission to schedule follow-ups.</p> : (
          <div className="space-y-3.5">
            {rxWithDate.length > 0 && <div><Label help="Takes the next-visit date from the prescription">From prescription</Label>
              <Select value={form.prescription_id} onChange={(e) => pickRx(e.target.value)} placeholder="None (pick a date)"
                options={rxWithDate.map((r) => ({ value: r.id, label: `${fmtDate(r.created_at, 'd MMM')} Rx${r.diagnosis ? ` · ${r.diagnosis}` : ''} → next visit ${fmtDate(r.follow_up_on, 'd MMM')}` }))} /></div>}
            <div className="grid gap-3 sm:grid-cols-3">
              <div><Label required>Visit due on</Label><Input type="date" value={form.due_on} onChange={(e) => setForm({ ...form, due_on: e.target.value, prescription_id: '' })} /></div>
              <div><Label>Send (days before)</Label><Input type="number" min={0} value={form.days_before} onChange={(e) => setForm({ ...form, days_before: Number(e.target.value) })} /></div>
              <div><Label>At</Label><Input type="time" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} /></div>
            </div>
            <div><Label help="{{name}} {{clinic}} {{date}} {{link}}">Message</Label><Textarea rows={4} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></div>
            <label className="flex items-center justify-between gap-3 text-sm"><span>Add pending amount to the message{balance > 0 ? ` (${money(balance)})` : ' (when there is one)'}</span><Toggle checked={form.include_dues} onChange={(v) => setForm({ ...form, include_dues: v })} /></label>
            <div className="rounded-2xl border hairline p-3 text-sm"><div className="label mb-1">Preview · sends {fmtDateTime(sendAt)}</div><p className="whitespace-pre-line text-ink-2">{preview}</p></div>
            <div className="flex justify-end"><Button variant="primary" icon={<BellRing className="size-4" />} loading={busy} onClick={() => void schedule()}>Queue follow-up</Button></div>
          </div>
        )}
      </Card>
      <Card className="pb-2">
        <CardHeader title="Follow-ups" subtitle="Queued messages go out on their own; you can send one now or cancel it." />
        {list.length === 0 ? <EmptyState className="py-10" icon={<CalendarClock />} title="No follow-ups yet" body="Queue one from the form, or set a next-visit date on a prescription." /> : (
          <ul className="divide-y divide-line px-5">
            {list.map((f) => {
              const rx = rxs.find((r) => r.id === f.prescription_id)
              return (
                <li key={f.id} className="py-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={TONE[f.status]} dot>{LABEL[f.status]}</Badge>
                    <span className="text-sm font-medium">Visit {fmtDate(f.due_on, 'd MMM yyyy')}</span>
                    {rx && <span className="flex items-center gap-1 text-xs text-muted"><Pill className="size-3" />from Rx {fmtDate(rx.created_at, 'd MMM')}</span>}
                    <span className="ml-auto text-xs text-muted">{f.status === 'sent' && f.sent_at ? `sent ${fmtDateTime(f.sent_at)}` : f.status === 'scheduled' ? `sends ${fmtDateTime(f.send_at)}` : fmtDateTime(f.updated_at ?? f.send_at)}</span>
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-sm text-ink-2">{f.message}</p>
                  {f.include_dues && <div className="mt-1 text-xs text-muted">+ pending amount</div>}
                  {f.error && f.status === 'failed' && <div className="mt-1 text-xs text-rose">{f.error}</div>}
                  {canSend && f.status === 'scheduled' && <div className="mt-2 flex gap-2"><Button size="sm" icon={<Send className="size-3.5" />} onClick={() => void sendNow(f)}>Send now</Button><Button size="sm" variant="ghost" icon={<X className="size-3.5" />} onClick={() => void cancel(f)}>Cancel</Button></div>}
                  {canSend && f.status === 'failed' && <div className="mt-2"><Button size="sm" onClick={() => void db.table('follow_ups').update(f.id, { status: 'scheduled', error: null, send_at: new Date().toISOString() }).then(() => sendNow({ ...f, status: 'scheduled' }))}>Retry</Button></div>}
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </div>
  )
}
