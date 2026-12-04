/* Settings → Privacy (DPDP Act 2023): patient requests (access, correct, erase, withdraw, grievance) with a 30-day clock,
   the data-breach log with the response steps, and the notice and grievance contact. Tables and functions: migration 0029. */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { differenceInCalendarDays, differenceInHours, addHours, format, parseISO } from 'date-fns'
import { AlertTriangle, Download, ExternalLink, FileWarning, Plus, ShieldCheck, Trash2, UserPen } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import type { DataRequest, Patient, PrivacyIncident, TableName } from '@/data/types'
import { useTenant } from '@/app/tenant'
import { useList } from '@/lib/hooks'
import { cn, fmtDate, fmtDateTime, fullName, isoDate } from '@/lib/utils'
import { defaultFeatureConfig, featureByKey } from '@/config/features'
import { Badge, Button, Card, EmptyState, PageHeader, type BadgeTone } from '@/components/ui/core'
import { Drawer, Tabs, useConfirm } from '@/components/ui/overlay'
import { FieldGrid, Input, Label, Select, Textarea } from '@/components/ui/form'
import { PatientPicker } from '@/components/PatientPicker'
import { PrivacyNoticeBody } from '@/components/PrivacyNotice'

const KIND: Record<DataRequest['kind'], { label: string; tone: BadgeTone }> = {
  access: { label: 'Copy of data', tone: 'sky' }, correct: { label: 'Correction', tone: 'violet' }, erase: { label: 'Erase', tone: 'rose' },
  withdraw: { label: 'Withdraw consent', tone: 'cream' }, grievance: { label: 'Complaint', tone: 'clay' },
}
const RSTATUS: Record<DataRequest['status'], { label: string; tone: BadgeTone }> = { open: { label: 'Open', tone: 'cream' }, in_progress: { label: 'In progress', tone: 'sky' }, done: { label: 'Done', tone: 'mint' }, rejected: { label: 'Declined', tone: 'neutral' } }
const STEPS = [
  { key: 'contain', label: 'Contain it', body: 'Stop the leak: change passwords, sign out lost devices, remove shared links.' },
  { key: 'assess', label: 'Find out what was affected', body: 'Which patients, which data (contact, medical, bills), and how it happened.' },
  { key: 'board', label: 'Tell the Data Protection Board', body: 'Short intimation without delay, full report within 72 hours.' },
  { key: 'patients', label: 'Tell the affected patients', body: 'What happened, what it means for them, what you are doing and whom to contact.' },
  { key: 'fix', label: 'Fix the cause', body: 'Close the gap so it does not happen again.' },
  { key: 'review', label: 'Write down what you learned', body: 'Keep this record for the Board and for your team.' },
]
const PATIENT_TABLES: TableName[] = ['appointments', 'invoices', 'payments', 'prescriptions', 'clinical_notes', 'treatment_plans', 'chart_entries', 'patient_documents', 'signed_consents', 'lab_orders', 'perio_charts', 'ortho_cases', 'ortho_visits', 'follow_ups', 'message_logs', 'privacy_consents']
// internal business data, not the patient's personal data
const STRIP = ['cost', 'bill_no', 'bill_amount', 'bill_on', 'share_token', 'pay_link', 'org_id']

export default function PrivacySettings() {
  const { can } = useTenant()
  const owner = can('settings.manage')
  const [tab, setTab] = useState<'requests' | 'breaches' | 'notice'>('requests')
  const requests = useList('data_requests', { order: [{ column: 'created_at', ascending: false }] }).rows
  const open = requests.filter((r) => r.status === 'open' || r.status === 'in_progress')
  return (
    <div>
      <PageHeader title="Privacy (DPDP)" subtitle="Patient data requests, breach log, notice and grievance contact under the DPDP Act, 2023." />
      <Tabs id="privacy-tab" size="sm" className="mb-3" value={tab} onChange={setTab} items={[
        { value: 'requests', label: 'Requests', count: open.length || undefined },
        ...(owner ? [{ value: 'breaches' as const, label: 'Breach log' }, { value: 'notice' as const, label: 'Notice & contact' }] : []),
      ]} />
      {tab === 'requests' && <Requests requests={requests} />}
      {tab === 'breaches' && owner && <Breaches />}
      {tab === 'notice' && owner && <NoticeSettings />}
    </div>
  )
}

