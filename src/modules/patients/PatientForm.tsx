import { useEffect, useMemo, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import type { Patient } from '@/data/types'
import { useTenant } from '@/app/tenant'
import type { FieldDef } from '@/config/fields'
import { opts } from '@/config/fields'
import { FieldGrid } from '@/components/ui/form'
import { Button } from '@/components/ui/core'
import { Drawer } from '@/components/ui/overlay'

export function PatientForm({ open, onClose, patient, initialName, onSaved }: { open: boolean; onClose: () => void; patient?: Patient | null; initialName?: string; onSaved?: (p: Patient) => void }) {
  const { org, clinicId, clinics, cfg, has, membership } = useTenant()
  const [v, setV] = useState<Record<string, unknown>>({})
  // DPDP: a new patient agrees to the privacy notice; messages and offers are separate, optional purposes
  const askConsent = !patient && has('privacy')
  const [consent, setConsent] = useState({ agreed: false, reminders: true, offers: false })
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (patient) setV({ ...patient, ec_name: patient.emergency_contact?.name, ec_phone: patient.emergency_contact?.phone, ec_relation: patient.emergency_contact?.relation })
    else {
      const isPhone = /^[+\d\s-]{6,}$/.test(initialName ?? '')
      const [first, ...rest] = isPhone ? [''] : (initialName ?? '').trim().split(/\s+/)
      setConsent({ agreed: false, reminders: true, offers: false })
      setV({ first_name: first, last_name: rest.join(' '), phone: isPhone ? initialName : '', clinic_id: clinicId === 'all' ? clinics[0]?.id : clinicId, allergies: [], medical_conditions: [], tags: [], gender: '' })
    }
  }, [open, patient, initialName, clinicId, clinics])

  const fields: FieldDef[] = useMemo(() => [
    { key: 'first_name', label: 'First name', type: 'text', required: true },
    { key: 'last_name', label: 'Last name', type: 'text' },
    { key: 'phone', label: 'Mobile', type: 'phone', required: true, placeholder: '+91 98xxxxxxx' },
    { key: 'email', label: 'Email', type: 'email', required: !!cfg('patients', 'require_email') },
    { key: 'gender', label: 'Gender', type: 'select', options: opts('male', 'female', 'other') },
    { key: 'dob', label: 'Date of birth', type: 'date' },
    { key: 'clinic_id', label: 'Home branch', type: 'select', options: clinics.map((c) => ({ value: c.id, label: c.name })), required: true },
    { key: 'source', label: 'How did they hear about us?', type: 'select', options: opts(...(cfg<string[]>('patients', 'sources') ?? [])) },
    { key: 'city', label: 'City', type: 'text' },
    { key: 'blood_group', label: 'Blood group', type: 'select', options: opts('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-') },
    { key: 'address', label: 'Address', type: 'textarea' },
    { key: 'allergies', label: 'Allergies', type: 'tags', options: opts('Penicillin', 'NSAIDs', 'Aspirin', 'Latex', 'Sulfa drugs', 'Lignocaine', 'Metronidazole') },
    { key: 'medical_conditions', label: 'Medical conditions', type: 'tags', options: opts('Diabetes', 'Hypertension', 'Cardiac', 'Asthma', 'Thyroid', 'Pregnant', 'Bleeding disorder', 'On blood thinners') },
    { key: 'medications', label: 'Current medications', type: 'text', span: 2 },
    { key: 'ec_name', label: 'Emergency contact', type: 'text' },
    { key: 'ec_phone', label: 'Emergency phone', type: 'phone' },
    { key: 'tags', label: 'Tags', type: 'tags', options: opts(...(cfg<string[]>('patients', 'tags') ?? [])) },
    { key: 'is_vip', label: 'VIP patient', type: 'toggle' },
    { key: 'notes', label: 'Notes', type: 'textarea' },
  ], [clinics, cfg])

  const save = async () => {
    if (!v.first_name || !v.phone) { toast.error('Name and mobile are required'); return }
    if (askConsent && !consent.agreed) { toast.error('Explain the privacy notice and tick that the patient agrees'); return }
    setSaving(true)
    try {
      const { ec_name, ec_phone, ec_relation, ...rest } = v
      const payload = { ...rest, emergency_contact: ec_name || ec_phone ? { name: ec_name, phone: ec_phone, relation: ec_relation } : undefined } as Partial<Patient>
      let saved: Patient
      if (patient) saved = await db.table('patients').update(patient.id, payload)
      else {
        const dupe = (await db.table('patients').list({ filters: [{ column: 'org_id', op: 'eq', value: org!.id }, { column: 'phone', op: 'eq', value: payload.phone }] })).rows[0]
        if (dupe && cfg('patients', 'family_linking')) toast.message(`Linked to family of ${dupe.first_name} (same mobile)`)
        const code = await db.fn.call<string>('next_number', { kind: 'patient', prefix: org?.settings.patient_prefix ?? 'P-', org_id: org?.id })
        saved = await db.table('patients').insert({ ...payload, org_id: org!.id, code, family_id: dupe ? dupe.family_id ?? dupe.id : null, balance: 0, ...(askConsent ? { dnd_all: !consent.reminders, dnd_promo: !consent.offers } : {}) })
        if (askConsent) await db.table('privacy_consents').insert({ org_id: org!.id, patient_id: saved.id, action: 'given', channel: 'clinic', notice_version: String(cfg('privacy', 'notice_version') ?? '1'), recorded_by_name: membership?.full_name ?? 'Staff',
          purposes: ['treatment', ...(consent.reminders ? ['reminders' as const] : []), ...(consent.offers ? ['offers' as const] : [])] } as never)
      }
      toast.success(patient ? 'Patient updated' : `${saved.first_name} registered · ${saved.code}`)
      onSaved?.(saved); onClose()
    } catch (e) { toast.error((e as Error).message) } finally { setSaving(false) }
  }

  return (
    <Drawer open={open} onClose={onClose} title={patient ? 'Edit patient' : 'New patient'} subtitle={patient?.code} width={620}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} onClick={() => void save()}>{patient ? 'Save changes' : 'Register patient'}</Button></>}>
      <FieldGrid fields={fields} values={v} onChange={(k, val) => setV((s) => ({ ...s, [k]: val }))} />
      {askConsent && (
        <div className="mt-5 rounded-2xl border hairline p-4" data-consent-block>
          <div className="flex items-center gap-2 text-sm font-medium"><ShieldCheck className="size-4 text-accent-text" />Privacy consent</div>
          <p className="mt-1 text-xs text-muted">Tell the patient what the clinic keeps and why, and that they can withdraw or ask for their data at any time. <a href={`/privacy/${org?.slug}`} target="_blank" rel="noopener" className="text-accent-text underline">Show the notice</a></p>
          <div className="mt-3 space-y-2.5">
            {([['agreed', 'Patient agrees to the privacy notice for treatment and records', true], ['reminders', 'Visit, prescription and bill messages on WhatsApp/SMS', false], ['offers', 'Offers, check-up campaigns and greetings', false]] as const).map(([k, label, req]) => (
              <label key={k} className="flex cursor-pointer items-start gap-3 text-sm">
                <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[rgb(var(--accent))]" checked={consent[k]} onChange={(e) => setConsent({ ...consent, [k]: e.target.checked })} />
                <span>{label}{req ? <span className="text-rose"> *</span> : <span className="text-muted"> (optional)</span>}</span>
              </label>
            ))}
          </div>
        </div>
      )}
    </Drawer>
  )
}
