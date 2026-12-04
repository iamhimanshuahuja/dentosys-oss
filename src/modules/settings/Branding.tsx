import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Check, Monitor, Moon, Sun } from 'lucide-react'
import { toast } from 'sonner'
import { useTenant } from '@/app/tenant'
import { ACCENTS, useTheme } from '@/app/theme'
import { PALETTES, paletteByKey, type Palette } from '@/app/palettes'
import type { AccentKey } from '@/data/types'
import { cn } from '@/lib/utils'
import { Button, Card, CardHeader, PageHeader } from '@/components/ui/core'
import { Logo, LogoMark } from '@/components/ui/Logo'
import { BarChart } from '@/components/ui/charts'

export default function Branding() {
  const { org, updateOrg } = useTenant()
  const { mode, setMode, accent, previewAccent, palette, setPalette, previewPalette } = useTheme()
  const pickPalette = (k: string) => { previewPalette(null); setPalette(k); toast.success(k === 'classic' ? 'Classic theme on this device' : `${paletteByKey[k]?.name} theme on this device`) }
  const saveAccent = async (a: AccentKey) => { previewAccent(null); await updateOrg({ settings: { ...org!.settings, brand: { ...org!.settings.brand, accent: a } } }); toast.success(`${ACCENTS[a].label} applied for everyone in ${org?.name}`) }
  return (
    <div>
      <PageHeader title="Branding & theme" subtitle="Accent colour applies to your whole team, invoices and booking page. Theme and dark/light are per device." />
      <Card className="mb-3 pb-5" data-themes>
        <CardHeader title="Theme" subtitle="60-30-10 colours: 60% page, 30% sidebar and text, 10% buttons and highlights. Hover to preview, click to use on this device." />
        <div className="grid grid-cols-2 gap-3 px-5 pt-4 sm:grid-cols-4">
          <ThemeCard label="Classic" sub="Clinic accent with dark or light" active={palette === 'classic'} onPick={() => pickPalette('classic')} onHover={(on) => previewPalette(on ? 'classic' : null)}
            swatch={{ main: resolved(mode) === 'dark' ? '#0E1110' : '#F3F4EF', second: resolved(mode) === 'dark' ? '#1E2220' : '#FFFFFF', detail: `rgb(${ACCENTS[org?.settings.brand.accent ?? 'lime']?.rgb ?? ACCENTS.lime.rgb})` }} />
          {PALETTES.map((p) => <ThemeCard key={p.key} label={p.name} sub={p.note} active={palette === p.key} swatch={p} onPick={() => pickPalette(p.key)} onHover={(on) => previewPalette(on ? p.key : null)} />)}
        </div>
      </Card>
      <div className="grid gap-3 xl:grid-cols-[1fr_1fr]">
        <div className="space-y-3">
          <Card className="pb-5">
            <CardHeader title="Accent colour" subtitle="Hover to preview, click to apply" />
            <div className="grid grid-cols-3 gap-3 px-5 pt-4 sm:grid-cols-6">
              {(Object.keys(ACCENTS) as AccentKey[]).map((k) => (
                <motion.button key={k} whileHover={{ y: -3 }} whileTap={{ scale: 0.95 }} onMouseEnter={() => previewAccent(k)} onMouseLeave={() => previewAccent(null)} onClick={() => void saveAccent(k)}
                  className={cn('flex flex-col items-center gap-2 rounded-2xl border p-3 transition', accent === k ? 'border-transparent ring-2 ring-[rgb(var(--ink))]' : 'hairline')}>
                  <span className="grid size-10 place-items-center rounded-xl" style={{ background: `rgb(${ACCENTS[k].rgb})` }}>{org?.settings.brand.accent === k && <Check className="size-4 text-black" />}</span>
                  <span className="text-xs">{ACCENTS[k].label}</span>
                </motion.button>
              ))}
            </div>
          </Card>
          <Card className="pb-5">
            <CardHeader title="Appearance" subtitle={palette === 'classic' ? 'Your device only' : 'Set by your theme. Pick Classic above to choose dark or light.'} />
            <div className="grid grid-cols-3 gap-3 px-5 pt-4">
              {([['dark', 'Dark', <Moon key="d" className="size-5" />], ['light', 'Light', <Sun key="l" className="size-5" />], ['system', 'System', <Monitor key="s" className="size-5" />]] as const).map(([k, l, icon]) => (
                <button key={k} disabled={palette !== 'classic'} onClick={() => setMode(k)} className={cn('flex disabled:opacity-40 flex-col items-center gap-2 rounded-2xl border p-4 transition', mode === k ? 'border-transparent bg-accent text-accent-ink' : 'hairline text-ink-2')}>{icon}<span className="text-sm">{l}</span></button>
              ))}
            </div>
          </Card>
          <Card className="flex items-center gap-4 p-5"><LogoMark size={56} /><div className="flex-1"><div className="font-medium">Logo</div><div className="text-sm text-muted">Your logo appears on invoices, prescriptions, WhatsApp links and the booking page.</div></div><Link to="/app/settings/print"><Button size="sm" variant="outline">Upload logo</Button></Link></Card>
        </div>
        <Card tint="olive" className="p-6">
          <div className="label !text-ink-2">Live preview</div>
          <div className="mt-4 flex items-center justify-between"><Logo /><Button size="sm" variant="primary">+ New</Button></div>
          <div className="mt-6 text-2xl font-medium"><span className="accent-underline">Good morning, {org?.name.split(' ')[0]}</span></div>
          <div className="mt-5 grid grid-cols-2 gap-3"><Card tint="blue" className="p-4"><div className="text-xs">Collected</div><div className="text-xl font-medium">₹6.2L</div></Card><Card tint="clay" className="p-4"><div className="text-xs">Dues</div><div className="text-xl font-medium">₹48K</div></Card></div>
          <Card className="mt-3 p-4"><BarChart height={110} data={['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A'].map((l, i) => ({ label: l, value: [5, 7, 6, 8, 7, 9, 8, 11][i], highlight: i === 7 }))} target={9} /></Card>
        </Card>
      </div>
    </div>
  )
}