function Requests({ requests }: { requests: DataRequest[] }) {
  const { org, can } = useTenant()
  const confirm = useConfirm()
  const [edit, setEdit] = useState<DataRequest | null>(null)
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const exportData = async (r: DataRequest) => {
    if (!r.patient_id) return toast.error('This request is not linked to a patient')
    setBusy(r.id)
    try {
      const patient = await db.table('patients').get(r.patient_id)
      const out: Record<string, unknown> = { clinic: org?.name, exported_on: new Date().toISOString(), patient }
      for (const t of PATIENT_TABLES) {
        try { out[t] = (await db.table(t).list({ filters: [{ column: 'patient_id', op: 'eq', value: r.patient_id }], limit: 2000 })).rows.map((x) => Object.fromEntries(Object.entries(x).filter(([k]) => !STRIP.includes(k)))) } catch { /* table hidden for this role */ }
      }
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }))
      a.download = `data-${patient?.code ?? r.patient_id}.json`; a.click(); URL.revokeObjectURL(a.href)
      toast.success('Data file downloaded', { description: 'Send it to the patient, then mark the request done.' })
    } finally { setBusy(null) }
  }
  const erase = async (r: DataRequest) => {
    if (!r.patient_id) return
    if (!(await confirm({ title: `Erase ${r.patient_name ?? 'this patient'}'s personal details?`, body: 'Name, mobile, email, address, date of birth and notes are removed and messages are blanked. Treatment and bill records stay without the name, as the law requires. This cannot be undone.', confirm: 'Erase', danger: true }))) return
    try { await db.fn.call('privacy_erase_patient', { p_patient: r.patient_id, p_request: r.id }); toast.success('Personal details erased') } catch (e) { toast.error((e as Error).message) }
  }
  if (!requests.length) return <><div className="mb-3 flex justify-end"><Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>Record a request</Button></div>
    <Card><EmptyState icon={<ShieldCheck />} title="No privacy requests" body="Requests from the patient portal appear here. Record requests made by phone, email or at the desk too." /></Card>
    {creating && <NewRequest onClose={() => setCreating(false)} />}</>
  return (
    <>
      <div className="mb-3 flex justify-end"><Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>Record a request</Button></div>
      <Card className="divide-y divide-[rgb(var(--line)/0.07)] p-0" data-privacy-requests>
        {requests.map((r) => {
          const left = differenceInCalendarDays(parseISO(r.due_on), new Date()); const live = r.status === 'open' || r.status === 'in_progress'
          return (
            <div key={r.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-medium">{r.patient_name ?? 'Patient'}</span><Badge tone={KIND[r.kind].tone} className="!normal-case">{KIND[r.kind].label}</Badge><Badge tone={RSTATUS[r.status].tone} className="!normal-case">{RSTATUS[r.status].label}</Badge></div>
                <div className="mt-0.5 text-xs text-muted">{fmtDate(r.created_at!)} · via {r.source}{live && <span className={cn('ml-1', left < 0 ? 'text-rose' : left <= 7 ? 'text-clay' : '')}> · {left < 0 ? `${-left} days overdue` : `reply within ${left} days`}</span>}</div>
                {r.details && <div className="mt-1 line-clamp-2 text-sm text-ink-2">{r.details}</div>}
                {r.response && <div className="mt-1 text-xs text-muted">Reply: {r.response}</div>}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {r.kind === 'access' && live && <Button size="sm" icon={<Download className="size-4" />} loading={busy === r.id} onClick={() => void exportData(r)}>Download data</Button>}
                {r.kind === 'correct' && live && r.patient_id && <Link to={`/app/patients/${r.patient_id}`}><Button size="sm" icon={<UserPen className="size-4" />}>Open patient</Button></Link>}
                {r.kind === 'erase' && live && can('patients.delete') && <Button size="sm" variant="danger" icon={<Trash2 className="size-4" />} onClick={() => void erase(r)}>Erase</Button>}
                {live && <Button size="sm" variant="ghost" onClick={() => setEdit(r)}>Reply</Button>}
              </div>
            </div>
          )
        })}
      </Card>
      {edit && <ReplyDrawer r={edit} onClose={() => setEdit(null)} />}
      {creating && <NewRequest onClose={() => setCreating(false)} />}
    </>
  )
}

