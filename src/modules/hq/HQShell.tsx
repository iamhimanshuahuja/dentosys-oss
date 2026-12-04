import { NavLink, Navigate, Outlet, useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { KeyRound, LogOut } from 'lucide-react'
import { useSession } from '@/app/session'
import { useTenant } from '@/app/tenant'
import { HQ_NAV } from '@/config/navigation'
import { cn } from '@/lib/utils'
import { Logo } from '@/components/ui/Logo'
import { Button } from '@/components/ui/core'
import { Splash } from '@/App'

export default function HQShell() {
  const nav = useNavigate()
  const { session, loading, signOut } = useSession()
  const { ready, persona } = useTenant()
  if (loading || (session && !ready)) return <Splash />
  if (!session) return <Navigate to="/app/login" replace />
  if (persona !== 'superadmin') return <Navigate to="/app" replace />
  return (
    <div className="min-h-dvh p-3 sm:p-5">
      <div className="app-backdrop" />
      <header className="card mb-4 flex flex-wrap items-center gap-4 px-4 py-3">
        <Logo /><span className="rounded-full bg-violet/20 px-2.5 py-0.5 text-[11px] font-medium text-violet">HQ</span>
        <nav className="scroll-x order-last -mx-1 flex w-full gap-1 px-1 sm:order-none sm:mx-0 sm:w-auto sm:px-0">{HQ_NAV.map((i) => <NavLink key={i.to} to={i.to} end className={({ isActive }) => cn('relative flex items-center gap-2 rounded-full px-3 py-1.5 text-sm', isActive ? 'text-ink' : 'text-muted hover:text-ink')}>{({ isActive }) => <>{isActive && <motion.span layoutId="hq-nav" className="absolute inset-0 rounded-full bg-[rgb(var(--line)/0.08)]" />}<span className="relative [&>svg]:size-4">{i.icon}</span><span className="relative">{i.label}</span></>}</NavLink>)}</nav>
        <Button className="ml-auto" size="sm" variant="ghost" icon={<KeyRound className="size-4" />} onClick={() => nav('/hq/account')}>My account</Button>
        <Button size="sm" variant="ghost" icon={<LogOut className="size-4" />} onClick={() => void signOut().then(() => nav('/app/login'))}>Sign out</Button>
      </header>
      <main className="mx-auto max-w-7xl"><Outlet /></main>
    </div>
  )
}
