import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { db } from '@/data'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Languages, Bell, CheckCircle2, ChevronDown, ChevronsLeft, ChevronsRight, CircleHelp, LogOut, Menu as MenuIcon, Moon, Plus, Search, Settings, Sun, User, XCircle,
  CalendarPlus, UserPlus, ReceiptIndianRupee, Wallet, Layers, X, ExternalLink, KeyRound,
} from 'lucide-react'
import { startOfDay } from 'date-fns'
import { useTenant } from '@/app/tenant'
import { useSession } from '@/app/session'
import { useTheme } from '@/app/theme'
import { useList, useLocalState, useMediaQuery, useHotkey } from '@/lib/hooks'
import { cn } from '@/lib/utils'
import { Logo, LogoMark } from '@/components/ui/Logo'
import { Avatar, Button, Kbd } from '@/components/ui/core'
import { Menu } from '@/components/ui/overlay'
import { Toggle } from '@/components/ui/form'
import { STAFF_NAV, type NavItem } from '@/config/navigation'
import { setLang, useT } from '@/lib/i18n'
import { CommandPalette } from './CommandPalette'
import { AskAIButton } from './AskAI'
import { QuickCreate, type QuickKind } from './QuickCreate'
import { ImpersonationBar } from './ImpersonationBar'
import { WriteProgress } from './WriteProgress'

const SPACE_COLORS: Record<string, string> = { lime: '#D2F26B', sky: '#8DB0E3', mint: '#7FE3C3', violet: '#B9A3F7', coral: '#F59E86', cream: '#E9D8A6' }

function useBadges() {
  const { has } = useTenant()
  const todayIso = startOfDay(new Date()).toISOString()
  const requests = useList('appointments', { filters: [{ column: 'status', op: 'eq', value: 'requested' }] }, { scope: 'clinic', enabled: has('appointments') })
  const queue = useList('appointments', { filters: [{ column: 'status', op: 'in', value: ['checked_in'] }, { column: 'starts_at', op: 'gte', value: todayIso }] }, { scope: 'clinic', enabled: has('queue') })
  const labs = useList('lab_orders', { filters: [{ column: 'status', op: 'in', value: ['sent', 'in_progress', 'remake'] }, { column: 'due_on', op: 'lte', value: todayIso.slice(0, 10) }] }, { scope: 'clinic', enabled: has('lab_orders') })
  const items = useList('inventory_items', {}, { scope: 'clinic', enabled: has('inventory') })
  return {
    requests: requests.count, queue: queue.count, labs: labs.count,
    lowstock: items.rows.filter((i) => i.stock <= i.reorder_level).length, dues: 0,
  } as Record<NonNullable<NavItem['badge']>, number>
}

