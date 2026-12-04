import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { useTenant } from '@/app/tenant'
import { SETTINGS_NAV } from '@/config/navigation'
import { cn } from '@/lib/utils'
import { Select } from '@/components/ui/form'
import { useT } from '@/lib/i18n'

export default function SettingsLayout() {
  const { can, has } = useTenant()
  const loc = useLocation()
  const nav = useNavigate()
  const { t } = useT()
  const items = SETTINGS_NAV.filter((i) => (!i.permission || can(i.permission)) && (!i.feature || has(i.feature)))
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[250px_minmax(0,1fr)]">
      <aside className="min-w-0 lg:sticky lg:top-4 lg:self-start">
        <div className="mb-3 px-1 text-2xl font-medium tracking-tight"><span className="accent-underline">{t('Settings')}</span></div>
        {/* phone and tablet: one dropdown instead of a long strip of 20 links above the page */}
        <div className="lg:hidden">
          <Select aria-label={t('Settings section')} value={items.find((i) => loc.pathname === i.to)?.to ?? (loc.pathname === '/app/settings/branches' ? '/app/settings' : '')}
            onChange={(e) => e.target.value && nav(e.target.value)} placeholder={t('Choose a section…')} options={items.map((i) => ({ value: i.to, label: t(i.label) }))} />
        </div>
        <nav className="-mx-1 hidden gap-1 px-1 pb-1 lg:flex lg:flex-col">
          {items.map((i) => {
            const active = loc.pathname === i.to || (i.to === '/app/settings' && loc.pathname === '/app/settings/branches')
            return (
              <NavLink key={i.to} to={i.to} end className={cn('relative flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition', active ? 'text-ink' : 'text-ink-2 hover:text-ink')}>
                {active && <motion.span layoutId="settings-active" className="absolute inset-0 rounded-xl bg-[rgb(var(--line)/0.08)]" transition={{ type: 'spring', stiffness: 400, damping: 34 }} />}
                <span className="relative text-muted [&>svg]:size-4">{i.icon}</span><span className="relative whitespace-nowrap">{t(i.label)}</span>
              </NavLink>
            )
          })}
        </nav>
      </aside>
      <div className="min-w-0"><Outlet /></div>
    </div>
  )
}
