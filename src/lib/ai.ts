/* AI assistant client: patient quick-look briefs + "Ask DentoSys" chat.
   The model runs server-side (Edge Function `ai`); this only calls `db.fn`. */
import { useCallback, useEffect, useState } from 'react'
import { db, emitChange, onDataChange } from '@/data'
import { useTenant } from '@/app/tenant'
import type { AiQuota, AiSummary, Patient } from '@/data/types'

export interface AiChatTurn { q: string; a: string; patients?: Pick<Patient, 'id' | 'code' | 'first_name' | 'last_name'>[]; error?: boolean }

export class AiError extends Error { quota?: AiQuota }

const wrap = async <T,>(p: Promise<T>): Promise<T> => {
  try { return await p } finally { emitChange('ai_usage') }
}

export const aiPatientBrief = (patientId: string) =>
  wrap(db.fn.call<{ summary: AiSummary; quota: AiQuota }>('ai', { task: 'patient_summary', patient_id: patientId }))

export const aiAsk = (orgId: string, clinicId: string | null, question: string, history: AiChatTurn[]) =>
  wrap(db.fn.call<{ answer: string; patients: AiChatTurn['patients']; quota: AiQuota }>('ai', {
    task: 'chat', org_id: orgId, clinic_id: clinicId, question,
    history: history.filter((t) => !t.error).slice(-6).map(({ q, a }) => ({ q, a: a.slice(0, 600) })),
  }))

/** Today's shared AI allowance for the current organisation; refreshes after every AI call. */
export function useAiQuota(enabled = true) {
  const { org } = useTenant()
  const [quota, setQuota] = useState<AiQuota | null>(null)
  const load = useCallback(async () => {
    if (!org || !enabled) return
    try { setQuota(await db.fn.call<AiQuota>('ai_quota', { p_org: org.id })) } catch { /* not migrated yet */ }
  }, [org, enabled])
  useEffect(() => {
    load()
    const off = onDataChange((t) => { if (t === 'ai_usage' || t === 'ai_summaries') load() })
    return off
  }, [load])
  return { quota, reload: load }
}

export const quotaLabel = (q: AiQuota | null) => (q ? `${q.left} of ${q.limit} AI requests left today` : '')
