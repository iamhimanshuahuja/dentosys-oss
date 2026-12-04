import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Eye, LogOut, Lock, PencilLine } from 'lucide-react'
import { toast } from 'sonner'
import { rawDb } from '@/data'
import { useConfirm } from '@/components/ui/overlay'
import { useTenant } from '@/app/tenant'
import { setImpersonationEdit, stopImpersonation } from '@/app/impersonation'

/** Sticky violet banner shown while a super admin is viewing the app as another user. */
export function ImpersonationBar() {
  const { impersonating } = useTenant()
  const nav = useNavigate()
  const confirm = useConfirm()
  if (!impersonating) return null
  const edit = !!impersonating.edit
  const toggle = async () => {
    if (edit) { setImpersonationEdit(false); toast.success('Back to read-only'); return }
    if (!(await confirm({ title: `Edit ${impersonating.org_name} as super admin?`, body: `Changes you make are saved to this clinic's live data and recorded in its audit log under your super admin account. Switch back to read-only when you're done.`, confirm: 'Enable editing' }))) return
    setImpersonationEdit(true)
    void rawDb.fn.call('log_impersonation', { org_id: impersonating.org_id, target_user_id: impersonating.user_id, target_name: `${impersonating.name} — editing enabled`, actor_name: 'Super admin' }).catch(() => undefined)
    toast.success('Editing enabled for this session')
  }
  return (
    <motion.div initial={{ y: -40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className={`no-print sticky top-0 z-[45] flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-2 text-[13px] text-[#180e34] ${edit ? 'bg-clay' : 'bg-violet'}`}>
      <Eye className="size-4" />
      <span>Viewing as <b>{impersonating.name}</b> · {impersonating.role} · {impersonating.org_name}</span>
      <span className="flex items-center gap-1 rounded-full bg-black/10 px-2 py-0.5 text-[11px] font-medium">{edit ? <><PencilLine className="size-3" />editing</> : <><Lock className="size-3" />read-only</>}</span>
      <button onClick={() => void toggle()} className="flex items-center gap-1.5 rounded-full border border-[#180e34]/30 px-3 py-1 text-xs font-medium transition hover:bg-black/10">
        {edit ? <><Lock className="size-3.5" />Make read-only</> : <><PencilLine className="size-3.5" />Enable editing</>}
      </button>
      <button onClick={() => { stopImpersonation(); nav('/hq/clinics') }} className="ml-1 flex items-center gap-1.5 rounded-full bg-[#180e34] px-3 py-1 text-xs font-medium text-violet transition hover:opacity-90">
        <LogOut className="size-3.5" />Exit view-as
      </button>
    </motion.div>
  )
}
