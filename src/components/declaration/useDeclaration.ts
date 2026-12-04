/* The clinic's active self-declaration template and a patient's latest answers. */
import { useList } from '@/lib/hooks'
import type { ConsentTemplate, SignedConsent } from '@/data/types'

export function useDeclarationTemplate(enabled = true): ConsentTemplate | undefined {
  const { rows } = useList('consent_templates', { filters: [{ column: 'kind', op: 'eq', value: 'declaration' }, { column: 'is_active', op: 'eq', value: true }], order: [{ column: 'is_default', ascending: false }, { column: 'created_at' }] }, { enabled })
  return rows[0]
}

export function useLatestDeclaration(patientId?: string | null) {
  const { rows, loading } = useList('signed_consents', { filters: [{ column: 'patient_id', op: 'eq', value: patientId ?? '' }], order: [{ column: 'signed_at', ascending: false }], limit: 20 }, { enabled: !!patientId })
  const withAnswers = rows.filter((r) => r.answers && Object.keys(r.answers).length > 0) as SignedConsent[]
  return { latest: withAnswers[0], history: withAnswers, loading }
}