function ReplyDrawer({ r, onClose }: { r: DataRequest; onClose: () => void }) {
  const [status, setStatus] = useState<DataRequest['status']>(r.status === 'open' ? 'done' : r.status)
  const [response, setResponse] = useState(r.response ?? '')
  const save = async () => {
    if ((status === 'done' || status === 'rejected') && !response.trim()) return toast.error('Write the reply you gave the patient')
    await db.table('data_requests').update(r.id, { status, response: response.trim() || null, resolved_at: status === 'done' || status === 'rejected' ? new Date().toISOString() : null })
    toast.success('Request updated'); onClose()
  }
  return (
    <Drawer open onClose={onClose} title={`${KIND[r.kind].label} · ${r.patient_name ?? ''}`} subtitle={`Due ${fmtDate(r.due_on)}`} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={() => void save()}>Save</Button></>}>
      <div className="space-y-4">
        {r.details && <div className="rounded-xl bg-[rgb(var(--line)/0.05)] p-3 text-sm text-ink-2">{r.details}</div>}
        <div><Label>Status</Label><Select value={status} onChange={(e) => setStatus(e.target.value as DataRequest['status'])} options={(['in_progress', 'done', 'rejected'] as const).map((k) => ({ value: k, label: RSTATUS[k].label }))} /></div>
        <div><Label>Reply to the patient</Label><Textarea rows={4} value={response} onChange={(e) => setResponse(e.target.value)} placeholder="e.g. Corrected your date of birth and address on 3 Dec." /></div>
        {status === 'rejected' && <p className="text-xs text-muted">Say why, for example the records must be kept by law, and tell the patient they can complain to the Data Protection Board.</p>}
      </div>
    </Drawer>
  )
}

function NewRequest({ onClose }: { onClose: () => void }) {
  const { org } = useTenant()
  const [patient, setPatient] = useState<Patient | null>(null)
  const [f, setF] = useState({ kind: 'access' as DataRequest['kind'], source: 'phone' as DataRequest['source'], details: '' })
  const save = async () => {
    if (!patient && f.kind !== 'grievance') return toast.error('Choose the patient')
    await db.table('data_requests').insert({ org_id: org!.id, patient_id: patient?.id ?? null, patient_name: patient ? fullName(patient) : 'Not a patient', kind: f.kind, source: f.source, details: f.details || null, status: 'open', due_on: isoDate(addHours(new Date(), 24 * 30)) })
    toast.success('Request recorded'); onClose()
  }
  return (
    <Drawer open onClose={onClose} title="Record a privacy request" subtitle="Reply within 30 days" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={() => void save()}>Save</Button></>}>
      <div className="space-y-4">
        <div><Label required>Patient</Label><PatientPicker value={patient} onChange={setPatient} /></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><Label>Request</Label><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as DataRequest['kind'] })} options={Object.entries(KIND).map(([value, k]) => ({ value, label: k.label }))} /></div>
          <div><Label>Received by</Label><Select value={f.source} onChange={(e) => setF({ ...f, source: e.target.value as DataRequest['source'] })} options={[{ value: 'phone', label: 'Phone' }, { value: 'email', label: 'Email' }, { value: 'clinic', label: 'At the clinic' }]} /></div>
        </div>
        <div><Label>Details</Label><Textarea rows={3} value={f.details} onChange={(e) => setF({ ...f, details: e.target.value })} /></div>
      </div>
    </Drawer>
  )
}

