import { Link } from 'react-router-dom'
/* Settings → Automations. The rules run in the database every 5 minutes (app.run_automations),
   so they work even when nobody has the app open. Wording lives in message_templates by key. */
import { useState } from 'react'
import { motion } from 'framer-motion'
import { BellRing, CalendarCheck2, Moon, Play, RotateCcw, Star, Sun, Plug } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import { useTenant } from '@/app/tenant'
import { useList } from '@/lib/hooks'
import { featureByKey, defaultFeatureConfig } from '@/config/features'
import { Badge, Button, Card, PageHeader } from '@/components/ui/core'
import { Drawer } from '@/components/ui/overlay'
import { Input, Label, Textarea, Toggle } from '@/components/ui/form'

interface Rule {
  key: string; template: string; title: string; who: 'Patient' | 'Doctor'; icon: React.ReactNode; feature: 'automations' | 'reviews'; toggle?: string
  when: (c: Record<string, unknown>) => string; vars: string[]; text: string
  fields?: { key: string; label: string; type: 'number' | 'time' | 'text'; placeholder?: string }[]
}

export const RULES: Rule[] = [
  { key: 'reminder', template: 'appointment_reminder', title: 'Appointment reminder + one-tap confirm', who: 'Patient', icon: <CalendarCheck2 />, feature: 'automations', toggle: 'reminders',
    when: (c) => `${c.reminder_hours ?? 24} h before each visit. Patient taps the link to confirm, reschedule or cancel, and the clinic gets an instant notification.`,
    vars: ['name', 'clinic', 'doctor', 'when', 'link'], fields: [{ key: 'reminder_hours', label: 'Hours before', type: 'number' }],
    text: 'Hi {{name}}, a reminder of your appointment at {{clinic}} with {{doctor}} on {{when}}. Tap to confirm or reschedule: {{link}}' },
  { key: 'follow_up', template: 'follow_up', title: 'Follow-up visit reminder', who: 'Patient', icon: <RotateCcw />, feature: 'automations', toggle: 'follow_ups',
    when: (c) => `${c.follow_up_days_before ?? 1} day(s) before the “next visit” date on a prescription, if no appointment is booked yet. One-tap booking link.`,
    vars: ['name', 'clinic', 'date', 'link'], fields: [{ key: 'follow_up_days_before', label: 'Days before', type: 'number' }],
    text: 'Hi {{name}}, your follow-up visit at {{clinic}} is due on {{date}}. Book your slot in one tap: {{link}}' },
  { key: 'review', template: 'review_request', title: 'Google review request', who: 'Patient', icon: <Star />, feature: 'reviews',
    when: (c) => `${c.delay_minutes ?? 120} min after a visit is marked completed. At most once every 60 days per patient.`,
    vars: ['name', 'clinic', 'link'], fields: [{ key: 'review_url', label: 'Google review link', type: 'text', placeholder: 'https://g.page/r/…/review' }, { key: 'delay_minutes', label: 'Minutes after visit', type: 'number' }],
    text: 'Hi {{name}} 😊 Thank you for visiting {{clinic}} today! We hope you are smiling brighter. If you have a minute, a Google review would mean a lot to our team: {{link}}' },
  { key: 'morning', template: 'doctor_morning', title: 'Doctor morning brief', who: 'Doctor', icon: <Sun />, feature: 'automations', toggle: 'doctor_morning',
    when: (c) => `Every day at ${c.morning_time ?? '08:00'}: total appointments today, first and last appointment time.`,
    vars: ['doctor', 'date', 'count', 'first', 'last'], fields: [{ key: 'morning_time', label: 'Time', type: 'time' }],
    text: 'Good morning {{doctor}} ☀️ Today ({{date}}) you have {{count}} appointment(s). First at {{first}}, last at {{last}}. Have a great day!' },
  { key: 'night', template: 'doctor_night', title: 'Doctor good-night summary', who: 'Doctor', icon: <Moon />, feature: 'automations', toggle: 'doctor_night',
    when: (c) => `Every day at ${c.night_time ?? '21:00'}: patients seen and payments collected today (owners get clinic totals).`,
    vars: ['doctor', 'patients', 'amount', 'scope'], fields: [{ key: 'night_time', label: 'Time', type: 'time' }],
    text: 'Good night {{doctor}} 🌙 Today\'s summary{{scope}}: {{patients}} patient(s) seen, ₹{{amount}} collected. Rest well!' },
]

