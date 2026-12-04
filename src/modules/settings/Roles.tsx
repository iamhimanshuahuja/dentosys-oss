import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { Check, Plus, Save } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import type { Role } from '@/data/types'
import { useTenant } from '@/app/tenant'
import { useList } from '@/lib/hooks'
import { PERMISSION_GROUPS } from '@/config/permissions'
import { cn } from '@/lib/utils'
import { Button, Card, PageHeader } from '@/components/ui/core'

export default function Roles() {
  const { org, members } = useTenant()
  const { rows } = useList('roles', { order: [{ column: 'is_system', ascending: false }, { column: 'name' }] })
  const [matrix, setMatrix] = useState<Record<string, string[]>>({})
  const [dirty, setDirty] = useState(false)
  useEffect(() => { setMatrix(Object.fromEntries(rows.map((r) => [r.id, r.permissions]))); setDirty(false) }, [rows])
  const flip = (r: Role, k: string) => {
    if (r.key === 'owner') return toast.message('Owner always has every permission')
    setMatrix((m) => ({ ...m, [r.id]: m[r.id]?.includes(k) ? m[r.id].filter((x) => x !== k) : [...(m[r.id] ?? []), k] })); setDirty(true)
  }
  const save = async () => { for (const r of rows) if (JSON.stringify(r.permissions) !== JSON.stringify(matrix[r.id])) await db.table('roles').update(r.id, { permissions: matrix[r.id] }); toast.success('Permissions updated'); setDirty(false) }
  const addRole = async () => { const name = prompt('Role name (e.g. "Ortho coordinator")'); if (name) await db.table('roles').insert({ org_id: org!.id, key: name.toLowerCase().replace(/\W+/g, '_'), name, permissions: ['patients.view', 'appointments.view'], is_system: false, color: 'violet' }) }

  return (
    <div>
      <PageHeader title="Roles & permissions" subtitle="Tick what each role can do. Changes apply instantly after saving."
        actions={<><Button size="sm" icon={<Plus className="size-4" />} onClick={() => void addRole()}>Custom role</Button><Button variant="primary" size="sm" disabled={!dirty} icon={<Save className="size-4" />} onClick={() => void save()}>Save changes</Button></>} />
      <Card className="overflow-hidden">
        <div className="scroll-x">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="sticky top-0 bg-surface/90 backdrop-blur">
              <tr className="border-b hairline"><th className="sticky left-0 z-10 bg-surface px-5 py-3 text-left font-medium">Permission</th>{rows.map((r) => <th key={r.id} className="px-2 py-3 text-center"><div className="font-medium">{r.name}</div><div className="text-[11px] font-normal text-muted">{members.filter((m) => m.role_id === r.id).length} people</div></th>)}</tr>
            </thead>
            <tbody>
              {PERMISSION_GROUPS.map((g) => [
                <tr key={g.group} className="bg-[rgb(var(--line)/0.03)]"><td colSpan={rows.length + 1} className="px-5 py-2 label">{g.group}</td></tr>,
                ...g.items.map((it) => (
                  <tr key={it.key} className="border-b hairline last:border-0">
                    <td className="sticky left-0 z-10 bg-surface px-5 py-2.5 text-ink-2">{it.label}</td>
                    {rows.map((r) => {
                      const on = r.key === 'owner' || matrix[r.id]?.includes(it.key)
                      return (
                        <td key={r.id} className="px-1 text-center">
                          <motion.button whileTap={{ scale: 0.85 }} onClick={() => flip(r, it.key)} aria-label={`${it.label} for ${r.name}`} aria-pressed={!!on} className={cn('mx-auto grid size-11 place-items-center rounded-xl', r.key === 'owner' && 'opacity-60')}>
                            <span className={cn('grid size-6 place-items-center rounded-lg transition', on ? 'bg-accent text-accent-ink' : 'bg-[rgb(var(--line)/0.07)] text-transparent hover:text-muted')}><Check className="size-3.5" /></span>
                          </motion.button>
                        </td>
                      )
                    })}
                  </tr>
                )),
              ])}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