export function AppShell() {
  const { org, clinics, clinicId, setClinicId, has, can, membership, role, impersonating } = useTenant()
  const { session, signOut } = useSession()
  const displayName = impersonating?.name ?? session?.user.full_name
  const theme = useTheme(); const { resolved } = theme
  // flipping dark mode leaves a colour theme for Classic, which is the one with dark and light
  const setMode = (m: 'dark' | 'light') => { if (theme.palette !== 'classic') theme.setPalette('classic'); theme.setMode(m) }
  const { t, lang } = useT()
  const nav = useNavigate()
  const loc = useLocation()
  const isDesktop = useMediaQuery('(min-width: 1024px)')
  const [collapsed, setCollapsed] = useLocalState('dentosys.sidebar', false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [palette, setPalette] = useState(false)
  const [quick, setQuick] = useState<QuickKind | null>(null)
  const badges = useBadges()
  useHotkey('mod+k', () => setPalette(true))
  useHotkey('mod+b', () => setCollapsed((c) => !c))

  const items = useMemo(() => STAFF_NAV.filter((i) => (!i.feature || has(i.feature)) && (!i.permission || can(i.permission))), [has, can])
  const showSpaces = has('multi_clinic') && clinics.length > 1
  const isCollapsed = isDesktop && collapsed
  const current = [...items].reverse().find((i) => loc.pathname === i.to || (i.to !== '/app' && loc.pathname.startsWith(i.to)))
  const crumbs = t(loc.pathname.startsWith('/app/settings') ? 'Settings' : current?.label ?? 'Overview')
  const currentClinic = clinics.find((c) => c.id === clinicId)

  const sidebar = (
    <motion.aside
      animate={{ width: isCollapsed ? 76 : 264 }} transition={{ type: 'spring', stiffness: 320, damping: 34 }}
      className="shell card flex h-full flex-col overflow-hidden !rounded-[22px] p-3">
      {/* brand */}
      <div className={cn('flex items-center justify-between px-1.5 pb-3 pt-1', isCollapsed && 'flex-col gap-3')}>
        <NavLink to="/app" onClick={() => setMobileOpen(false)}>{isCollapsed ? <LogoMark /> : <Logo />}</NavLink>
        {isDesktop ? (
          <button onClick={() => setCollapsed(!collapsed)} className="grid size-8 place-items-center rounded-lg border hairline text-muted transition hover:text-ink" title="Toggle sidebar (⌘B)">
            {collapsed ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}
          </button>
        ) : <button onClick={() => setMobileOpen(false)} className="grid size-8 place-items-center rounded-lg text-muted"><X className="size-4" /></button>}
      </div>

      <div className="flex-1 overflow-y-auto overflow-x-hidden -mx-1 px-1">
        {/* spaces = branches */}
        {showSpaces && (
          <div className="mb-3">
            {!isCollapsed && <div className="label px-2 pb-2">{t('Branches')}</div>}
            <div className="space-y-1">
              {[{ id: 'all', name: 'All branches', city: `${clinics.length} locations`, color: 'cream' }, ...clinics].map((c) => {
                const active = clinicId === c.id
                const col = SPACE_COLORS[(c as { color?: string }).color ?? 'lime'] ?? '#D2F26B'
                return (
                  <button key={c.id} onClick={() => setClinicId(c.id)} title={c.name}
                    className={cn('relative flex w-full items-center gap-3 rounded-2xl p-1.5 text-left transition', active ? 'bg-[rgb(var(--line)/0.08)]' : 'hover:bg-[rgb(var(--line)/0.04)]')}>
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl text-[#15180f]" style={{ background: col }}>
                      {c.id === 'all' ? <Layers className="size-4" /> : <span className="text-[11px] font-semibold">{(c as { code?: string }).code ?? c.name.slice(0, 2)}</span>}
                    </span>
                    {!isCollapsed && <span className="min-w-0"><span className="block truncate text-[13px] font-medium">{c.name.replace(/^.*— /, '')}</span><span className="block truncate text-[11px] text-muted">{(c as { city?: string }).city}</span></span>}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {!isCollapsed && <div className="label px-2 pb-2 pt-1">{t('Menu')}</div>}
        <nav className="space-y-0.5">
          {items.map((i) => {
            const active = current?.to === i.to
            const count = i.badge ? badges[i.badge] : 0
            return (
              <NavLink key={i.to} to={i.to} end={i.to === '/app'} onClick={() => setMobileOpen(false)} title={isCollapsed ? t(i.label) : undefined}
                className={cn('group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] transition-colors', active ? 'text-ink' : 'text-ink-2 hover:text-ink', isCollapsed && 'justify-center px-0')}>
                {active && <motion.span layoutId="nav-active" className="absolute inset-0 rounded-xl bg-[rgb(var(--line)/0.08)] ring-1 ring-[rgb(var(--line)/0.06)]" transition={{ type: 'spring', stiffness: 420, damping: 36 }} />}
                <span className="relative [&>svg]:size-[18px]">{i.icon}{isCollapsed && count > 0 && <span className="absolute -right-1.5 -top-1 size-2 rounded-full bg-accent" />}</span>
                {!isCollapsed && <>
                  <span className="relative flex-1">{t(i.label)}</span>
                  {active && i.to === '/app' && <span className="relative size-1.5 rounded-full bg-accent" />}
                  {count > 0 && <span className="relative rounded-full bg-[rgb(var(--line)/0.1)] px-1.5 text-[11px] font-medium num">{count}</span>}
                </>}
              </NavLink>
            )
          })}
        </nav>
      </div>

      <div className="mt-2 space-y-0.5 border-t hairline pt-2">
        {(can('settings.manage') || can('staff.manage') || can('masters.manage')) && (
          <NavLink to="/app/settings" onClick={() => setMobileOpen(false)} className={({ isActive }) => cn('flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] text-ink-2 hover:text-ink', (isActive || loc.pathname.startsWith('/app/settings')) && 'bg-[rgb(var(--line)/0.08)] text-ink', isCollapsed && 'justify-center px-0')}>
            <Settings className="size-[18px]" />{!isCollapsed && t('Settings')}
          </NavLink>
        )}
        <a href="mailto:support@dentosys.in" className={cn('flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] text-ink-2 hover:text-ink', isCollapsed && 'justify-center px-0')}><CircleHelp className="size-[18px]" />{!isCollapsed && t('Help')}</a>
        <div className={cn('flex items-center gap-3 rounded-xl px-3 py-2 text-[13.5px] text-ink-2', isCollapsed && 'justify-center px-0')}>
          {isCollapsed
            ? <button onClick={() => setMode(resolved === 'dark' ? 'light' : 'dark')}>{resolved === 'dark' ? <Moon className="size-[18px]" /> : <Sun className="size-[18px]" />}</button>
            : <><Sun className="size-[18px]" /><span className="flex-1">{t('Dark mode')}</span><Toggle size="sm" label="Dark mode" checked={resolved === 'dark'} onChange={(v) => setMode(v ? 'dark' : 'light')} /></>}
        </div>
        <Menu align="left" className="pt-1" trigger={
          <button className={cn('flex w-full items-center gap-3 rounded-2xl border hairline p-2 text-left transition hover:bg-[rgb(var(--line)/0.04)]', isCollapsed && 'justify-center border-0 p-1')}>
            <Avatar name={displayName} size={34} color={membership?.color} />
            {!isCollapsed && <><span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-medium">{displayName}</span><span className="block truncate text-[11px] text-muted">{membership?.title ?? role?.name}</span></span><ChevronDown className="size-4 text-muted" /></>}
          </button>
        } items={[
          { label: t('My profile'), icon: <User />, onClick: () => nav('/app/profile') },
          { label: t('Change password'), icon: <KeyRound />, onClick: () => nav('/app/profile') },
          { label: lang === 'hi' ? t('Switch to English') : 'हिन्दी में देखें', icon: <Languages />, onClick: () => setLang(lang === 'hi' ? 'en' : 'hi') },
          { label: t('Public booking page'), icon: <ExternalLink />, onClick: () => window.open(`/book/${org?.slug}`, '_blank'), hidden: !has('online_booking') },
          'divider',
          { label: t('Sign out'), icon: <LogOut />, danger: true, onClick: () => void signOut().then(() => nav('/app/login')) },
        ]} />
      </div>
    </motion.aside>
  )

  return (
    <>
    <WriteProgress />
    <ImpersonationBar />
    <div className="flex min-h-dvh gap-3 p-0 pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] lg:p-3">
      <div className="app-backdrop" />
      {/* desktop sidebar */}
      {isDesktop && <div className="sticky top-3 h-[calc(100dvh-24px)] shrink-0">{sidebar}</div>}
      {/* mobile sidebar */}
      <AnimatePresence>
        {!isDesktop && mobileOpen && (
          <div className="fixed inset-0 z-40">
            <motion.div className="absolute inset-0 bg-black/50 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMobileOpen(false)} />
            <motion.div className="absolute bottom-2 left-[max(0.5rem,env(safe-area-inset-left))] top-[max(0.5rem,env(safe-area-inset-top))] w-[280px]" initial={{ x: -300 }} animate={{ x: 0 }} exit={{ x: -300 }} transition={{ type: 'spring', stiffness: 340, damping: 34 }}>{sidebar}</motion.div>
          </div>
        )}
      </AnimatePresence>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* top bar */}
        <header className="no-print sticky top-0 z-30 flex items-center gap-2 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:gap-3 lg:static lg:px-2 lg:pt-1 backdrop-blur-xl lg:backdrop-blur-none bg-bg/70 lg:bg-transparent">
          {!isDesktop && <button onClick={() => setMobileOpen(true)} aria-label="Open menu" className="grid size-11 shrink-0 place-items-center rounded-xl glass md:size-10"><MenuIcon className="size-5" /></button>}
          <ClinicPill orgName={org?.name ?? ''} branch={currentClinic} branches={clinics} roleName={role?.name} canSwitch={clinics.length > 1} onSwitch={setClinicId} />
          <span className="hidden truncate text-sm text-muted xl:inline">/ {crumbs}</span>
          <div className="flex-1" />
          <button onClick={() => setPalette(true)} className="glass hidden h-10 w-44 shrink items-center gap-2.5 rounded-full px-4 text-sm text-muted transition hover:text-ink md:flex lg:w-64">
            <Search className="size-4 shrink-0" /><span className="min-w-0 flex-1 truncate whitespace-nowrap text-left">Search patients, pages…</span><span className="hidden lg:inline"><Kbd>⌘K</Kbd></span>
          </button>
          <button onClick={() => setPalette(true)} aria-label="Search" className="glass grid size-11 shrink-0 place-items-center rounded-full md:hidden"><Search className="size-4" /></button>
          <Menu trigger={<Button variant="primary" icon={<Plus className="size-4" />} aria-label="New" className="h-10 max-sm:w-10 max-sm:justify-center max-sm:!px-0"><span className="max-sm:hidden">New</span></Button>} items={[
            { label: 'Appointment', icon: <CalendarPlus />, onClick: () => setQuick('appointment'), hidden: !can('appointments.manage') },
            { label: 'Patient', icon: <UserPlus />, onClick: () => setQuick('patient'), hidden: !can('patients.edit') },
            { label: 'Invoice', icon: <ReceiptIndianRupee />, onClick: () => nav('/app/billing/new'), hidden: !can('billing.manage') },
            { label: 'Expense', icon: <Wallet />, onClick: () => nav('/app/expenses?new=1'), hidden: !has('expenses') || !can('expenses.manage') },
          ]} />
          <AskAIButton />
          <NotificationsBell onOpen={(to) => nav(to)} />
          <button onClick={() => nav('/app/profile')} className="hidden sm:block" title={displayName}><Avatar name={displayName} size={40} color={membership?.color} /></button>
        </header>

        <main className="min-w-0 flex-1 px-4 pb-24 pt-2 lg:px-2 lg:pb-6">
          <AnimatePresence mode="wait">
            <motion.div key={loc.pathname.split('/').slice(0, 3).join('/')} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}>
              <Outlet context={{ openQuick: setQuick }} />
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* mobile bottom bar */}
      {!isDesktop && <MobileTabBar items={items.slice(0, 4)} onMore={() => setMobileOpen(true)} />}

      <CommandPalette open={palette} onClose={() => setPalette(false)} onQuick={(k) => { setPalette(false); setQuick(k) }} />
      <QuickCreate kind={quick} onClose={() => setQuick(null)} />
    </div>
    </>
  )
}

/** Always-visible indicator of which clinic (organisation › branch) you are working in, and as which role. */
function ClinicPill({ orgName, branch, branches, roleName, canSwitch, onSwitch }: {
  orgName: string; branch?: { id: string; name: string; code?: string; color?: string; city?: string }; branches: { id: string; name: string; code?: string; color?: string; city?: string }[]
  roleName?: string; canSwitch: boolean; onSwitch: (id: string) => void
}) {
  const col = SPACE_COLORS[branch?.color ?? 'cream'] ?? '#E9D8A6'
  const pill = (
    <span className="glass flex h-10 min-w-0 items-center gap-2 rounded-full py-1 pl-1 pr-3 text-sm">
      <span className="grid size-8 shrink-0 place-items-center rounded-full text-[11px] font-semibold text-[#15180f]" style={{ background: col }}>{branch?.code ?? <Layers className="size-3.5" />}</span>
      <span className="hidden min-w-0 leading-tight sm:block">
        <span className="block max-w-[220px] truncate text-[13px] font-medium">{orgName}</span>
        <span className="block max-w-[220px] truncate text-[11px] text-muted">{branch ? branch.name.replace(/^.*— /, '') : 'All branches'}{roleName ? ` · ${roleName}` : ''}</span>
      </span>
      <span className="text-[12px] font-medium sm:hidden">{branch?.code ?? 'All'}</span>
      {canSwitch && <ChevronDown className="size-3.5 shrink-0 text-muted" />}
    </span>
  )
  if (!canSwitch) return pill
  return (
    <Menu align="left" trigger={<button aria-label="Switch branch">{pill}</button>} items={[
      { label: <span className="flex items-center gap-2"><Layers className="size-4" />All branches</span>, onClick: () => onSwitch('all') },
      ...branches.map((b) => ({ label: <span className="flex items-center gap-2"><span className="size-2.5 rounded-full" style={{ background: SPACE_COLORS[b.color ?? 'lime'] }} />{b.name}</span>, onClick: () => onSwitch(b.id) })),
    ]} />
  )
}

function MobileTabBar({ items, onMore }: { items: NavItem[]; onMore: () => void }) {
  const loc = useLocation()
  const { t } = useT()
  return (
    <nav className="no-print fixed inset-x-3 bottom-3 z-30 border hairline bg-surface/95 shadow-2xl backdrop-blur-xl flex items-center justify-around rounded-2xl px-2 py-1.5" style={{ paddingBottom: 'max(6px, env(safe-area-inset-bottom))' }}>
      {items.map((i) => {
        const active = i.to === '/app' ? loc.pathname === '/app' : loc.pathname.startsWith(i.to)
        return (
          <NavLink key={i.to} to={i.to} className="relative flex flex-1 flex-col items-center gap-0.5 py-1.5 text-[11px]">
            {active && <motion.span layoutId="tab-active" className="absolute inset-0 rounded-xl bg-accent/15" />}
            <span className={cn('relative [&>svg]:size-5', active ? 'text-accent-text' : 'text-muted')}>{i.icon}</span>
            <span className={cn('relative truncate', active ? 'text-ink' : 'text-muted')}>{t(i.label)}</span>
          </NavLink>
        )
      })}
      <button onClick={onMore} className="flex flex-1 flex-col items-center gap-0.5 py-1.5 text-[11px] text-muted"><MenuIcon className="size-5" />{t('More')}</button>
    </nav>
  )
}

function NotificationsBell({ onOpen }: { onOpen: (to: string) => void }) {
  const { has, membership } = useTenant()
  const today = startOfDay(new Date()).toISOString()
  const req = useList('appointments', { filters: [{ column: 'status', op: 'eq', value: 'requested' }], order: [{ column: 'created_at', ascending: false }], limit: 5 }, { scope: 'clinic', enabled: has('appointments') })
  const checkin = useList('appointments', { filters: [{ column: 'status', op: 'eq', value: 'checked_in' }, { column: 'starts_at', op: 'gte', value: today }] }, { scope: 'clinic' })
  const low = useList('inventory_items', {}, { scope: 'clinic', enabled: has('inventory') })
  const notes = useList('notifications', { filters: [{ column: 'read_at', op: 'is', value: null }], order: [{ column: 'created_at', ascending: false }], limit: 12 })
  const mine = notes.rows.filter((n) => !n.member_id || n.member_id === membership?.id)
  const seen = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (notes.loading) return
    if (!seen.current) { seen.current = new Set(mine.map((n) => n.id)); return }
    for (const n of mine) if (!seen.current.has(n.id)) {
      seen.current.add(n.id)
      if (Date.now() - new Date(n.created_at ?? Date.now()).getTime() < 10 * 60_000) toast(n.title, { description: n.body, icon: n.kind === 'confirmed' ? <CheckCircle2 className="size-4 text-mint" /> : n.kind === 'cancelled' ? <XCircle className="size-4 text-rose" /> : <Bell className="size-4" />, action: n.link ? { label: 'Open', onClick: () => onOpen(n.link!) } : undefined })
    }
  }, [mine, notes.loading, onOpen])
  const read = (ids: string[]) => Promise.all(ids.map((id) => db.table('notifications').update(id, { read_at: new Date().toISOString() }))).catch(() => undefined)
  const lowCount = low.rows.filter((i) => i.stock <= i.reorder_level).length
  const items: { text: ReactNode; to: string; id?: string }[] = [
    ...mine.map((n) => ({ id: n.id, to: n.link ?? '/app', text: <span className="block"><b>{n.title}</b>{n.body && <span className="block max-w-[260px] whitespace-normal text-xs text-muted">{n.body}</span>}</span> })),
    ...(req.count ? [{ text: <><b>{req.count}</b> online booking request{req.count > 1 ? 's' : ''} to approve</>, to: '/app/calendar?view=requests' }] : []),
    ...(checkin.count ? [{ text: <><b>{checkin.count}</b> patient{checkin.count > 1 ? 's' : ''} waiting in reception</>, to: '/app/queue' }] : []),
    ...(lowCount ? [{ text: <><b>{lowCount}</b> inventory item{lowCount > 1 ? 's are' : ' is'} low on stock</>, to: '/app/inventory' }] : []),
  ]
  return (
    <Menu trigger={
      <button className="glass relative grid size-11 place-items-center rounded-full md:size-10" aria-label={`Notifications (${items.length})`}>
        <Bell className="size-[18px]" />
        {items.length > 0 && <motion.span key={items.length} initial={{ scale: 0 }} animate={{ scale: 1 }} className="absolute -right-0.5 -top-0.5 grid size-[18px] place-items-center rounded-full bg-clay text-[11px] font-semibold text-[#2a1208]">{items.length > 9 ? '9+' : items.length}</motion.span>}
      </button>
    } items={items.length ? [
      ...items.map((i) => ({ label: <span className="text-[13px]">{i.text}</span>, onClick: () => { if (i.id) void read([i.id]); onOpen(i.to) } })),
      ...(mine.length ? ['divider' as const, { label: <span className="text-xs text-muted">Mark all as read</span>, onClick: () => void read(mine.map((n) => n.id)) }] : []),
    ] : [{ label: <span className="text-muted">You're all caught up</span>, onClick: () => {} }]} />
  )
}

