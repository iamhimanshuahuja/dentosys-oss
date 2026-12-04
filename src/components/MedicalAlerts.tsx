/* Medical-alert banner and chips: blood thinners, diabetes, high BP, heart condition, pregnancy (+ allergies).
   Banner = chart and prescription editor (with the dental tip for each). Chips = queue card and next patient. */
import { HeartPulse, TriangleAlert } from 'lucide-react'
import type { Patient } from '@/data/types'
import { medicalAlerts } from '@/lib/medicalAlerts'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/core'

type P = Partial<Pick<Patient, 'allergies' | 'medical_conditions' | 'medications'>> | null | undefined

export function MedicalAlertBanner({ patient, className }: { patient: P; className?: string }) {
  const alerts = medicalAlerts(patient)
  const allergies = patient?.allergies ?? []
  if (!alerts.length && !allergies.length) return null
  return (
    <div role="alert" data-medical-alert className={cn('rounded-2xl border border-rose/40 bg-rose/10 px-3.5 py-3 text-sm', className)}>
      <div className="flex items-center gap-2 font-medium text-rose"><HeartPulse className="size-4 shrink-0" />Medical alert</div>
      <ul className="mt-1.5 space-y-1 text-ink-2">
        {allergies.length > 0 && <li><b className="text-rose">Allergic:</b> {allergies.join(', ')}</li>}
        {alerts.map((a) => <li key={a.key}><b className="text-ink">{a.label}:</b> {a.tip}</li>)}
      </ul>
    </div>
  )
}

export function MedicalAlertChips({ patient, className }: { patient: P; className?: string }) {
  const alerts = medicalAlerts(patient)
  const allergies = patient?.allergies ?? []
  if (!alerts.length && !allergies.length) return null
  return (
    <div className={cn('flex flex-wrap gap-1', className)} data-medical-alert>
      {allergies.length > 0 && <Badge tone="rose" className="!normal-case max-w-full"><TriangleAlert className="size-3 shrink-0" /><span className="truncate">{allergies.join(', ')}</span></Badge>}
      {alerts.map((a) => <span key={a.key} title={a.tip}><Badge tone="clay" className="!normal-case"><HeartPulse className="size-3" />{a.label}</Badge></span>)}
    </div>
  )
}
