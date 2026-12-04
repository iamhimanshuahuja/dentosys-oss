import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { AlertTriangle, BookmarkPlus, Copy, MessageCircle, Pill, Plus, Printer, Send, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import type { Medicine, Patient, Prescription, RxItem, RxTemplate } from '@/data/types'
import { useTenant } from '@/app/tenant'
import { useIndex, useList } from '@/lib/hooks'
import { cn, fmtDate, fullName } from '@/lib/utils'
import { DEFAULT_DIAGNOSES, PRESET_RX_ADVICE } from '@/config/dental'
import { Badge, Button, Card, EmptyState } from '@/components/ui/core'
import { Drawer, Menu } from '@/components/ui/overlay'
import { Input, Label, Textarea, TeethPicker } from '@/components/ui/form'
import { TIMINGS } from '@/modules/print/rxText'
import { docUrl, openWhatsApp, sendViaProvider } from '@/modules/print/share'
import { rxCaption, sendRxPdf } from '@/modules/print/sendPdf'
import { drugAlertWarnings, medicalAlerts } from '@/lib/medicalAlerts'
import { MedicalAlertBanner } from '@/components/MedicalAlerts'
import { DRUG, INDIAN_DRUGS, RX_TEMPLATES, drugToItem } from '@/config/drugs'
import { addDays, format } from 'date-fns'

/** Match medicine contraindication keywords against patient allergies & conditions. */
export function rxAlerts(patient: Patient, meds: (Medicine | undefined)[]) {
  const hay = [...(patient.allergies ?? []), ...(patient.medical_conditions ?? [])].map((s) => s.toLowerCase())
  const out: string[] = []
  for (const m of meds) {
    if (!m) continue
    for (const k of m.contraindications ?? []) {
      const kk = k.toLowerCase()
      const hit = hay.find((h) => h.includes(kk) || kk.includes(h.replace(/s$/, '')) || (kk === 'nsaid' && /nsaid|aspirin|ibuprofen/.test(h)) || (kk === 'penicillin' && /penicillin|amoxi/.test(h)))
      if (hit) out.push(`${m.name}: patient has “${hit}”`)
    }
  }
  return [...new Set(out)]
}

export function Prescriptions({ patient }: { patient: Patient }) {
  const { org, membership, members, can, cfg, clinicId } = useTenant()
  const nav = useNavigate()
  const { rows } = useList('prescriptions', { filters: [{ column: 'patient_id', op: 'eq', value: patient.id }], order: [{ column: 'created_at', ascending: false }] })
  const meds = useList('medicines', { filters: [{ column: 'is_active', op: 'eq', value: true }], order: [{ column: 'is_favourite', ascending: false }, { column: 'name' }] }).rows
  const MED = useIndex(meds)
  const M = useIndex(members)
  const [open, setOpen] = useState(false)
  const blank = { complaints: '', dx: [] as string[], items: [] as RxItem[], advice: '', follow_up_on: '', teeth: [] as number[] }
  const [rx, setRx] = useState(blank)
  const [q, setQ] = useState('')
  const [dxText, setDxText] = useState('')
  const [params, setParams] = useSearchParams()
  const clinicTpls = useList('rx_templates', { filters: [{ column: 'is_active', op: 'eq', value: true }], order: [{ column: 'name' }] }).rows
  const [tplName, setTplName] = useState('')
  const [usedTpl, setUsedTpl] = useState('')
  type AnyTpl = { key: string; name: string; diagnosis?: string | null; items: RxItem[]; advice?: string | null; follow_up_days?: number | null; own?: RxTemplate }
  const templates: AnyTpl[] = useMemo(() => [
    ...RX_TEMPLATES.map((t) => ({ key: t.key, name: t.name, diagnosis: t.diagnosis, advice: t.advice, follow_up_days: t.follow_up_days, items: t.drugs.map((n) => drugToItem(DRUG[n], meds)) })),
    ...clinicTpls.map((t) => ({ key: t.id, name: t.name, diagnosis: t.diagnosis, advice: t.advice, follow_up_days: t.follow_up_days, items: t.items, own: t })),
  ], [clinicTpls, meds])
  const applyTpl = (t: AnyTpl) => {
    setUsedTpl(t.key)
    setRx((r) => ({ ...r, dx: t.diagnosis ? [...new Set([...r.dx, t.diagnosis])] : r.dx, items: t.items.map((i) => ({ ...i })), advice: t.advice ?? r.advice,
      follow_up_on: t.follow_up_days ? format(addDays(new Date(), t.follow_up_days), 'yyyy-MM-dd') : r.follow_up_on }))
  }
  useEffect(() => {   // opened from a procedure note: ?tab=rx&tpl=post_rct
    const k = params.get('tpl'); if (!k || !can('rx.write')) return
    const t = templates.find((x) => x.key === k); if (!t) return
    setRx(blank); setOpen(true); applyTpl(t)
    const next = new URLSearchParams(params); next.delete('tpl'); setParams(next, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, templates.length])
  const saveTpl = async () => {
    const name = tplName.trim(); if (!name) return toast.error('Give the template a name')
    if (!rx.items.length) return toast.error('Add medicines first')
    const days = rx.follow_up_on ? Math.max(0, Math.round((new Date(rx.follow_up_on).getTime() - Date.now()) / 86400000) + 1) : null
    await db.table('rx_templates').insert({ org_id: org!.id, name, diagnosis: rx.dx.join('; ') || null, items: rx.items, advice: rx.advice || null, follow_up_days: days, is_active: true })
    toast.success(`Saved template “${name}”`); setTplName('')
  }
  const dxOptions = cfg<string[] | undefined>('prescriptions', 'diagnoses') ?? DEFAULT_DIAGNOSES
  const sameDx = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
  const addDx = (v: string) => {
    const t = v.trim()
    if (t) setRx((r) => (r.dx.some((x) => sameDx(x, t)) ? r : { ...r, dx: [...r.dx, t] }))
    setDxText('')
  }
  const setDxAt = (i: number, v: string) => setRx((r) => ({ ...r, dx: r.dx.map((x, j) => (j === i ? v : x)) }))
  const removeDx = (i: number) => setRx((r) => ({ ...r, dx: r.dx.filter((_, j) => j !== i) }))
  const alerts = useMemo(() => cfg('prescriptions', 'allergy_alerts') !== false
    ? [...rxAlerts(patient, rx.items.map((i) => MED[i.medicine_id ?? ''])), ...drugAlertWarnings(medicalAlerts(patient), rx.items.map((i) => [i.name, i.composition].filter(Boolean).join(' ')))]
    : [], [rx.items, MED, patient, cfg])

  const addMed = (m: Medicine) => { setRx((r) => ({ ...r, items: [...r.items, { medicine_id: m.id, name: `${m.name}${m.strength && !m.name.includes(m.strength.replace(/\D+$/, '').trim()) ? ' ' + m.strength : ''}`, composition: m.generic && m.generic !== m.name ? m.generic : undefined, dose: m.default_dose, frequency: m.default_frequency, duration: m.default_duration, timing: ['gel', 'ointment'].includes(m.form) ? 'Apply locally' : m.form === 'mouthwash' ? 'Rinse & spit' : 'After food', instructions: m.instructions }] })); setQ('') }
  const setItem = (i: number, patch: Partial<RxItem>) => setRx((r) => ({ ...r, items: r.items.map((x, j) => (j === i ? { ...x, ...patch } : x)) }))
  const save = async (andPrint: boolean) => {
    if (!rx.items.length) return toast.error('Add at least one medicine')
    // Diagnoses are tags in the form; the saved column stays one text line ("A; B") for prints and history.
    const diagnosis = [...new Set([...rx.dx, dxText].map((d) => d.trim()).filter(Boolean))].join('; ')
    const saved = await db.table('prescriptions').insert({ org_id: org!.id, clinic_id: clinicId !== 'all' ? clinicId : patient.clinic_id, patient_id: patient.id, doctor_id: membership?.is_clinician ? membership.id : (members.find((m) => m.is_clinician)?.id ?? membership?.id), complaints: rx.complaints || undefined, diagnosis, items: rx.items, advice: rx.advice, follow_up_on: rx.follow_up_on || null, teeth: rx.teeth, status: 'active' })
    toast.success('Prescription saved'); setOpen(false); setRx(blank); setDxText('')
    if (andPrint) nav(`/app/print/rx/${saved.id}?print=1`)
  }
  const link = (p: Prescription) => docUrl(org, 'rx', p.share_token ?? p.id)
  const msg = (p: Prescription) => `Hi ${patient.first_name}, here is your prescription from ${M[p.doctor_id ?? '']?.full_name ?? org?.name}:\n${link(p)}${p.follow_up_on ? `\nNext visit: ${fmtDate(p.follow_up_on)}` : ''}\n\nGet well soon 🙏 — ${org?.name}`
  const caption = (p: Prescription) => rxCaption({ patient: patient.first_name, from: M[p.doctor_id ?? '']?.full_name, clinic: org?.name, followUp: p.follow_up_on ? fmtDate(p.follow_up_on) : null })
  const filtered = meds.filter((m) => !q || `${m.name} ${m.generic}`.toLowerCase().includes(q.toLowerCase())).slice(0, q ? 8 : 6)
  // the preloaded Indian list is searchable even before the clinic imports it into its master
  const listHits = q.trim().length >= 2 ? INDIAN_DRUGS.filter((x) => !meds.some((m) => m.name.toLowerCase() === x.name.toLowerCase()) && `${x.name} ${x.generic}`.toLowerCase().includes(q.toLowerCase())).slice(0, 6) : []

  return (
    <div className="space-y-3">
      {can('rx.write') && <div className="flex justify-end"><Button size="sm" variant="primary" icon={<Plus className="size-4" />} onClick={() => { setRx(blank); setUsedTpl(''); setOpen(true) }}>Write prescription</Button></div>}
      {rows.length === 0 && <Card><EmptyState icon={<Pill />} title="No prescriptions yet" /></Card>}
      {rows.map((p, i) => (
        <motion.div key={p.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.03 }}>
          <Card className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div><div className="font-medium">{p.diagnosis || 'Prescription'}</div><div className="text-xs text-muted">{fmtDate(p.created_at)} · {M[p.doctor_id ?? '']?.full_name}{p.follow_up_on && ` · follow-up ${fmtDate(p.follow_up_on)}`}</div></div>
              <div className="flex gap-1.5"><Badge tone={p.status === 'active' ? 'accent' : 'neutral'}>{p.status}</Badge>{can('comms.send') && <Menu trigger={<Button size="sm" variant="ghost" icon={<MessageCircle className="size-3.5" />}>WhatsApp</Button>} items={[
                { label: 'Open WhatsApp with Rx link', icon: <MessageCircle />, onClick: () => openWhatsApp(patient.phone, msg(p)) },
                { label: 'Send PDF on WhatsApp (API)', icon: <Send />, onClick: () => void sendRxPdf({ rxId: p.id, patient, caption: caption(p) }) },
                { label: 'Send link instead (API)', icon: <Send />, onClick: () => void sendViaProvider({ patient_id: patient.id, to: patient.phone, body: msg(p), kind: 'prescription', link: link(p) }) },
                'divider',
                { label: 'Copy patient link', icon: <Copy />, onClick: () => void navigator.clipboard.writeText(link(p)).then(() => toast.success('Link copied')) },
              ]} />}<Button size="sm" variant="ghost" icon={<Printer className="size-3.5" />} onClick={() => nav(`/app/print/rx/${p.id}`)}>Print A4</Button></div>
            </div>
            <ol className="mt-3 space-y-1.5 text-sm">{p.items.map((it, k) => <li key={k} className="flex gap-3"><span className="text-muted num">{k + 1}.</span><span className="flex-1"><span className="font-medium">{it.name}</span> <span className="text-ink-2">— {[it.dose, it.frequency, it.timing, it.duration && `× ${it.duration}`].filter(Boolean).join(' · ')}</span>{it.instructions && <span className="text-muted"> ({it.instructions})</span>}</span></li>)}</ol>
            {p.complaints && <p className="mt-2 text-xs text-muted">Complaints: {p.complaints}</p>}
            {p.advice && <p className="mt-3 rounded-xl bg-[rgb(var(--line)/0.04)] px-3 py-2 text-sm text-ink-2">{p.advice}</p>}
          </Card>
        </motion.div>
      ))}

      <Drawer open={open} onClose={() => setOpen(false)} title="New prescription" subtitle={`${fullName(patient)} · ${patient.code}`} width={680}
        footer={<><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={() => void save(false)}>Save</Button><Button variant="primary" icon={<Printer className="size-4" />} onClick={() => void save(true)}>Save & print</Button></>}>
        <div className="space-y-4">
          <MedicalAlertBanner patient={patient} />
          <div data-rx-templates>
            <Label help="Fills the medicines, advice and follow-up. Change anything before saving.">Start from a template</Label>
            <div className="flex flex-wrap gap-1.5">
              {templates.map((t) => (
                <span key={t.key} className={cn('inline-flex items-center rounded-full border text-xs transition', usedTpl === t.key ? 'border-transparent bg-accent text-accent-ink' : 'hairline hover:border-accent')}>
                  <button type="button" onClick={() => applyTpl(t)} className="py-1 pl-2.5 pr-2.5">{t.name}</button>
                  {t.own && can('rx.write') && <button type="button" aria-label={`Remove template ${t.name}`} onClick={() => void db.table('rx_templates').update(t.own!.id, { is_active: false }).then(() => toast.success('Template removed'))} className="-ml-1 pr-2 opacity-60 hover:opacity-100"><X className="size-3" /></button>}
                </span>
              ))}
            </div>
          </div>
          {patient.medical_conditions?.length > 0 && <div className="rounded-xl bg-[rgb(var(--line)/0.04)] px-3 py-2 text-xs text-ink-2">Conditions: <b>{patient.medical_conditions.join(', ')}</b>{patient.medications ? <> · On: <b>{patient.medications}</b></> : null}</div>}
          <div><Label>Complaints / history</Label><Textarea rows={2} value={rx.complaints} onChange={(e) => setRx({ ...rx, complaints: e.target.value })} placeholder="e.g. Pain in lower left back tooth since 3 days, sensitive to cold" /></div>
          <div>
            <Label help="Tap a suggestion to add it. Edit any tag before saving.">Diagnosis</Label>
            {rx.dx.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {rx.dx.map((d, i) => (
                  <span key={i} className="inline-flex max-w-full items-center gap-1 rounded-full bg-accent/18 py-1 pl-3 pr-1.5 text-xs text-accent-text">
                    <input value={d} onChange={(e) => setDxAt(i, e.target.value)} style={{ width: `${Math.max(10, d.length + 1)}ch` }} className="max-w-full bg-transparent outline-none" aria-label="Diagnosis" />
                    <button type="button" onClick={() => removeDx(i)} className="grid size-4 place-items-center rounded-full hover:bg-[rgb(var(--line)/0.12)]" aria-label="Remove diagnosis"><X className="size-3" /></button>
                  </span>
                ))}
              </div>
            )}
            <div className="flex flex-wrap gap-1.5">
              {dxOptions.filter((d) => !rx.dx.some((x) => sameDx(x, d))).map((d) => (
                <button key={d} type="button" onClick={() => addDx(d)} className="rounded-full border hairline px-2.5 py-1 text-xs hover:border-accent">+ {d}</button>
              ))}
            </div>
            <Input className="mt-2" value={dxText} onChange={(e) => setDxText(e.target.value)} placeholder="Type another diagnosis and press Enter, e.g. Pulp necrosis — 36"
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addDx(dxText) } }} />
            {dxOptions.length === 0 && <div className="mt-1 text-[11px] text-muted">Add quick-pick diagnoses in Settings → Diagnoses.</div>}
          </div>
          <div>
            <Label>Medicines</Label>
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search medicine master…" />
            <div className="mt-2 flex flex-wrap gap-1.5">{filtered.map((m) => <button key={m.id} type="button" onClick={() => addMed(m)} className="rounded-full border hairline px-2.5 py-1 text-xs hover:border-accent">{m.is_favourite && '★ '}{m.name} <span className="text-muted">{m.strength}</span></button>)}</div>
            {listHits.length > 0 && <div className="mt-2"><div className="mb-1 text-[11px] text-muted">From the Indian drug list</div><div className="flex flex-wrap gap-1.5">{listHits.map((x) => <button key={x.name} type="button" onClick={() => { setRx((r) => ({ ...r, items: [...r.items, drugToItem(x, meds)] })); setQ('') }} className="rounded-full border border-dashed hairline px-2.5 py-1 text-xs hover:border-accent">{x.name} <span className="text-muted">{x.generic}</span></button>)}</div></div>}
          </div>
          {alerts.length > 0 && <motion.div initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} className="flex gap-2 rounded-xl bg-rose/12 p-3 text-sm text-rose"><AlertTriangle className="mt-0.5 size-4 shrink-0" /><div><div className="font-medium">Possible contraindication</div>{alerts.map((a) => <div key={a} className="text-xs">{a}</div>)}</div></motion.div>}
          <div className="space-y-2">
            {rx.items.map((it, i) => (
              <motion.div layout key={i} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} className={cn('rounded-2xl border hairline p-3', alerts.some((a) => a.startsWith(MED[it.medicine_id ?? '']?.name ?? '§')) && 'border-rose/50')}>
                <div className="mb-2 flex items-center justify-between"><span className="font-medium">{it.name}</span><button onClick={() => setRx((r) => ({ ...r, items: r.items.filter((_, j) => j !== i) }))} className="text-muted hover:text-rose"><Trash2 className="size-4" /></button></div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <Input value={it.frequency ?? ''} onChange={(e) => setItem(i, { frequency: e.target.value })} placeholder="Dosage e.g. 1-0-1 / BD" list="rx-freq" />
                  <Input value={it.timing ?? ''} onChange={(e) => setItem(i, { timing: e.target.value })} placeholder="Timing" list="rx-timing" />
                  <Input value={it.duration ?? ''} onChange={(e) => setItem(i, { duration: e.target.value })} placeholder="Duration e.g. 5 days" />
                  <Input value={it.dose ?? ''} onChange={(e) => setItem(i, { dose: e.target.value })} placeholder="Dose e.g. 1 tab" />
                  <Input className="col-span-2" value={it.instructions ?? ''} onChange={(e) => setItem(i, { instructions: e.target.value })} placeholder="Notes (optional)" />
                </div>
                {it.composition && <div className="mt-1.5 text-[11px] text-muted">Composition: {it.composition}</div>}
              </motion.div>
            ))}
          </div>
          <datalist id="rx-freq">{['1-0-1', '1-1-1', '1-0-0', '0-0-1', '1-1-1-1', 'SOS', 'Once a week'].map((f) => <option key={f} value={f} />)}</datalist>
          <datalist id="rx-timing">{TIMINGS.map((t) => <option key={t.en} value={t.en} />)}</datalist>
          <div><Label>Advice</Label><Textarea value={rx.advice} onChange={(e) => setRx({ ...rx, advice: e.target.value })} />
            <div className="mt-1.5 flex flex-wrap gap-1">{PRESET_RX_ADVICE.map((a) => <button key={a} type="button" onClick={() => setRx((r) => ({ ...r, advice: `${r.advice}${r.advice ? ' ' : ''}${a}` }))} className="rounded-full border hairline px-2 py-0.5 text-[11px] text-muted hover:text-ink">+ {a.slice(0, 32)}…</button>)}</div></div>
          <div className="grid gap-3 sm:grid-cols-2"><div><Label>Follow-up on</Label><Input type="date" value={rx.follow_up_on} onChange={(e) => setRx({ ...rx, follow_up_on: e.target.value })} /></div></div>
          <div><Label>Teeth</Label><TeethPicker value={rx.teeth} onChange={(t) => setRx({ ...rx, teeth: t })} /></div>
          {rx.items.length > 0 && (
            <div className="rounded-2xl border border-dashed hairline p-3">
              <Label help="Saves the medicines, diagnosis, advice and follow-up for next time.">Save as a template</Label>
              <div className="flex gap-2"><Input value={tplName} onChange={(e) => setTplName(e.target.value)} placeholder="e.g. Post-RCT (diabetic)" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void saveTpl() } }} />
                <Button variant="secondary" icon={<BookmarkPlus className="size-4" />} onClick={() => void saveTpl()}>Save</Button></div>
            </div>
          )}
        </div>
      </Drawer>

    </div>
  )
}