function Breaches() {
  const { org } = useTenant()
  const rows = useList('privacy_incidents', { order: [{ column: 'detected_at', ascending: false }] }).rows
  const [edit, setEdit] = useState<PrivacyIncident | 'new' | null>(null)
  return (
    <>
      <Card className="mb-3 flex items-start gap-3 p-4 text-sm"><AlertTriangle className="mt-0.5 size-5 shrink-0 text-clay" /><div className="text-ink-2">A breach is any loss or leak of patient data: a lost phone or laptop, a WhatsApp sent to the wrong number, a shared password, a hacked account. Log it here as soon as you know. The Data Protection Board must hear about it without delay, with a full report within <b>72 hours</b>, and affected patients must be told.</div></Card>
      <div className="mb-3 flex justify-end"><Button variant="primary" icon={<FileWarning className="size-4" />} onClick={() => setEdit('new')}>Log a breach</Button></div>
      {rows.length === 0 ? <Card><EmptyState icon={<ShieldCheck />} title="No breaches logged" body="Good. Keep it that way: strong passwords, staff who leave are removed from Team, and no patient files on personal phones." /></Card> : (
        <Card className="divide-y divide-[rgb(var(--line)/0.07)] p-0" data-privacy-breaches>
          {rows.map((i) => {
            const done = STEPS.filter((s) => i.steps?.[s.key]).length
            const hrs = 72 - differenceInHours(new Date(), parseISO(i.detected_at))
            return (
              <button key={i.id} className="flex w-full flex-col gap-1 px-4 py-3 text-left hover:bg-[rgb(var(--line)/0.03)] sm:flex-row sm:items-center sm:gap-4" onClick={() => setEdit(i)}>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{i.title}</span><Badge tone={i.severity === 'high' ? 'rose' : i.severity === 'medium' ? 'clay' : 'neutral'} className="!normal-case">{i.severity}</Badge><Badge tone={i.status === 'closed' ? 'mint' : 'cream'} className="!normal-case">{i.status}</Badge></div>
                  <div className="mt-0.5 text-xs text-muted">Found {fmtDateTime(i.detected_at)}{i.people_affected ? ` · ${i.people_affected} patients` : ''}{!i.board_notified_at && i.status !== 'closed' && <span className={cn('ml-1', hrs < 24 ? 'text-rose' : 'text-clay')}> · {hrs > 0 ? `Board report due in ${hrs} h` : `Board report ${-hrs} h late`}</span>}</div>
                </div>
                <div className="text-xs text-muted">{done}/{STEPS.length} steps</div>
              </button>
            )
          })}
        </Card>
      )}
      {edit && <BreachDrawer incident={edit === 'new' ? null : edit} orgId={org!.id} onClose={() => setEdit(null)} />}
    </>
  )
}

