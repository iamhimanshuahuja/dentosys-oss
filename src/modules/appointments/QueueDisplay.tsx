/* Full-screen waiting room TV display. Open on a screen in reception. */
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { endOfDay, format, startOfDay } from 'date-fns'
import { AnimatePresence, motion } from 'framer-motion'
import { db } from '@/data'
import type { Appointment, Clinic, Membership, Patient } from '@/data/types'
import { Logo } from '@/components/ui/Logo'
import { QRImage } from '@/components/QRCode'

export default function QueueDisplay() {
  const { clinicId } = useParams()
  const [clinic, setClinic] = useState<Clinic | null>(null)
  const [appts, setAppts] = useState<Appointment[]>([])
  const [pats, setPats] = useState<Record<string, Patient>>({})
  const [docs, setDocs] = useState<Record<string, Membership>>({})
  const [msg, setMsg] = useState('')
  const [slug, setSlug] = useState('')
  const [now, setNow] = useState(new Date())

  useEffect(() => {
    const load = async () => {
      const c = await db.table('clinics').get(clinicId!); setClinic(c)
      const { rows } = await db.table('appointments').list({ filters: [{ column: 'clinic_id', op: 'eq', value: clinicId }, { column: 'starts_at', op: 'gte', value: startOfDay(new Date()).toISOString() }, { column: 'starts_at', op: 'lte', value: endOfDay(new Date()).toISOString() }, { column: 'status', op: 'in', value: ['checked_in', 'in_progress'] }], order: [{ column: 'token_no' }] })
      setAppts(rows)
      const ps = await db.table('patients').list({ filters: [{ column: 'id', op: 'in', value: rows.map((r) => r.patient_id) }] })
      setPats(Object.fromEntries(ps.rows.map((p) => [p.id, p])))
      if (c) {
        const ms = await db.table('memberships').list({ filters: [{ column: 'org_id', op: 'eq', value: c.org_id }] }); setDocs(Object.fromEntries(ms.rows.map((m) => [m.id, m])))
        const o = await db.table('organizations').get(c.org_id); setSlug(o?.slug ?? '')
        const f = await db.table('org_features').list({ filters: [{ column: 'org_id', op: 'eq', value: c.org_id }, { column: 'feature_key', op: 'eq', value: 'queue' }] })
        setMsg(String(f.rows[0]?.config?.display_message ?? ''))
      }
    }
    void load()
    const off = db.table('appointments').subscribe?.(() => void load())
    const t = setInterval(() => { setNow(new Date()); void load() }, 15000)
    return () => { off?.(); clearInterval(t) }
  }, [clinicId])

  const inChair = appts.filter((a) => a.status === 'in_progress')
  const waiting = appts.filter((a) => a.status === 'checked_in')
  const mask = (p?: Patient) => p ? `${p.first_name} ${p.last_name?.[0] ?? ''}.` : ''

  return (
    <div className="dark flex min-h-dvh flex-col bg-bg p-8 text-ink lg:p-12">
      <div className="app-backdrop" />
      <div className="flex items-center justify-between"><Logo /><div className="text-right"><div className="text-4xl font-light num">{format(now, 'h:mm')}<span className="text-xl text-muted"> {format(now, 'a')}</span></div><div className="text-sm text-muted">{clinic?.name}</div></div></div>
      <div className="mt-10 grid flex-1 gap-8 lg:grid-cols-[1.3fr_1fr]">
        <div>
          <div className="label mb-4">Now serving</div>
          <div className="grid gap-4 sm:grid-cols-2">
            <AnimatePresence>
              {inChair.map((a) => (
                <motion.div key={a.id} layout initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="card bg-gradient-to-br from-accent/30 to-accent/5 p-6">
                  <div className="text-7xl font-semibold text-accent num">{a.token_no}</div>
                  <div className="mt-2 text-2xl">{mask(pats[a.patient_id])}</div>
                  <div className="text-muted">{docs[a.doctor_id]?.full_name}</div>
                </motion.div>
              ))}
            </AnimatePresence>
            {inChair.length === 0 && <div className="card p-8 text-muted">Please wait to be called</div>}
          </div>
        </div>
        <div>
          <div className="label mb-4">Up next</div>
          <div className="space-y-2">
            <AnimatePresence>
              {waiting.map((a, i) => (
                <motion.div key={a.id} layout initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }} transition={{ delay: i * 0.05 }} className="card flex items-center gap-5 p-4">
                  <div className="w-16 text-4xl font-medium num">{a.token_no}</div>
                  <div><div className="text-lg">{mask(pats[a.patient_id])}</div><div className="text-sm text-muted">{docs[a.doctor_id]?.full_name}</div></div>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        </div>
      </div>
      <div className="mt-8 flex items-center justify-between gap-6">
        {msg ? <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-lg text-muted">{msg}</motion.div> : <span />}
        {slug && <div className="flex items-center gap-4 rounded-3xl bg-white/5 p-3 pr-5"><QRImage value={`${location.origin}/book/${slug}`} size={96} /><div className="text-sm"><div className="font-medium">Book your next visit</div><div className="text-muted">Scan with your phone camera</div></div></div>}
      </div>
    </div>
  )
}
