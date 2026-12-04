import { motion } from 'framer-motion'
import { useList } from '@/lib/hooks'
import { fmtDateTime } from '@/lib/utils'
import { Avatar, Badge, Card, PageHeader } from '@/components/ui/core'

export default function AuditLog() {
  const { rows } = useList('audit_logs', { order: [{ column: 'at', ascending: false }], limit: 200 })
  return (
    <div>
      <PageHeader title="Audit log" subtitle="Every create, update and delete — kept for compliance." />
      <Card className="divide-y divide-[rgb(var(--line)/0.07)] overflow-hidden">
        {rows.map((r, i) => (
          <motion.div key={r.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(i, 20) * 0.015 }} className="flex items-center gap-3 px-5 py-3 text-sm">
            <Avatar name={r.actor_name} size={30} />
            <div className="min-w-0 flex-1"><span className="font-medium">{r.actor_name ?? 'System'}</span> <span className="text-ink-2">{r.summary ?? `${r.action}d a ${(r.table_name ?? 'record').replace(/_/g, ' ').replace(/s$/, '')}`}</span></div>
            <Badge tone={r.action === 'delete' || r.action === 'soft_delete' ? 'rose' : r.action === 'insert' ? 'mint' : 'sky'}>{r.action === 'soft_delete' ? 'deleted · kept' : r.action}</Badge>
            <span className="hidden w-36 text-right text-xs text-muted sm:block">{fmtDateTime(r.at)}</span>
          </motion.div>
        ))}
      </Card>
    </div>
  )
}
