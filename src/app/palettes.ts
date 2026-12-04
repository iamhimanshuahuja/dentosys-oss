/* Colour themes on the 60-30-10 rule: 60% main colour (page and cards), 30% second colour (sidebar, text, tinted cards),
   10% detail colour (buttons, highlights, active marks). Each theme is three hex colours; every app token is derived from
   them here, so a new theme is one line. Chosen per device in Settings → Branding & theme. "Classic" keeps the clinic
   accent with dark/light mode. Invoices, prints and the booking page keep the clinic accent whatever the theme. */

export interface Palette { key: string; name: string; main: string; second: string; detail: string; note?: string }

export const PALETTES: Palette[] = [
  { key: 'oat-forest', name: 'Oat & Forest', main: '#EEE5D4', second: '#1D4A35', detail: '#F2462E', note: 'Oat milk, forest green, tomato red' },
  { key: 'navy-sun', name: 'Midnight Sun', main: '#131D38', second: '#ADC7E9', detail: '#FFC20D', note: 'Midnight navy, powder blue, sunflower' },
  { key: 'blush-ink', name: 'Blush & Ink', main: '#F3C3C8', second: '#2A2A2F', detail: '#22E3A2', note: 'Blush pink, charcoal ink, fresh mint' },
  { key: 'ivory-teal', name: 'Clinic Calm', main: '#F6F3EC', second: '#0F4C5C', detail: '#FF7A59', note: 'Ivory, deep teal, coral' },
  { key: 'ocean', name: 'Ocean Breeze', main: '#EAF4F8', second: '#0B3954', detail: '#FF5A5F', note: 'Sea foam, ocean blue, coral red' },
  { key: 'lavender-plum', name: 'Lavender & Plum', main: '#ECE8F6', second: '#3B1F4A', detail: '#E9B949', note: 'Lavender mist, plum, gold' },
  { key: 'graphite-sand', name: 'Graphite & Sand', main: '#16181B', second: '#E6DCC8', detail: '#4FD1C5', note: 'Graphite, warm sand, aqua' },
]
export const paletteByKey = Object.fromEntries(PALETTES.map((p) => [p.key, p])) as Record<string, Palette>

type RGB = [number, number, number]
const hex = (h: string): RGB => { const n = parseInt(h.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255] }
const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => Math.round(a[i]! + (b[i]! - a[i]!) * t)) as RGB
const v = (c: RGB) => c.join(' ')
const lum = (c: RGB) => { const f = (x: number) => { const s = x / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }
const contrast = (a: RGB, b: RGB) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05) }
const W: RGB = [255, 255, 255]; const K: RGB = [0, 0, 0]
/** Move `c` toward black (on light) or white (on dark) until it reads on `bg` at `min` contrast. */
const readable = (c: RGB, bg: RGB, min: number) => { const to = lum(bg) > 0.4 ? K : W; let t = 0; let out = c; while (contrast(out, bg) < min && t < 1) { t += 0.05; out = mix(c, to, t) } return out }
const inkOn = (c: RGB) => (contrast(K, c) >= contrast(W, c) ? mix(K, c, 0.1) : mix(W, c, 0.06))

export const isDarkPalette = (p: Palette) => lum(hex(p.main)) < 0.2

/** CSS for a theme: page tokens on <html>, and the sidebar ("shell") painted in the second colour. */
export function paletteCss(p: Palette) {
  const m = hex(p.main), s = hex(p.second), d = hex(p.detail)
  const dark = isDarkPalette(p)
  const bg = m
  const surface = dark ? mix(m, W, 0.06) : mix(m, W, 0.55)
  const surface2 = dark ? mix(m, W, 0.1) : mix(m, W, 0.3)
  const ink = dark ? mix(s, W, 0.8) : contrast(s, m) >= 7 ? s : readable(s, m, 7)
  const t = {
    '--bg': v(bg), '--surface': v(surface), '--surface-2': v(surface2), '--ink': v(ink), '--ink-2': v(mix(ink, bg, 0.22)), '--muted': v(readable(mix(ink, bg, 0.5), bg, 3.2)),
    '--line': v(dark ? W : ink), '--line-a': dark ? '0.09' : '0.12', '--glass-a': dark ? '0.7' : '0.85',
    '--tint-blue': v(dark ? mix(s, m, 0.78) : mix(s, W, 0.8)), '--tint-olive': v(dark ? mix(d, m, 0.88) : mix(d, W, 0.82)), '--tint-clay': v(dark ? mix(mix(s, d, 0.5), m, 0.75) : mix(m, s, 0.1)), '--tint-plain': v(surface),
    '--accent': v(d), '--accent-ink': v(inkOn(d)), '--accent-text': v(readable(d, surface, 4.5)), '--bg-glow-1': v(d), '--bg-glow-2': v(s),
  }
  const shellInk = inkOn(s)
  const shell = {
    '--surface': v(s), '--surface-2': v(mix(s, shellInk, 0.08)), '--glass-a': '1', '--ink': v(shellInk), '--ink-2': v(mix(shellInk, s, 0.18)), '--muted': v(mix(shellInk, s, 0.4)),
    '--line': v(shellInk), '--line-a': '0.14', '--accent-text': v(readable(d, s, 3)),
    // Tailwind colour utilities read --color-*, which :root resolved with the page colours; re-resolve them for the sidebar
    ...Object.fromEntries(['surface', 'surface-2', 'ink', 'ink-2', 'muted', 'accent-text'].map((k) => [`--color-${k}`, `rgb(var(--${k}))`])), '--color-line': 'rgb(var(--line) / var(--line-a))',
  }
  const decl = (o: Record<string, string>) => Object.entries(o).map(([k, x]) => `${k}:${x}`).join(';')
  return `html[data-palette]{${decl(t)}}html[data-palette] .shell{${decl(shell)};color:rgb(var(--ink))}html[data-palette] body{background:rgb(var(--bg))}`
}
