/* Settings → Recall campaigns. Off until the owner switches it on. The rules run in the database every hour at the
   clinic's chosen send hour (app.run_campaigns, migration 0029); each message carries a ref so nobody gets it twice.
   Birthday and festival greetings are promotional, so patients who opted out of offers don't get them. */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarHeart, ClipboardList, Megaphone, PartyPopper, Plug, Send, Stethoscope, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import { useTenant } from '@/app/tenant'
import { useList } from '@/lib/hooks'
import { fmtDate } from '@/lib/utils'
import { defaultFeatureConfig, featureByKey } from '@/config/features'
import { Badge, Button, Card, PageHeader } from '@/components/ui/core'
import { Drawer } from '@/components/ui/overlay'
import { Input, Label, Select, Textarea, Toggle } from '@/components/ui/form'

type Cfg = Record<string, unknown>
interface Camp {
  key: 'checkup' | 'unfinished_plans' | 'birthday' | 'festivals'; kind: string; title: string; icon: React.ReactNode; promo: boolean
  msgKey: string; vars: string[]; text: string; when: (c: Cfg) => string
  fields?: { key: string; label: string; min?: number }[]
}
const CAMPS: Camp[] = [
  { key: 'checkup', kind: 'recall', title: 'Check-up recall', icon: <Stethoscope />, promo: false, msgKey: 'checkup_message', vars: ['name', 'clinic', 'months', 'link'],
    when: (c) => `Patients whose last visit was ${c.checkup_months ?? 6} months ago and who have nothing booked.`, fields: [{ key: 'checkup_months', label: 'Months since last visit', min: 1 }],
    text: 'Hi {{name}}, it has been {{months}} months since your last visit to {{clinic}}. Time for your check-up and cleaning. Book here: {{link}}' },
  { key: 'unfinished_plans', kind: 'plan_reminder', title: 'Unfinished treatment plans', icon: <ClipboardList />, promo: false, msgKey: 'plan_message', vars: ['name', 'clinic', 'plan', 'link'],
    when: (c) => `Accepted plans with steps still pending and no visit for ${c.plan_days ?? 30} days. At most once a month.`, fields: [{ key: 'plan_days', label: 'Days with no visit', min: 7 }],
    text: 'Hi {{name}}, your treatment ({{plan}}) at {{clinic}} is not finished yet. Leaving it can make it harder and costlier later. Book your next visit: {{link}}' },
  { key: 'birthday', kind: 'birthday', title: 'Birthday wishes', icon: <CalendarHeart />, promo: true, msgKey: 'birthday_message', vars: ['name', 'clinic', 'link'],
    when: () => 'On the patient’s birthday, once a year. Skips patients who opted out of offers.',
    text: 'Happy birthday, {{name}}! Wishing you a year full of smiles. Team {{clinic}}' },
  { key: 'festivals', kind: 'festival', title: 'Festival greetings', icon: <PartyPopper />, promo: true, msgKey: 'festival_message', vars: ['name', 'clinic', 'festival', 'link'],
    when: (c) => { const next = upcoming(c)[0]; return `Patients seen in the last 2 years, on each festival date.${next ? ` Next: ${next.name}, ${fmtDate(next.date, 'd MMM yyyy')}.` : ' Add festival dates.'}` },
    text: 'Happy {{festival}}, {{name}}! Warm wishes to you and your family from {{clinic}}.' },
]
const hourLabel = (h: number) => `${h % 12 || 12}:00 ${h < 12 ? 'AM' : 'PM'}`
const parseFest = (e: string) => ({ date: e.trim().slice(0, 10), name: e.trim().slice(10).trim() })
const upcoming = (c: Cfg) => ((c.festival_list as string[] | undefined) ?? []).map(parseFest).filter((f) => /^\d{4}-\d{2}-\d{2}$/.test(f.date) && f.date >= new Date().toISOString().slice(0, 10)).sort((a, b) => a.date.localeCompare(b.date))