const resolved = (m: string) => (m === 'system' ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : m)

/** A theme as a tiny app: 60% page, 30% sidebar, 10% button and highlight. */
function ThemeCard({ label, sub, active, swatch, onPick, onHover }: { label: string; sub?: string; active: boolean; swatch: Pick<Palette, 'main' | 'second' | 'detail'>; onPick: () => void; onHover: (on: boolean) => void }) {
  return (
    <button type="button" onClick={onPick} onMouseEnter={() => onHover(true)} onMouseLeave={() => onHover(false)} aria-pressed={active}
      className={cn('min-w-0 rounded-2xl border p-2 text-left transition hover:-translate-y-0.5', active ? 'border-transparent ring-2 ring-[rgb(var(--ink))]' : 'hairline')}>
      <div className="flex h-20 overflow-hidden rounded-xl border hairline" style={{ background: swatch.main }}>
        <div className="flex w-[30%] flex-col gap-1.5 p-2" style={{ background: swatch.second }}>{[0, 1, 2].map((i) => <span key={i} className="h-1.5 rounded-full opacity-50" style={{ background: swatch.main }} />)}</div>
        <div className="flex flex-1 flex-col justify-between p-2">
          <span className="h-2 w-3/4 rounded-full opacity-30" style={{ background: swatch.second }} />
          <span className="h-2 w-1/2 rounded-full opacity-20" style={{ background: swatch.second }} />
          <span className="h-4 w-12 self-end rounded-full" style={{ background: swatch.detail }} />
        </div>
      </div>
      <div className="mt-2 flex items-center gap-1.5 px-1"><span className="min-w-0 flex-1 truncate text-sm font-medium">{label}</span>{active && <Check className="size-4 shrink-0 text-accent-text" />}</div>
      {sub && <div className="truncate px-1 text-[11px] text-muted">{sub}</div>}
      <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full px-1"><span className="w-[60%]" style={{ background: swatch.main }} /><span className="w-[30%]" style={{ background: swatch.second }} /><span className="w-[10%]" style={{ background: swatch.detail }} /></div>
    </button>
  )
}
