import { useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ChevronDown, Lock, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import { useTenant } from '@/app/tenant'
import { FEATURES, defaultFeatureConfig, planAllows, type FeatureDef } from '@/config/features'
import { planByKey } from '@/config/plans'
import { cn, groupBy } from '@/lib/utils'
import { Badge, Button, Card, PageHeader } from '@/components/ui/core'
import { FieldGrid, Toggle } from '@/components/ui/form'
import { useSession } from '@/app/session'

export default function FeatureSettings() {
  const { org, features, has, impersonating } = useTenant()
  const { session } = useSession()
  // some modules (online payments) are switched on per clinic by DentoSys HQ only
  const isHq = !!impersonating || !!session?.user.is_superadmin
  const [open, setOpen] = useState<string | null>(null)
  const [draft, setDraft] = useState<Record<string, Record<string, unknown>>>({})
  const groups = useMemo(() => groupBy(FEATURES, (f) => f.category), [])
  const enabledCount = FEATURES.filter((f) => has(f.key)).length

  const row = (f: FeatureDef) => features[f.key]
  const toggle = async (f: FeatureDef, on: boolean) => {
    if (f.hqOnly && !isHq) return toast.message('Ask DentoSys to switch this on', { description: 'Online payments are enabled for your clinic by the DentoSys team.' })
    const r = row(f)
    if (r) await db.table('org_features').update(r.id, { enabled: on })
    else await db.table('org_features').insert({ org_id: org!.id, feature_key: f.key, enabled: on, config: defaultFeatureConfig(f) })
    toast.success(`${f.name} ${on ? 'enabled' : 'disabled'}`)
  }
  const saveCfg = async (f: FeatureDef) => {
    const r = row(f); const cfg = { ...defaultFeatureConfig(f), ...(r?.config ?? {}), ...(draft[f.key] ?? {}) }
    if (r) await db.table('org_features').update(r.id, { config: cfg }); else await db.table('org_features').insert({ org_id: org!.id, feature_key: f.key, enabled: f.defaultOn, config: cfg })
    toast.success('Configuration saved'); setDraft((d) => ({ ...d, [f.key]: {} }))
  }

  return (
    <div>
      <PageHeader title="Features" subtitle={`${enabledCount} of ${FEATURES.length} modules active · ${planByKey[org?.plan ?? 'starter'].name} plan`} />
      <div className="space-y-6">
        {Object.entries(groups).map(([cat, list]) => (
          <div key={cat}>
            <div className="label mb-2 px-1">{cat}</div>
            <div className="space-y-2">
              {list.map((f, i) => {
                const allowed = org ? planAllows(org.plan, f.minPlan) : true
                const on = has(f.key)
                const r = row(f)
                const values = { ...defaultFeatureConfig(f), ...(r?.config ?? {}), ...(draft[f.key] ?? {}) }
                const isOpen = open === f.key
                const missingReq = (f.requires ?? []).filter((k) => !has(k))
                return (
                  <motion.div key={f.key} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.02 }}>
                    <Card className={cn('overflow-hidden transition', on && 'ring-1 ring-accent/30')}>
                      <div className="flex items-center gap-4 p-4">
                        <motion.span animate={{ backgroundColor: on ? 'rgb(var(--accent))' : 'rgb(var(--line) / 0.08)' }} className="grid size-10 shrink-0 place-items-center rounded-2xl">
                          {allowed ? <Sparkles className={cn('size-4', on ? 'text-accent-ink' : 'text-muted')} /> : <Lock className="size-4 text-muted" />}
                        </motion.span>
                        <button className="min-w-0 flex-1 text-left" onClick={() => f.config?.length && setOpen(isOpen ? null : f.key)}>
                          <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{f.name}</span>{f.core && <Badge>core</Badge>}{f.hqOnly && <Badge tone="sky" className="!normal-case">{isHq ? 'HQ only' : 'Enabled by DentoSys'}</Badge>}{!allowed && <Badge tone="violet">{planByKey[f.minPlan].name} plan</Badge>}{missingReq.length > 0 && <Badge tone="clay">needs {missingReq.join(', ')}</Badge>}</div>
                          <div className="text-sm text-muted">{f.description}</div>
                        </button>
                        {f.config?.length ? <button onClick={() => setOpen(isOpen ? null : f.key)} className="hidden text-muted sm:block"><motion.span animate={{ rotate: isOpen ? 180 : 0 }} className="block"><ChevronDown className="size-4" /></motion.span></button> : null}
                        <Toggle label={f.name} checked={on} disabled={f.core || !allowed || (f.hqOnly && !isHq)} onChange={(v) => void toggle(f, v)} />
                      </div>
                      <AnimatePresence initial={false}>
                        {isOpen && f.config && (
                          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 30 }}>
                            <div className="border-t hairline p-5">
                              <FieldGrid fields={f.config} values={values} onChange={(k, v) => setDraft((d) => ({ ...d, [f.key]: { ...(d[f.key] ?? {}), [k]: v } }))} />
                              <div className="mt-4 flex justify-end"><Button size="sm" variant="primary" onClick={() => void saveCfg(f)}>Save configuration</Button></div>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </Card>
                  </motion.div>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
