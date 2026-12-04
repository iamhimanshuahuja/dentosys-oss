/* Shown after login when the same number / email is registered at more than one clinic. */
import { motion } from 'framer-motion'
import { ChevronRight, LogOut, MapPin } from 'lucide-react'
import { useTenant } from '@/app/tenant'
import { ACCENTS } from '@/app/theme'
import { lastPortalOrg } from '@/lib/portalOrg'
import { initials } from '@/lib/utils'
import { Badge, Button } from '@/components/ui/core'
import { Logo } from '@/components/ui/Logo'

export function ClinicPicker({ onSignOut }: { onSignOut: () => void }) {
  const { linkedOrgs, linkedClinics, chooseClinic } = useTenant()
  const last = lastPortalOrg()
  const orgs = [...linkedOrgs].sort((a, b) => (a.id === last ? -1 : b.id === last ? 1 : a.name.localeCompare(b.name)))
  return (
    <div className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="app-backdrop" />
      <div className="w-full max-w-lg">
        <div className="flex items-center justify-between"><Logo tag={false} /><Button size="sm" variant="ghost" icon={<LogOut className="size-4" />} onClick={onSignOut}>Sign out</Button></div>
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mt-8">
          <h1 className="text-3xl font-medium tracking-tight"><span className="accent-underline">Which clinic</span>?</h1>
          <p className="mt-2 text-sm text-muted">You are registered at {orgs.length} clinics. Pick the one you want to open. You can switch any time from the menu.</p>
        </motion.div>
        <div className="mt-6 space-y-3">
          {orgs.map((o, i) => {
            const a = ACCENTS[o.settings?.brand?.accent] ?? ACCENTS.lime
            const branches = linkedClinics.filter((c) => c.org_id === o.id)
            return (
              <motion.button key={o.id} type="button" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 * i }}
                onClick={() => void chooseClinic(o.id)} className="card group flex w-full items-center gap-4 p-4 text-left transition hover:-translate-y-0.5">
                {o.logo_url
                  ? <img src={o.logo_url} alt="" className="size-14 shrink-0 rounded-2xl bg-white object-contain p-1" />
                  : <div className="grid size-14 shrink-0 place-items-center rounded-2xl text-lg font-semibold" style={{ background: `rgb(${a.rgb})`, color: `rgb(${a.ink})` }}>{initials(o.name)}</div>}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2"><span className="truncate font-medium">{o.name}</span>{o.id === last && <Badge tone="neutral">Last used</Badge>}</div>
                  {branches.slice(0, 2).map((c) => <div key={c.id} className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted"><MapPin className="size-3 shrink-0" />{[c.name, c.city].filter(Boolean).join(' · ')}</div>)}
                </div>
                <ChevronRight className="size-5 shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-ink" />
              </motion.button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
