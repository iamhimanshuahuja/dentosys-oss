/* Staff fill or update a patient's self-declaration (at check-in, or from Quick look). Each save is a new, timestamped record. */
import { useState } from 'react'
import { toast } from 'sonner'
import { db } from '@/data'
import { useTenant } from '@/app/tenant'
import { useSession } from '@/app/session'
import { fmtDateTime } from '@/lib/utils'
import { Button } from '@/components/ui/core'
import { Modal } from '@/components/ui/overlay'
import { DeclarationForm, type Answers } from './DeclarationForm'
import { useDeclarationTemplate, useLatestDeclaration } from './useDeclaration'

export function DeclarationModal({ open, patientId, patientName, appointmentId, source = 'manual', onDone, onSkip, saveLabel }: {
  open: boolean; patientId: string; patientName?: string; appointmentId?: string | null; source?: 'checkin' | 'manual'
  onDone: () => void; onSkip?: () => void; saveLabel?: string
}) {
  const { org, membership } = useTenant()
  const { session } = useSession()
  const tpl = useDeclarationTemplate(open)
  const { latest } = useLatestDeclaration(open ? patientId : null)
  const [busy, setBusy] = useState(false)
  const save = async (answers: Answers) => {
    if (!tpl) return
    setBusy(true)
    try {
      await db.table('signed_consents').insert({ org_id: org!.id, patient_id: patientId, template_id: tpl.id, name: tpl.name, body: tpl.body, answers, source,
        appointment_id: appointmentId ?? null, agreed: true, signed_at: new Date().toISOString(), filled_by: membership?.full_name ?? session?.user.full_name ?? 'Staff' })
      toast.success('Health declaration saved')
      onDone()
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Modal open={open} onClose={onSkip ?? onDone} size="lg" title={`Health declaration${patientName ? ` · ${patientName}` : ''}`}
      subtitle={latest ? `Last filled ${fmtDateTime(latest.signed_at)}${latest.filled_by ? ` by ${latest.filled_by}` : ''}. Check the answers with the patient and update anything that changed.` : 'Ask the patient each question. Answers are saved with the date and time.'}>
      {!tpl ? <div className="py-8 text-center text-sm text-muted">Loading the form…</div> : (
        <DeclarationForm questions={tpl.questions} body={tpl.body} initial={latest?.answers} busy={busy} onSubmit={(a) => void save(a)} compact
          submitLabel={saveLabel ?? 'Save declaration'} secondary={onSkip && <Button variant="ghost" onClick={onSkip}>Skip for now</Button>} />
      )}
    </Modal>
  )
}
