# Design system

Inspired by the reference CRM: a dark, calm canvas with frosted-glass cards, one confident lime accent and soft tinted KPI cards.

## Logo
A rounded-square mark in the accent colour, containing a tooth silhouette with a small four-point "spark" (clean + smart).
The wordmark is **Dento** (semibold) + **sys** (light), with an optional `CLINIC OS` tag. Source: `src/components/ui/Logo.tsx`,
`public/favicon.svg`.

## Colour tokens (`src/styles/index.css`)
| Token | Dark | Use |
|---|---|---|
| `--bg` | `#0E1110` | canvas, with ambient accent/sky/clay glows |
| `--surface` | `#1E2220` @ 55% + blur | glass cards |
| `--accent` | `#D2F26B` lime | primary actions, current month, active state |
| `--sky` | `#8DB0E3` | data series |
| tint-blue / olive / clay | `#3E4C5E` / `#505E36` / `#68463D` | KPI cards |
| mint / rose / cream / violet | `#7FE3C3` / `#F4848C` / `#E9D8A6` / `#B9A3F7` | statuses and conditions |

Accent presets (per organisation): **Lime**, Mint, Sky, Coral, Violet, Cream. Light mode deepens the semantic colours for contrast.

## Type
**Outfit** (variable) for UI, **JetBrains Mono** for codes and IDs. Headings use an accent underline (`.accent-underline`).

## Motion (Framer Motion)
- Page transitions (fade + 10px rise), staggered card entrance, spring hover-lift on cards
- Sidebar width spring and a shared `layoutId` active pill (nav, tabs, settings)
- Count-up numbers, bars growing from zero, donut sweep, sparkline draw
- Queue cards animate between columns (`layout`), drawers and modals use springs
- `prefers-reduced-motion` is respected everywhere