export default function Campaigns() {
  const { org, features, can, has } = useTenant()
  const row = features.campaigns
  const cfg: Cfg = { ...defaultFeatureConfig(featureByKey.campaigns), ...(row?.config ?? {}) }
  const on = !!row?.enabled
  const owner = can('settings.manage')
  const logs = useList('message_logs', { filters: [{ column: 'kind', op: 'in', value: CAMPS.map((c) => c.kind) }], order: [{ column: 'sent_at', ascending: false }], limit: 10 }).rows
  const [edit, setEdit] = useState<Camp | null>(null)
  const [running, setRunning] = useState(false)

  const save = async (patch: Cfg, enabled?: boolean) => {
    const config = { ...cfg, ...patch }
    if (row) await db.table('org_features').update(row.id, { config, ...(enabled != null ? { enabled } : {}) })
    else await db.table('org_features').insert({ org_id: org!.id, feature_key: 'campaigns', enabled: enabled ?? false, config })
  }
  const runNow = async () => {
    setRunning(true)
    try {
      const r = await db.fn.call<{ queued: number }>('run_campaigns_now', { p_org: org!.id })
      toast.success(r?.queued ? `${r.queued} message${r.queued === 1 ? '' : 's'} on the way` : 'Nobody is due right now', { description: 'Campaigns also run on their own every day at the send hour.' })
    } catch (e) { toast.error((e as Error).message) } finally { setRunning(false) }
  }

  return (
    <div>
      <PageHeader title="Recall campaigns" subtitle="Bring patients back: check-ups, unfinished treatment, birthdays and festivals on WhatsApp."
        actions={owner && on && <Button icon={<Send className="size-4" />} loading={running} onClick={() => void runNow()}>Send due messages now</Button>} />

      <Card className="mb-3 flex flex-col gap-3 p-5 sm:flex-row sm:items-center" data-campaigns-master>
        <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
        <span className={`grid size-11 shrink-0 place-items-center rounded-2xl [&>svg]:size-5 ${on ? 'bg-accent text-accent-ink' : 'bg-[rgb(var(--line)/0.08)] text-muted'}`}><Megaphone /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 font-medium">Campaigns are {on ? 'on' : 'off'}{on && <Badge tone="mint" className="!normal-case">Daily at {hourLabel(Number(cfg.send_hour ?? 10))}</Badge>}</div>
          <div className="mt-0.5 text-sm text-muted">{on ? 'Due messages go out once a day at the send hour. Patients who opted out are skipped.' : owner ? 'Only the owner can switch campaigns on. Nothing is sent until you do.' : 'Ask the clinic owner to switch campaigns on.'}</div>
        </div>
        </div>
        <div className="flex items-center gap-3">
          {on && owner && <div className="flex items-center gap-2 text-sm"><span className="whitespace-nowrap text-muted">Send at</span>
            <div className="w-32"><Select aria-label="Send at" value={String(cfg.send_hour ?? 10)} onChange={(e) => void save({ send_hour: Number(e.target.value) })} options={Array.from({ length: 15 }, (_, i) => i + 7).map((h) => ({ value: String(h), label: hourLabel(h) }))} /></div></div>}
          <Toggle label="Campaigns" checked={on} disabled={!owner} onChange={(v) => void save({}, v).then(() => toast.success(v ? 'Campaigns switched on' : 'Campaigns switched off'))} />
        </div>
      </Card>
      {!has('messaging') && <Card className="mb-3 flex flex-wrap items-center gap-3 p-4 text-sm"><Plug className="size-5 text-accent-text" /><span className="flex-1 text-ink-2">Connect your WhatsApp/SMS provider first. Until then messages wait in the log as <b>queued</b>.</span><Link to="/app/settings/messaging"><Button size="sm">Messaging API</Button></Link></Card>}

      <div className={`grid gap-3 lg:grid-cols-2 ${on ? '' : 'opacity-60'}`}>
        {CAMPS.map((c) => {
          const active = on && cfg[c.key] !== false
          return (
            <Card key={c.key} hover className="flex cursor-pointer items-start gap-4 p-5" onClick={() => setEdit(c)} data-campaign={c.key}>
              <span className={`grid size-10 shrink-0 place-items-center rounded-2xl [&>svg]:size-5 ${active ? 'bg-accent text-accent-ink' : 'bg-[rgb(var(--line)/0.08)] text-muted'}`}>{c.icon}</span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 font-medium">{c.title}<Badge tone={c.promo ? 'cream' : 'sky'} className="!normal-case">{c.promo ? 'Greeting' : 'Recall'}</Badge></div>
                <div className="mt-1 text-sm text-muted">{c.when(cfg)}</div>
              </div>
              <div onClick={(e) => e.stopPropagation()}><Toggle label={c.title} checked={cfg[c.key] !== false && !!cfg[c.key]} disabled={!owner} onChange={(v) => void save({ [c.key]: v })} /></div>
            </Card>
          )
        })}
      </div>

      <Card className="mt-3 pb-3">
        <div className="flex items-center gap-2 px-5 pt-4 text-[15px] font-medium"><Send className="size-4 text-accent-text" />Recent campaign messages</div>
        <div className="mt-2 divide-y divide-[rgb(var(--line)/0.08)] px-5">
          {logs.length === 0 && <div className="py-4 text-sm text-muted">Nothing sent yet.</div>}
          {logs.map((l) => (
            <div key={l.id} className="flex items-start gap-3 py-2.5 text-sm">
              <Badge tone={l.status === 'failed' ? 'rose' : l.status === 'opted_out' ? 'cream' : l.status === 'queued' ? 'neutral' : 'mint'}>{l.status === 'opted_out' ? 'opted out' : l.status}</Badge>
              <span className="min-w-0 flex-1 text-ink-2"><span className="line-clamp-2 sm:line-clamp-1">{l.body}</span></span>
              <span className="shrink-0 text-xs text-muted">{new Date(l.sent_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>
            </div>
          ))}
        </div>
      </Card>
      {edit && <CampaignDrawer camp={edit} cfg={cfg} readOnly={!owner} onClose={() => setEdit(null)} onSave={save} />}
    </div>
  )
}

function CampaignDrawer({ camp, cfg, readOnly, onClose, onSave }: { camp: Camp; cfg: Cfg; readOnly: boolean; onClose: () => void; onSave: (p: Cfg) => Promise<void> }) {
  const { org } = useTenant()
  const [text, setText] = useState(String(cfg[camp.msgKey] || camp.text))
  const [vals, setVals] = useState<Cfg>(Object.fromEntries((camp.fields ?? []).map((f) => [f.key, cfg[f.key] ?? ''])))
  const [fests, setFests] = useState(((cfg.festival_list as string[] | undefined) ?? []).map(parseFest))
  const sample: Record<string, string> = { name: 'Rekha', clinic: org?.name ?? 'Clinic', months: String(vals.checkup_months ?? 6), plan: 'Root canal and crown', festival: upcoming(cfg)[0]?.name ?? 'Diwali', link: `${location.origin}/book/${org?.slug ?? ''}` }
  const preview = text.replace(/\{\{(\w+)\}\}/g, (_, k) => sample[k] ?? `{{${k}}}`)
  const submit = async () => {
    const patch: Cfg = { [camp.msgKey]: text.trim() === camp.text ? '' : text.trim() }
    for (const f of camp.fields ?? []) patch[f.key] = Math.max(f.min ?? 0, Number(vals[f.key]) || 0)
    if (camp.key === 'festivals') {
      const bad = fests.find((f) => f.name && !/^\d{4}-\d{2}-\d{2}$/.test(f.date)); if (bad) return toast.error(`Pick a date for ${bad.name}`)
      patch.festival_list = fests.filter((f) => f.date && f.name.trim()).sort((a, b) => a.date.localeCompare(b.date)).map((f) => `${f.date} ${f.name.trim()}`)
    }
    await onSave(patch); toast.success('Saved'); onClose()
  }
  return (
    <Drawer open onClose={onClose} title={camp.title} subtitle={camp.promo ? 'Greeting: not sent to patients who opted out of offers' : 'Recall: a care reminder for the patient'} width={560}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button>{!readOnly && <Button variant="primary" onClick={() => void submit()}>Save</Button>}</>}>
      <div className="space-y-4" data-campaign-drawer>
        {(camp.fields ?? []).map((f) => <div key={f.key}><Label>{f.label}</Label><Input type="number" min={f.min} value={String(vals[f.key] ?? '')} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} /></div>)}
        {camp.key === 'festivals' && (
          <div>
            <Label help="Dates move every year. Check them before the year starts.">Festival dates</Label>
            <div className="space-y-2">
              {fests.map((f, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Input type="date" className="!w-[150px] shrink-0" value={f.date} onChange={(e) => setFests(fests.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)))} />
                  <Input value={f.name} placeholder="Festival" onChange={(e) => setFests(fests.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                  <button type="button" aria-label={`Remove ${f.name || 'festival'}`} className="grid size-9 shrink-0 place-items-center rounded-xl text-muted hover:text-rose-400" onClick={() => setFests(fests.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
                </div>
              ))}
              <Button size="sm" variant="ghost" onClick={() => setFests([...fests, { date: '', name: '' }])}>Add festival</Button>
            </div>
          </div>
        )}
        <div>
          <Label>Message</Label>
          <Textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="mt-1.5 flex flex-wrap gap-1">{camp.vars.map((v) => <button key={v} type="button" onClick={() => setText((t) => `${t}{{${v}}}`)} className="rounded-full border hairline px-2 py-0.5 font-mono text-[11px] text-muted hover:text-ink">{`{{${v}}}`}</button>)}
            <button type="button" onClick={() => setText(camp.text)} className="ml-auto text-[11px] text-muted hover:text-ink">Reset to default</button></div>
        </div>
        <div><Label>Preview</Label><div className="rounded-2xl rounded-tl-sm bg-[#dcf8c6] px-3.5 py-2.5 text-sm whitespace-pre-wrap text-[#111]">{preview}</div></div>
        <p className="text-xs text-muted">Every message ends with the clinic's no-reply notice. Each patient gets a campaign message once: a check-up recall once per visit, a plan nudge once a month, a greeting once per occasion.</p>
      </div>
    </Drawer>
  )
}
