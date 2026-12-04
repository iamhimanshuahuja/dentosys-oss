import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { AccentKey } from '@/data/types'
import { useTenant } from './tenant'
import { isDarkPalette, paletteByKey, paletteCss } from './palettes'

export const ACCENTS: Record<AccentKey, { rgb: string; ink: string; lightText: string; label: string }> = {
  lime:   { rgb: '210 242 107', ink: '22 26 14',  lightText: '92 122 16',  label: 'Lime' },
  mint:   { rgb: '127 227 195', ink: '10 36 28',  lightText: '20 128 98',  label: 'Mint' },
  sky:    { rgb: '141 176 227', ink: '12 22 40',  lightText: '44 94 170',  label: 'Sky' },
  coral:  { rgb: '245 158 134', ink: '48 16 8',   lightText: '186 74 44',  label: 'Coral' },
  violet: { rgb: '185 163 247', ink: '24 14 52',  lightText: '104 72 204', label: 'Violet' },
  cream:  { rgb: '233 216 166', ink: '40 32 10',  lightText: '138 108 30', label: 'Cream' },
}

type Mode = 'dark' | 'light' | 'system'
interface ThemeCtx {
  mode: Mode; resolved: 'dark' | 'light'; setMode: (m: Mode) => void; accent: AccentKey; previewAccent: (a: AccentKey | null) => void
  /** 60-30-10 colour theme for this device ('classic' = clinic accent + dark/light) */
  palette: string; setPalette: (k: string) => void; previewPalette: (k: string | null) => void
}
const Ctx = createContext<ThemeCtx>(null as unknown as ThemeCtx)

export function ThemeProvider({ children }: { children: ReactNode }) {
  const { org } = useTenant()
  const [mode, setModeState] = useState<Mode>(() => (localStorage.getItem('dentosys.theme') as Mode) || 'dark')
  const [preview, setPreview] = useState<AccentKey | null>(null)
  const [paletteKey, setPaletteKey] = useState<string>(() => { try { return localStorage.getItem('dentosys.palette') || 'classic' } catch { return 'classic' } })
  const [palPreview, setPalPreview] = useState<string | null>(null)
  const pal = paletteByKey[palPreview ?? paletteKey] ?? null
  const [sysDark, setSysDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(() => { const mq = window.matchMedia('(prefers-color-scheme: dark)'); const h = () => setSysDark(mq.matches); mq.addEventListener('change', h); return () => mq.removeEventListener('change', h) }, [])

  const resolved = pal ? (isDarkPalette(pal) ? 'dark' : 'light') : mode === 'system' ? (sysDark ? 'dark' : 'light') : mode
  const accent: AccentKey = preview ?? org?.settings?.brand?.accent ?? 'lime'

  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', resolved === 'dark')
    const a = ACCENTS[accent] ?? ACCENTS.lime
    if (pal) for (const k of ['--accent', '--accent-ink', '--bg-glow-1', '--accent-text']) root.style.removeProperty(k) // the theme's own colours win
    else {
      root.style.setProperty('--accent', a.rgb)
      root.style.setProperty('--accent-ink', a.ink)
      root.style.setProperty('--bg-glow-1', a.rgb)
      if (resolved === 'light') root.style.setProperty('--accent-text', a.lightText); else root.style.removeProperty('--accent-text')
    }
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', pal ? pal.main : resolved === 'dark' ? '#0e1110' : '#f3f4ef')
    // a colour theme overrides every token (page, cards, text, sidebar, accent) through one style tag
    let tag = document.getElementById('dentosys-palette')
    if (pal) {
      if (!tag) { tag = document.createElement('style'); tag.id = 'dentosys-palette'; document.head.appendChild(tag) }
      tag.textContent = paletteCss(pal); root.dataset.palette = pal.key
    } else { tag?.remove(); delete root.dataset.palette }
  }, [resolved, accent, pal])

  return (
    <Ctx.Provider value={{ mode, resolved, accent, setMode: (m) => { localStorage.setItem('dentosys.theme', m); setModeState(m) }, previewAccent: setPreview,
      palette: paletteKey, setPalette: (k) => { try { localStorage.setItem('dentosys.palette', k) } catch { /* private mode: this session only */ } setPaletteKey(k) }, previewPalette: setPalPreview }}>
      {children}
    </Ctx.Provider>
  )
}
export const useTheme = () => useContext(Ctx)