export default function Automations() {
  const { org, features, has, can } = useTenant()
  const templates = useList('message_templates').rows
  const logs = useList('message_logs', { filters: [{ column: 'kind', op: 'in', value: RULES.map((r) => r.template) }], order: [{ column: 'sent_at', ascending: false }], limit: 8 }).rows
  const [edit, setEdit] = useState<Rule | null>(null)
  const [running, setRunning] = useState(false)

  const cfgOf = (f: Rule['feature']) => ({ ...defaultFeatureConfig(featureByKey[f]), ...(features[f]?.config ?? {}) }) as Record<string, unknown>
  const isOn = (r: Rule) => has(r.feature) && (!r.toggle || cfgOf(r.feature)[r.toggle] !== false) && (r.key !== 'review' || !!cfgOf('reviews').review_url)

  const saveCfg = async (f: Rule['feature'], patch: Record<string, unknown>, enable?: boolean) => {
    const row = features[f]
    const config = { ...cfgOf(f), ...patch }
    if (row) await db.table('org_features').update(row.id, { config, ...(enable != null ? { enabled: enable } : {}) })
    else await db.table('org_features').insert({ org_id: org!.id, feature_key: f, enabled: enable ?? true, config })
  }
  const toggle = async (r: Rule, v: boolean) => {
    if (r.toggle) await saveCfg(r.feature, { [r.toggle]: v }, v ? true : undefined)
    else await saveCfg(r.feature, {}, v)
    toast.success(`${r.title} ${v ? 'on' : 'off'}`)
  }
  const runNow = async () => {
    setRunning(true)
    try { const r = await db.fn.call<{ sent: number }>('run_automations_now', { org_id: org!.id }); toast.success(r?.sent ? `${r.sent} message(s) sent` : 'Nothing due right now', { description: 'Rules also run automatically every 5 minutes.' }) }
    catch (e) { toast.error((e as Error).message) } finally { setRunning(false) }
  }

  return (
    <div>
      <PageHeader title="Automations" subtitle="Runs on its own every 5 minutes, even when nobody has DentoSys open."
        actions={can('comms.manage') && <Button icon={<Play className="size-4" />} loading={running} onClick={() => void runNow()}>Run now</Button>} />
      <Card className="mb-3 flex flex-wrap items-center gap-3 p-4 text-sm"><Plug className="size-5 text-accent-text" /><span className="flex-1 text-ink-2">Messages go out through your own WhatsApp/SMS provider. Until one is connected they're saved in the message log as <b>queued</b>.</span><Link to="/app/settings/messaging"><Button size="sm">Messaging API</Button></Link></Card>
      <div className="grid gap-3 lg:grid-cols-2">
        {RULES.map((r, i) => {
          const on = isOn(r)
          const c = cfgOf(r.feature)
          return (
            <motion.div key={r.key} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
              <Card hover className="flex h-full cursor-pointer items-start gap-4 p-5" onClick={() => setEdit(r)}>
                <span className={`grid size-10 shrink-0 place-items-center rounded-2xl [&>svg]:size-5 ${on ? 'bg-accent text-accent-ink' : 'bg-[rgb(var(--line)/0.08)] text-muted'}`}>{r.icon}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 font-medium">{r.title}<Badge tone={r.who === 'Doctor' ? 'violet' : 'mint'}>{r.who}</Badge></div>
                  <div className="mt-1 text-sm text-muted">{r.when(c)}</div>
                  {r.key === 'review' && !c.review_url && <div className="mt-1 text-xs text-clay">Add your Google review link to switch this on.</div>}
                </div>
                <div onClick={(e) => e.stopPropagation()}><Toggle label={r.title} checked={on} disabled={!can('comms.manage') || (r.key === 'review' && !c.review_url)} onChange={(v) => void toggle(r, v)} /></div>
              </Card>
            </motion.div>
          )
        })}
      </div>
      <Card className="mt-3 pb-3">
        <div className="flex items-center gap-2 px-5 pt-4 text-[15px] font-medium"><BellRing className="size-4 text-accent-text" />Recent automated messages</div>
        <div className="mt-2 divide-y divide-[rgb(var(--line)/0.08)] px-5">
          {logs.length === 0 && <div className="py-4 text-sm text-muted">Nothing sent yet.</div>}
          {logs.map((l) => <div key={l.id} className="flex items-start gap-3 py-2.5 text-sm"><Badge tone={l.status === 'failed' ? 'rose' : l.status === 'queued' ? 'neutral' : 'mint'}>{l.status}</Badge><span className="min-w-0 flex-1 truncate text-ink-2">{l.body}</span><span className="shrink-0 text-xs text-muted">{new Date(l.sent_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span></div>)}
        </div>
      </Card>
      {edit && <RuleDrawer rule={edit} cfg={cfgOf(edit.feature)} template={templates.find((t) => t.key === edit.template && t.is_active)} onClose={() => setEdit(null)} onSaveCfg={(p) => saveCfg(edit.feature, p)} />}
    </div>
  )
}

function RuleDrawer({ rule, cfg, template, onClose, onSaveCfg }: { rule: Rule; cfg: Record<string, unknown>; template?: { id: string; body: string }; onClose: () => void; onSaveCfg: (p: Record<string, unknown>) => Promise<void> }) {
  const { org } = useTenant()
  const [text, setText] = useState(template?.body ?? rule.text)
  const [vals, setVals] = useState<Record<string, unknown>>(Object.fromEntries((rule.fields ?? []).map((f) => [f.key, cfg[f.key] ?? ''])))
  const sample: Record<string, string> = { name: 'Rekha', clinic: org?.name ?? 'Clinic', doctor: 'Dr. Arora', when: 'Tue 25 Nov, 11:30 AM', date: 'Tue 25 Nov', link: `${location.origin}/c/…`, count: '9', first: '10:00 AM', last: '07:30 PM', patients: '14', amount: '38,500', scope: '' }
  const preview = text.replace(/\{\{(\w+)\}\}/g, (_, k) => sample[k] ?? `{{${k}}}`)
  const save = async () => {
    const patch = Object.fromEntries(Object.entries(vals).map(([k, v]) => [k, rule.fields?.find((f) => f.key === k)?.type === 'number' ? Number(v) || 0 : v]))
    await onSaveCfg(patch)
    if (text.trim() !== (template?.body ?? rule.text)) {
      if (template) await db.table('message_templates').update(template.id, { body: text })
      else await db.table('message_templates').insert({ org_id: org!.id, key: rule.template, name: rule.title, channel: 'whatsapp', body: text, is_active: true })
    }
    toast.success('Saved'); onClose()
  }
  return (
    <Drawer open onClose={onClose} title={rule.title} subtitle={`Sent to: ${rule.who.toLowerCase()}`} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={() => void save()}>Save</Button></>}>
      <div className="space-y-4">
        {(rule.fields ?? []).map((f) => <div key={f.key}><Label>{f.label}</Label><Input type={f.type} value={String(vals[f.key] ?? '')} placeholder={f.placeholder} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} /></div>)}
        <div>
          <Label>Message</Label>
          <Textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="mt-1.5 flex flex-wrap gap-1">{rule.vars.map((v) => <button key={v} type="button" onClick={() => setText((t) => `${t}{{${v}}}`)} className="rounded-full border hairline px-2 py-0.5 font-mono text-[11px] text-muted hover:text-ink">{`{{${v}}}`}</button>)}
            <button type="button" onClick={() => setText(rule.text)} className="ml-auto text-[11px] text-muted hover:text-ink">Reset to default</button></div>
        </div>
        <div><Label>Preview</Label><div className="rounded-2xl rounded-tl-sm bg-[#dcf8c6] px-3.5 py-2.5 text-sm whitespace-pre-wrap text-[#111]">{preview}</div></div>
        {rule.who === 'Doctor' && <p className="text-xs text-muted">Goes to each doctor's mobile from <b>My profile</b>, and also appears in their notification bell.</p>}
      </div>
    </Drawer>
  )
}