function BreachDrawer({ incident, orgId, onClose }: { incident: PrivacyIncident | null; orgId: string; onClose: () => void }) {
  const [f, setF] = useState({ title: incident?.title ?? '', detected_at: format(incident?.detected_at ? parseISO(incident.detected_at) : new Date(), "yyyy-MM-dd'T'HH:mm"), description: incident?.description ?? '', data_affected: incident?.data_affected ?? '',
    people_affected: incident?.people_affected != null ? String(incident.people_affected) : '', severity: incident?.severity ?? 'medium', status: incident?.status ?? 'open', steps: incident?.steps ?? {} as Record<string, boolean> })
  const due = addHours(new Date(f.detected_at), 72)
  const save = async () => {
    if (!f.title.trim()) return toast.error('Give the breach a short title')
    const now = new Date().toISOString()
    const row = { title: f.title.trim(), detected_at: new Date(f.detected_at).toISOString(), description: f.description || null, data_affected: f.data_affected || null, people_affected: f.people_affected === '' ? null : Number(f.people_affected),
      severity: f.severity, status: f.status, steps: f.steps,
      board_notified_at: f.steps.board ? incident?.board_notified_at ?? now : null, patients_notified_at: f.steps.patients ? incident?.patients_notified_at ?? now : null,
      closed_at: f.status === 'closed' ? incident?.closed_at ?? now : null }
    if (incident) await db.table('privacy_incidents').update(incident.id, row)
    else await db.table('privacy_incidents').insert({ ...row, org_id: orgId })
    toast.success('Breach log saved'); onClose()
  }
  return (
    <Drawer open onClose={onClose} title={incident ? incident.title : 'Log a data breach'} subtitle={`Board report due by ${fmtDateTime(due.toISOString())}`} width={600}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={() => void save()}>Save</Button></>}>
      <div className="space-y-4" data-breach-form>
        <div><Label required>What happened</Label><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Front desk phone lost with WhatsApp chats" /></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><Label>Found on</Label><Input type="datetime-local" value={f.detected_at} onChange={(e) => setF({ ...f, detected_at: e.target.value })} /></div>
          <div><Label>Patients affected (about)</Label><Input type="number" min={0} value={f.people_affected} onChange={(e) => setF({ ...f, people_affected: e.target.value })} /></div>
          <div><Label>Severity</Label><Select value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value as PrivacyIncident['severity'] })} options={[{ value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High (medical data or many patients)' }]} /></div>
          <div><Label>Status</Label><Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as PrivacyIncident['status'] })} options={[{ value: 'open', label: 'Open' }, { value: 'contained', label: 'Contained' }, { value: 'reported', label: 'Reported to the Board' }, { value: 'closed', label: 'Closed' }]} /></div>
        </div>
        <div><Label>Data affected</Label><Input value={f.data_affected} onChange={(e) => setF({ ...f, data_affected: e.target.value })} placeholder="e.g. names, mobiles, appointment times" /></div>
        <div><Label>Details</Label><Textarea rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
        <div>
          <Label>Response steps</Label>
          <div className="space-y-2">
            {STEPS.map((s) => (
              <label key={s.key} className={cn('flex cursor-pointer items-start gap-3 rounded-xl border hairline px-3 py-2.5', f.steps[s.key] && 'bg-mint/5')}>
                <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[rgb(var(--accent))]" checked={!!f.steps[s.key]} onChange={(e) => setF({ ...f, steps: { ...f.steps, [s.key]: e.target.checked } })} />
                <span className="min-w-0"><span className="block text-sm font-medium">{s.label}</span><span className="block text-xs text-muted">{s.body}</span></span>
              </label>
            ))}
          </div>
        </div>
      </div>
    </Drawer>
  )
}

function NoticeSettings() {
  const { org, features, clinics } = useTenant()
  const row = features.privacy
  const cfg = { ...defaultFeatureConfig(featureByKey.privacy), ...(row?.config ?? {}) } as Record<string, unknown>
  const [v, setV] = useState<Record<string, unknown> | null>(null)
  const vals = v ?? cfg
  const save = async () => {
    const config = { ...cfg, ...v }
    if (row) await db.table('org_features').update(row.id, { config })
    else await db.table('org_features').insert({ org_id: org!.id, feature_key: 'privacy', enabled: true, config })
    setV(null); toast.success('Privacy notice saved')
  }
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Card className="p-5">
        <div className="mb-3 flex items-center justify-between gap-2"><div className="font-medium">Grievance contact and notice</div><Button size="sm" variant="primary" disabled={!v} onClick={() => void save()}>Save</Button></div>
        <FieldGrid fields={featureByKey.privacy.config!} values={vals} onChange={(k, val) => setV({ ...vals, [k]: val })} />
        <a href={`/privacy/${org?.slug}`} target="_blank" rel="noopener" className="mt-4 inline-flex items-center gap-1.5 text-sm text-accent-text hover:underline"><ExternalLink className="size-4" />Public notice: {location.host}/privacy/{org?.slug}</a>
        <p className="mt-2 text-xs text-muted">The booking page links to this notice. New patients agree to it at registration, and patients can read it and withdraw consent in the portal.</p>
      </Card>
      <Card className="p-5"><div className="label mb-2">Preview</div><PrivacyNoticeBody compact clinic={org?.name ?? 'Clinic'} phone={clinics[0]?.phone} cfg={vals} /></Card>
    </div>
  )
}
