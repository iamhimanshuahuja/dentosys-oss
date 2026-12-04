import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ArrowDown, ArrowUp, CheckCheck, ImagePlus, MessageCircle, Mail, Paperclip, Smartphone, Send, Users, X } from 'lucide-react'
import { endOfDay, parseISO, startOfDay, subMonths } from 'date-fns'
import { toast } from 'sonner'
import { db } from '@/data'
import { useTenant } from '@/app/tenant'
import { useIndex, useList } from '@/lib/hooks'
import { fmtDateTime, fullName, renderTemplate } from '@/lib/utils'
import { Badge, Button, Card, PageHeader, Stagger, Stat } from '@/components/ui/core'
import { Modal, Tabs } from '@/components/ui/overlay'
import { Label, PhoneInput, Select, Textarea } from '@/components/ui/form'
import { WhatsAppPreview, automatedNotice } from '@/components/WhatsAppPreview'
import { prepareImage, sendAttachment } from '@/lib/attachment'
import { fmtPhone } from '@/lib/phone'
import { PeriodPicker, usePeriod } from '@/components/PeriodPicker'

const ICON = { whatsapp: <MessageCircle className="size-4" />, sms: <Smartphone className="size-4" />, email: <Mail className="size-4" /> }

export default function Messages() {
  const nav = useNavigate()
  const { org, can, cfg, clinic, clinics } = useTenant()
  const [channel, setChannel] = useState('all')
  const period = usePeriod(org?.settings.week_starts_on ?? 1)
  const [sort, setSort] = useState<{ key: 'date' | 'patient' | 'channel' | 'status'; dir: 'asc' | 'desc' }>({ key: 'date', dir: 'desc' })
  const rangeFilters = [{ column: 'sent_at', op: 'gte' as const, value: startOfDay(parseISO(period.range.from)).toISOString() }, { column: 'sent_at', op: 'lte' as const, value: endOfDay(parseISO(period.range.to)).toISOString() }]
  const logs = useList('message_logs', { filters: [...(channel === 'all' ? [] : [{ column: 'channel', op: 'eq' as const, value: channel }]), ...rangeFilters], order: [{ column: 'sent_at', ascending: false }], limit: 1000 }).rows
  const ids = [...new Set(logs.map((l) => l.patient_id).filter(Boolean))] as string[]
  const P = useIndex(useList('patients', { filters: [{ column: 'id', op: 'in', value: ids }] }, { enabled: ids.length > 0 }).rows)
  const templates = useList('message_templates', { filters: [{ column: 'is_active', op: 'eq', value: true }] }).rows
  const [bulk, setBulk] = useState(false)
  const [b, setB] = useState({ audience: 'recall', template: '', body: '' })
  const [sending, setSending] = useState(false)
  // optional picture sent with the campaign message (kept in the browser only; sent as an attachment, never stored)
  const [img, setImg] = useState<{ blob: Blob; url: string; name: string } | null>(null)
  const [testTo, setTestTo] = useState('')
  const [testing, setTesting] = useState(false)
  const [progress, setProgress] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  useEffect(() => () => { if (img) URL.revokeObjectURL(img.url) }, [img])
  const clearImg = () => { setImg(null); if (fileRef.current) fileRef.current.value = '' }
  const closeBulk = () => { setBulk(false); clearImg(); setProgress('') }
  const pickImage = async (f?: File) => {
    if (!f) return
    if (!f.type.startsWith('image/')) return toast.error('Choose a photo (JPG, PNG or WebP)')
    try { const blob = await prepareImage(f); setImg({ blob, url: URL.createObjectURL(blob), name: f.name.replace(/\.[^.]+$/, '') + '.jpg' }) } catch (e) { toast.error((e as Error).message) }
  }
  const shown = useMemo(() => {
    const key = (l: (typeof logs)[number]) => ({ date: l.sent_at ?? '', patient: fullName(P[l.patient_id ?? '']).toLowerCase() || String(l.to), channel: l.channel, status: l.status } as const)[sort.key]
    return logs.map((l, i) => ({ l, i, k: key(l) })).sort((a, b) => (String(a.k).localeCompare(String(b.k)) * (sort.dir === 'asc' ? 1 : -1)) || a.i - b.i).map((x) => x.l)
  }, [logs, P, sort])
  const stats = useMemo(() => ({ total: logs.length, delivered: logs.filter((l) => ['delivered', 'read'].includes(l.status)).length, read: logs.filter((l) => l.status === 'read').length, failed: logs.filter((l) => l.status === 'failed').length }), [logs])
  const provider = String(cfg('messaging', 'whatsapp_provider') ?? 'none')

  const vars = (p?: { first_name?: string }) => ({ patient_name: p?.first_name ?? 'Aarav', clinic_name: org?.name, booking_link: `${location.origin}/book/${org?.slug}` })
  const shownClinic = clinic ?? clinics[0]
  const notice = automatedNotice(shownClinic?.name ?? org?.name, shownClinic?.phone ? fmtPhone(shownClinic.phone) : null)

  /** One message to one patient: text only, or text + picture as an attachment. Returns the log status. */
  const sendOne = async (p: { id: string; phone?: string | null; first_name?: string }) => {
    const text = renderTemplate(b.body, vars(p))
    if (img) return sendAttachment({ patient_id: p.id, caption: text, kind: 'campaign', file: img.blob, file_name: img.name, mime: 'image/jpeg' })
    const log = await db.fn.call<{ status?: string } | null>('send_message', { patient_id: p.id, channel: 'whatsapp', to: p.phone, kind: 'campaign', body: text })
    return log?.status ?? 'sent'
  }

  const sendBulk = async () => {
    if (!b.body.trim() && !img) return toast.error('Write a message or add a picture')
    setSending(true)
    try {
      const filters = b.audience === 'dues' ? [{ column: 'balance', op: 'gt' as const, value: 0 }] : b.audience === 'recall' ? [{ column: 'last_visit_at', op: 'lte' as const, value: subMonths(new Date(), 6).toISOString() }] : []
      const { rows } = await db.table('patients').list({ filters: [{ column: 'org_id', op: 'eq', value: org!.id }, ...filters], limit: 200 })
      const tally = { sent: 0, skipped: 0, failed: 0 }
      let done = 0, firstError = ''
      const queue = [...rows]
      // a few at a time: pictures are bigger than text
      await Promise.all(Array.from({ length: Math.min(3, queue.length) }, async () => {
        for (let p = queue.shift(); p; p = queue.shift()) {
          try { const st = await sendOne(p); if (st === 'opted_out' || st === 'queued') tally.skipped++; else tally.sent++ }
          catch (e) { tally.failed++; firstError ||= (e as Error).message }
          setProgress(`Sending ${++done} of ${rows.length}…`)
        }
      }))
      closeBulk()
      const text = `${tally.sent} sent${tally.skipped ? `, ${tally.skipped} skipped (opted out or not connected)` : ''}${tally.failed ? `, ${tally.failed} failed` : ''}`
      if (tally.failed) toast.error(text, { description: firstError }); else toast.success(`Campaign: ${text}`)
    } catch (e) { toast.error((e as Error).message) } finally { setSending(false); setProgress('') }
  }

  /** Sends the message to one number first, with sample names filled in, so staff can see the real thing on a phone. */
  const sendTest = async () => {
    if (!testTo) return toast.error('Enter the mobile number to send the test to')
    if (!b.body.trim() && !img) return toast.error('Write a message or add a picture')
    setTesting(true)
    try {
      const text = renderTemplate(b.body, vars())
      const st = img
        ? await sendAttachment({ org_id: org!.id, to: testTo, caption: text, kind: 'test', file: img.blob, file_name: img.name, mime: 'image/jpeg' })
        : (await db.fn.call<{ status?: string } | null>('send_message', { org_id: org!.id, to: testTo, body: text, kind: 'test' }))?.status ?? 'sent'
      if (st === 'queued') toast.message('Test logged, not sent', { description: 'Sending is off or no provider is connected. Check Settings → Messaging API.' })
      else toast.success(`Test sent to ${fmtPhone(testTo)}`)
    } catch (e) { toast.error((e as Error).message) } finally { setTesting(false) }
  }

  return (
    <div>
      <PageHeader title="Messages" subtitle={provider === 'none' ? 'WhatsApp provider not connected — messages are logged only. Connect one in Settings → Features.' : `WhatsApp via ${provider}`}
        actions={<>{can('comms.manage') && <Button size="sm" onClick={() => nav('/app/settings/automations')}>Automations</Button>}{can('comms.send') && <Button variant="primary" icon={<Users className="size-4" />} onClick={() => setBulk(true)}>Campaign</Button>}</>} />
      <Stagger className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card className="p-4"><Stat label={`Sent ${period.range.short}`} value={stats.total} /></Card>
        <Card tint="olive" className="p-4"><Stat label="Delivered" value={`${stats.total ? Math.round((stats.delivered / stats.total) * 100) : 0}%`} /></Card>
        <Card tint="blue" className="p-4"><Stat label="Read" value={`${stats.total ? Math.round((stats.read / stats.total) * 100) : 0}%`} /></Card>
        <Card tint="clay" className="p-4"><Stat label="Failed" value={stats.failed} /></Card>
      </Stagger>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Tabs id="msg-ch" value={channel} onChange={setChannel} items={[{ value: 'all', label: 'All' }, { value: 'whatsapp', label: 'WhatsApp' }, { value: 'sms', label: 'SMS' }, { value: 'email', label: 'Email' }]} />
        <div className="ml-auto flex items-center gap-1">
          <Select aria-label="Sort by" className="!w-auto !py-1.5" value={sort.key} onChange={(e) => setSort({ key: e.target.value as typeof sort.key, dir: e.target.value === 'date' ? 'desc' : 'asc' })} options={[{ value: 'date', label: 'Sort: Date' }, { value: 'patient', label: 'Sort: Patient' }, { value: 'channel', label: 'Sort: Channel' }, { value: 'status', label: 'Sort: Status' }]} />
          <Button variant="ghost" size="icon" className="size-8" aria-label={sort.dir === 'asc' ? 'Ascending, switch to descending' : 'Descending, switch to ascending'} onClick={() => setSort({ ...sort, dir: sort.dir === 'asc' ? 'desc' : 'asc' })}>{sort.dir === 'asc' ? <ArrowUp className="size-4" /> : <ArrowDown className="size-4" />}</Button>
        </div>
      </div>
      <div className="mb-4"><PeriodPicker p={period} /></div>
      <Card className="divide-y divide-[rgb(var(--line)/0.07)] overflow-hidden">
        {shown.length === 0 && <div className="px-5 py-10 text-center text-sm text-muted">No messages in this period</div>}
        {shown.map((l, i) => (
          <motion.div key={l.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(i, 20) * 0.015 }} onClick={() => l.patient_id && nav(`/app/patients/${l.patient_id}?tab=messages`)} className="flex cursor-pointer items-start gap-3 px-5 py-3 hover:bg-[rgb(var(--line)/0.03)]">
            <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-[rgb(var(--line)/0.07)] text-muted">{ICON[l.channel]}</span>
            <div className="min-w-0 flex-1"><div className="text-sm font-medium">{fullName(P[l.patient_id ?? '']) || l.to}</div><div className="line-clamp-1 text-sm text-muted">{l.attachment_name && <span className="mr-1.5 inline-flex items-center gap-1 text-ink-2"><Paperclip className="size-3" />{l.attachment_name}</span>}{l.body}</div></div>
            <div className="shrink-0 text-right"><div className="text-[11px] text-muted">{fmtDateTime(l.sent_at)}</div><Badge tone={l.status === 'failed' ? 'rose' : l.status === 'read' ? 'sky' : 'neutral'} className="mt-1">{l.status === 'read' ? <><CheckCheck className="size-3" />read</> : l.status}</Badge></div>
          </motion.div>
        ))}
      </Card>
      <Modal open={bulk} onClose={closeBulk} size="lg" title="Send a campaign" subtitle="WhatsApp message to a patient segment, with an optional picture"
        footer={<><Button variant="ghost" onClick={closeBulk}>Cancel</Button><Button variant="primary" loading={sending} icon={<Send className="size-4" />} onClick={() => void sendBulk()}>{progress || 'Send'}</Button></>}>
        <div className="grid gap-5 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <div className="space-y-3">
            <div><Label>Audience</Label><Select value={b.audience} onChange={(e) => setB({ ...b, audience: e.target.value })} options={[{ value: 'recall', label: 'Not visited in 6+ months (recall)' }, { value: 'dues', label: 'Patients with pending dues' }, { value: 'all', label: 'All patients' }]} /></div>
            <div><Label>Template</Label><Select value={b.template} onChange={(e) => { const t = templates.find((x) => x.id === e.target.value); setB({ ...b, template: e.target.value, body: t?.body ?? b.body }) }} options={templates.map((t) => ({ value: t.id, label: t.name }))} placeholder="Write your own…" /></div>
            <div><Label help="{{patient_name}} {{clinic_name}} {{booking_link}}">Message</Label><Textarea rows={5} value={b.body} onChange={(e) => setB({ ...b, body: e.target.value })} /></div>
            <div>
              <Label>Picture (optional)</Label>
              <input ref={fileRef} type="file" accept="image/*" className="sr-only" aria-label="Choose a picture" onChange={(e) => void pickImage(e.target.files?.[0])} />
              <p className="mb-2 text-xs text-muted">Sent with the message as a picture. It is not saved on our servers.</p>
              {img ? (
                <div className="flex items-center gap-3 rounded-xl border hairline p-2">
                  <img src={img.url} alt="" className="size-14 rounded-lg object-cover" />
                  <div className="min-w-0 flex-1 text-sm"><div className="truncate">{img.name}</div><div className="text-xs text-muted">{Math.max(1, Math.round(img.blob.size / 1024))} KB</div></div>
                  <Button size="icon" variant="ghost" className="size-8" aria-label="Remove picture" onClick={clearImg}><X className="size-4" /></Button>
                </div>
              ) : <Button size="sm" variant="ghost" icon={<ImagePlus className="size-4" />} onClick={() => fileRef.current?.click()}>Add a picture</Button>}
            </div>
            <div className="rounded-2xl border hairline p-3">
              <Label>Send a test first</Label>
              <p className="mb-2 text-xs text-muted">Sends this message to one number, with sample names filled in, before you send to everyone.</p>
              <div className="flex gap-2"><PhoneInput className="flex-1" value={testTo} onChange={setTestTo} /><Button loading={testing} onClick={() => void sendTest()}>Send test</Button></div>
            </div>
          </div>
          <WhatsAppPreview body={renderTemplate(b.body, vars())} image={img?.url} notice={notice} className="h-fit md:sticky md:top-0" />
        </div>
      </Modal>
    </div>
  )
}

