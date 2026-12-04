/* Settings → Medicines: the medicine master plus a one-tap import of the preloaded Indian drug list (brand + generic). */
import { useState } from 'react'
import { Download } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import { useTenant } from '@/app/tenant'
import { useList } from '@/lib/hooks'
import { medicinesEntity } from '@/config/entities'
import { INDIAN_DRUGS } from '@/config/drugs'
import { Button } from '@/components/ui/core'
import { EntityPage } from '@/components/crud/EntityPage'

export function MedicinesPage() {
  const { org, can } = useTenant()
  const { rows } = useList('medicines', {})
  const [busy, setBusy] = useState(false)
  const have = new Set(rows.map((m) => m.name.trim().toLowerCase()))
  const missing = INDIAN_DRUGS.filter((x) => !have.has(x.name.toLowerCase()))
  const importList = async () => {
    setBusy(true)
    try {
      await db.table('medicines').insertMany(missing.map(({ group: _g, timing: _t, ...x }) => ({ ...x, org_id: org!.id, is_active: true, is_favourite: false })))
      toast.success(`Added ${missing.length} medicines from the Indian drug list`)
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  return <EntityPage def={medicinesEntity} headerExtra={can('masters.manage') && missing.length > 0
    ? <Button variant="ghost" size="sm" icon={<Download className="size-4" />} loading={busy} onClick={() => void importList()} title={`${missing.length} common Indian dental medicines with brand and generic names`}>Add Indian drug list ({missing.length})</Button>
    : null} />
}
