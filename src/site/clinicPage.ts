/* Public clinic website: dentosys.in/clinic/<slug> (and /clinic/<slug>/<branch> when a clinic has several branches).
   One pure function turns the `clinic_site` data (migration 0031) into a complete HTML page that Google can read without
   JavaScript: title and description, canonical link, Open Graph, schema.org Dentist + FAQ + breadcrumbs, timings, map,
   doctors, services, photos and areas served. Used by the Netlify Edge Function `clinic-page` (server-rendered), by the
   SPA route of the same path (demo and fallback) and by Settings → Clinic website (live preview of a draft).
   Keep this file free of imports: the Edge Function (Deno) imports it directly. */

export interface SiteClinic { id: string; slug: string; name: string; city?: string | null; address?: string | null; locality?: string | null; pincode?: string | null; state?: string | null; map_url?: string | null; phone?: string | null; email?: string | null; working_hours?: Record<string, { open: boolean; from: string; to: string }> | null }
export interface SiteDoctor { name: string; title?: string | null; specialization?: string | null; qualifications?: string | null; visiting?: boolean | null; clinic_ids?: string[] | null }
export interface SiteConfig {
  headline?: string; about?: string; services?: string[]; areas?: string[]; languages?: string[]; established?: number | string; fee_from?: number | string
  emergency?: boolean; gmb_url?: string; instagram?: string; facebook?: string; youtube?: string; faq?: string; photos?: string[]
}
export interface ClinicSite {
  org: { name: string; slug: string; logo_url?: string | null; accent?: string | null }
  site: SiteConfig | null; clinics: SiteClinic[]; doctors: SiteDoctor[]
  booking?: boolean; privacy?: boolean; review_url?: string | null; updated_at?: string | null
}
export type SiteResult = { status: 200; html: string; canonical: string } | { status: 301; location: string } | { status: 404; html: string }

export const DEFAULT_SERVICES = ['Root canal treatment', 'Dental implants', 'Braces and clear aligners', 'Teeth cleaning and scaling', 'Tooth-coloured fillings', 'Crowns and bridges', 'Tooth extraction and wisdom teeth', 'Teeth whitening', 'Kids dentistry', 'Dentures']

const ACCENT: Record<string, [string, string, string]> = { // [button rgb, ink on button, text accent on white]
  lime: ['210 242 107', '22 26 14', '76 104 8'], mint: ['127 227 195', '10 36 28', '16 112 86'], sky: ['141 176 227', '12 22 40', '40 86 160'],
  coral: ['245 158 134', '48 16 8', '170 66 38'], violet: ['185 163 247', '24 14 52', '96 64 196'], cream: ['233 216 166', '40 32 10', '122 94 24'],
}
const DAYS = [['mon', 'Monday', 'Mon'], ['tue', 'Tuesday', 'Tue'], ['wed', 'Wednesday', 'Wed'], ['thu', 'Thursday', 'Thu'], ['fri', 'Friday', 'Fri'], ['sat', 'Saturday', 'Sat'], ['sun', 'Sunday', 'Sun']] as const

const e = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
const clean = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim()
const safeUrl = (u?: string | null) => { const s = clean(u); return /^https:\/\/[^\s"'<>]+$/i.test(s) || /^http:\/\/[^\s"'<>]+$/i.test(s) ? s : '' }
const list = (v: unknown) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[\n,]/) : []).map(clean).filter(Boolean) as string[]
const cut = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).replace(/[\s,.;:–-]+\S*$/, '')}…`)
const digits = (p?: string | null) => String(p ?? '').replace(/\D/g, '')
const tel = (p?: string | null) => { const d = digits(p); return d.length === 10 ? `+91${d}` : d ? `+${d}` : '' }
const fmtPhone = (p?: string | null) => { const t = tel(p); const m = t.match(/^\+91(\d{5})(\d{5})$/); return m ? `+91 ${m[1]} ${m[2]}` : clean(p) }
const isMobile = (p?: string | null) => /^\+91[6-9]\d{9}$/.test(tel(p))
const t12 = (hm: string) => { const [h, m] = hm.split(':').map(Number); const ap = h >= 12 ? 'PM' : 'AM'; const hh = h % 12 || 12; return m ? `${hh}:${String(m).padStart(2, '0')} ${ap}` : `${hh} ${ap}` }
const jsonLd = (o: unknown) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`
/** "Demo Dental — Lajpat Nagar" under the clinic "Demo Dental Care" → "Lajpat Nagar" */
const shortBranch = (org: string, b: string) => { const first = org.split(/\s+/)[0]!.toLowerCase(); const m = b.match(/^(.*?)\s*[—–-]\s*(.+)$/); return m && (org.toLowerCase().startsWith(m[1]!.toLowerCase()) || m[1]!.toLowerCase().startsWith(first)) ? m[2]! : b }
const docLine = (x: SiteDoctor) => { const q = clean(x.qualifications); const sp = clean(x.specialization || x.title); return [q, sp && !q.toLowerCase().includes(sp.toLowerCase()) ? sp : ''].filter(Boolean).join(' · ') || 'Dentist' }
const initials = (s: string) => s.replace(/^(dr\.?\s+)/i, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('')

/** Same as SQL app.slugify: "Sunrise — MG Road" → "sunrise-mg-road" */
export const slugify = (s?: string | null) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'branch'

/** Coordinates from a Google Maps link (…/@28.42,77.10,17z or ?q=28.42,77.10 or !3d28.42!4d77.10). */
export function mapCoords(u?: string | null): [number, number] | null {
  const s = String(u ?? '')
  const m = s.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/) ?? s.match(/@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/) ?? s.match(/[?&](?:q|ll|query|destination)=(-?\d{1,2}\.\d+)(?:,|%2C)\s*(-?\d{1,3}\.\d+)/i)
  return m ? [Number(m[1]), Number(m[2])] : null
}
export const branchArea = (c: SiteClinic) => [clean(c.locality), clean(c.city)].filter(Boolean).filter((x, i, a) => a.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i).join(', ')
const fullAddress = (c: SiteClinic) => {
  const a = clean(c.address); const extra = [c.locality, c.city, c.state].map(clean).filter((x) => x && !a.toLowerCase().includes(x.toLowerCase()))
  const pin = clean(c.pincode); return [a, ...extra].filter(Boolean).join(', ') + (pin && !a.includes(pin) ? ` ${pin}` : '')
}
const dirUrl = (org: string, c: SiteClinic) => safeUrl(c.map_url) || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${org}, ${fullAddress(c)}`)}`
const embedUrl = (org: string, c: SiteClinic) => { const g = mapCoords(c.map_url); return `https://maps.google.com/maps?q=${g ? `${g[0]},${g[1]}` : encodeURIComponent(`${org}, ${fullAddress(c)}`)}&z=16&output=embed` }

/** Days grouped by the same hours: "Mon–Sat 10 AM–8 PM", "Sun Closed". */
function hoursRows(wh: SiteClinic['working_hours']) {
  const rows: { days: string; long: string; hours: string; keys: string[] }[] = []
  for (const [k, long, short] of DAYS) {
    const d = wh?.[k]; const hours = d?.open && d.from && d.to ? `${t12(d.from)} – ${t12(d.to)}` : 'Closed'
    const last = rows[rows.length - 1]
    if (last && last.hours === hours) { last.keys.push(k); last.days = `${last.days.split('–')[0]}–${short}`; last.long = `${last.long.split(' to ')[0]} to ${long}` } else rows.push({ days: short, long, hours, keys: [k] })
  }
  return rows
}
function openingSpec(wh: SiteClinic['working_hours']) {
  const out: { '@type': string; dayOfWeek: string[]; opens: string; closes: string }[] = []
  for (const [k, long] of DAYS) {
    const d = wh?.[k]; if (!d?.open || !d.from || !d.to) continue
    const same = out.find((o) => o.opens === d.from && o.closes === d.to)
    if (same) same.dayOfWeek.push(long); else out.push({ '@type': 'OpeningHoursSpecification', dayOfWeek: [long], opens: d.from, closes: d.to })
  }
  return out
}

/** "Question?\nAnswer…" blocks separated by a blank line. */
export function parseFaq(s?: string | null) {
  return String(s ?? '').split(/\n\s*\n/).map((b) => { const [q, ...a] = b.trim().split('\n'); return { q: clean(q), a: clean(a.join(' ')) } }).filter((x) => x.q && x.a).slice(0, 12)
}

function autoFaq(d: ClinicSite, c: SiteClinic | null, services: string[], cfg: SiteConfig) {
  const name = d.org.name; const out: { q: string; a: string }[] = []
  if (c) {
    const area = branchArea(c); const rows = hoursRows(c.working_hours)
    if (fullAddress(c)) out.push({ q: `Where is ${name}${area ? ` in ${area}` : ''}?`, a: `We are at ${fullAddress(c)}.${c.phone ? ` Call ${fmtPhone(c.phone)} for directions.` : ''}` })
    if (rows.length) out.push({ q: `What are the clinic timings?`, a: `${rows.map((r) => `${r.long}: ${r.hours === 'Closed' ? 'closed' : r.hours}`).join('. ')}.` })
    const sun = c.working_hours?.sun; if (sun) out.push({ q: `Is the clinic open on Sunday?`, a: sun.open ? `Yes, on Sunday we are open ${t12(sun.from)} – ${t12(sun.to)}.` : `No, the clinic is closed on Sunday.${d.booking ? ' You can still book a visit online for another day.' : ''}` })
  }
  if (d.booking) out.push({ q: 'How do I book an appointment?', a: `Book online in under a minute from this page${c?.phone ? `, or call ${fmtPhone(c.phone)}` : ''}. You get a confirmation on WhatsApp.` })
  if (cfg.emergency) out.push({ q: 'Do you see dental emergencies?', a: `Yes. For severe tooth pain, swelling, a broken tooth or bleeding, call us${c?.phone ? ` on ${fmtPhone(c.phone)}` : ''} and we will see you as early as we can.` })
  if (Number(cfg.fee_from) > 0) out.push({ q: 'How much is a consultation?', a: `Consultation starts at ₹${Number(cfg.fee_from).toLocaleString('en-IN')}. The dentist explains the treatment plan and its cost before starting any work.` })
  if (services.length) out.push({ q: 'Which treatments do you offer?', a: `${services.slice(0, 8).join(', ')}${services.length > 8 ? ' and more' : ''}.` })
  const langs = list(cfg.languages); if (langs.length > 1) out.push({ q: 'Which languages do the doctors speak?', a: `${langs.slice(0, -1).join(', ')} and ${langs[langs.length - 1]}.` })
  return out
}

function css(accent: string) {
  const [bg, ink, txt] = ACCENT[accent] ?? ACCENT.lime!
  return `:root{--a:rgb(${bg});--ai:rgb(${ink});--at:rgb(${txt});--ink:#16181d;--ink2:#40454f;--mut:#6b717c;--line:#e7e8ec;--bg:#fafaf7;--card:#fff}
*{box-sizing:border-box}html{scroll-behavior:smooth;-webkit-text-size-adjust:100%}body{margin:0;font:16px/1.6 Outfit,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--ink);background:var(--bg)}
a{color:var(--at)}img{max-width:100%;display:block}h1,h2,h3{line-height:1.2;margin:0;font-weight:600;letter-spacing:-.01em}h2{font-size:1.6rem;margin-bottom:1rem}h3{font-size:1.05rem}
.w{max-width:1120px;margin:0 auto;padding:0 16px}header{position:sticky;top:0;z-index:5;background:rgba(250,250,247,.92);backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
.hb{display:flex;align-items:center;gap:12px;height:64px}.logo{width:40px;height:40px;border-radius:12px;object-fit:contain;background:#fff;border:1px solid var(--line)}.mono{display:grid;place-items:center;width:40px;height:40px;border-radius:12px;background:var(--a);color:var(--ai);font-weight:700}
.bn{font-weight:600;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}nav{margin-left:auto;display:flex;gap:18px;font-size:.92rem}nav a{color:var(--ink2);text-decoration:none}nav a:hover{color:var(--ink)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:46px;padding:0 20px;border-radius:999px;font-weight:600;text-decoration:none;border:1px solid var(--line);color:var(--ink);background:#fff;white-space:nowrap}
.btn.p{background:var(--a);color:var(--ai);border-color:transparent}.btn.s{min-height:38px;padding:0 14px;font-size:.9rem}.btn svg{width:18px;height:18px}
.hero{padding-top:40px;padding-bottom:28px;display:grid;gap:28px;grid-template-columns:1.15fr .85fr;align-items:center}.eyebrow{display:inline-flex;gap:8px;align-items:center;font-size:.85rem;color:var(--ink2);background:#fff;border:1px solid var(--line);border-radius:999px;padding:4px 12px}
.dot{width:8px;height:8px;border-radius:50%;background:#9aa0a6}.dot.on{background:#18a957}h1{font-size:clamp(1.9rem,4.2vw,2.9rem);margin:14px 0 10px}.lead{font-size:1.1rem;color:var(--ink2);margin:0 0 20px;max-width:40em}
.cta{display:flex;flex-wrap:wrap;gap:10px}.chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:18px}.chip{font-size:.85rem;color:var(--ink2);background:#fff;border:1px solid var(--line);border-radius:999px;padding:4px 12px}
.ph{aspect-ratio:4/3;border-radius:24px;overflow:hidden;background:var(--a);position:relative}.ph img{width:100%;height:100%;object-fit:cover}.ph .k{position:absolute;inset:auto 16px 16px 16px;background:rgba(255,255,255,.94);border-radius:16px;padding:12px 14px;font-size:.92rem}
.facts{display:grid;place-content:center;gap:14px;height:100%;padding:24px;color:var(--ai)}.facts b{display:block;font-size:1.8rem;line-height:1.1}.facts span{opacity:.8;font-size:.92rem}
section{padding:36px 0;border-top:1px solid var(--line)}.about p{max-width:46em;color:var(--ink2);margin:0 0 12px;white-space:pre-line}
.grid{display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(220px,1fr))}.card{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:16px}
.svc{display:flex;gap:12px;align-items:center;font-weight:500}.svc i{flex:none;width:34px;height:34px;border-radius:10px;background:var(--a);color:var(--ai);display:grid;place-items:center;font-style:normal}
.doc{display:flex;gap:14px;align-items:center}.av{flex:none;width:52px;height:52px;border-radius:50%;background:var(--a);color:var(--ai);display:grid;place-items:center;font-weight:700}.doc small{display:block;color:var(--mut);font-size:.85rem;line-height:1.4}
.tag{display:inline-block;font-size:.72rem;border-radius:999px;padding:1px 8px;background:#f1f2f4;color:var(--ink2);margin-top:4px}
.gal{display:grid;gap:10px;grid-template-columns:repeat(auto-fill,minmax(240px,1fr))}.gal img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:16px;background:#eee}
.loc{display:grid;gap:16px;grid-template-columns:1fr 1.2fr}.hrs{width:100%;border-collapse:collapse;font-size:.95rem}.hrs td{padding:8px 0;border-bottom:1px solid var(--line)}.hrs td+td{text-align:right;color:var(--ink2)}.hrs tr.today td{font-weight:600;color:var(--ink)}
.map{width:100%;min-height:320px;height:100%;border:0;border-radius:18px;background:#eee}.addr{margin:12px 0 16px;color:var(--ink2)}
details{background:#fff;border:1px solid var(--line);border-radius:16px;padding:14px 16px;margin-bottom:10px}summary{cursor:pointer;font-weight:500;list-style:none}summary::-webkit-details-marker{display:none}summary::after{content:"+";float:right;color:var(--mut)}details[open] summary::after{content:"–"}details p{margin:8px 0 0;color:var(--ink2)}
.areas{display:flex;flex-wrap:wrap;gap:8px}.br h3 a{color:inherit;text-decoration:none}.br p{margin:6px 0 12px;color:var(--ink2);font-size:.95rem}
footer{border-top:1px solid var(--line);padding:28px 0 110px;color:var(--mut);font-size:.9rem}footer .r{display:flex;flex-wrap:wrap;gap:8px 18px;align-items:center}footer a{color:var(--ink2)}
.bar{position:fixed;left:0;right:0;bottom:0;z-index:6;display:none;gap:8px;padding:10px 12px calc(10px + env(safe-area-inset-bottom));background:rgba(255,255,255,.96);border-top:1px solid var(--line)}.bar .btn{flex:1;padding:0 8px;min-width:0}
.crumb{font-size:.85rem;color:var(--mut);padding-top:14px}.crumb a{color:var(--mut)}
@media (max-width:820px){nav{display:none}.hb .btn{margin-left:auto}.hero{grid-template-columns:1fr;padding-top:24px}.loc{grid-template-columns:1fr}.bar{display:flex}footer{padding-bottom:120px}}
@media (min-width:821px){footer{padding-bottom:28px}}@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}}`
}

const I = {
  cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
  phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg>',
  wa: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.3-.4.8-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2l-.5-.3z"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/></svg>',
  tooth: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3c-2.5 0-4 2-4 4.5 0 3 1.5 4.5 2 7.5.4 2.6.9 6 2.5 6s1.8-3.4 2.3-5.2c.3-1 .9-1.3 2.2-1.3s1.9.3 2.2 1.3c.5 1.8.7 5.2 2.3 5.2s2.1-3.4 2.5-6c.5-3 2-4.5 2-7.5C21 5 19.5 3 17 3c-2 0-3 1-5 1S9 3 7 3z"/></svg>',
}

/** Highlights today's timing row and the "Open now" badge in India time. Tiny and optional: the page reads fine without it. */
const OPEN_JS = `<script>(function(){try{var n=new Date(Date.now()+(330+new Date().getTimezoneOffset())*6e4),k=["sun","mon","tue","wed","thu","fri","sat"][n.getDay()],m=n.getHours()*60+n.getMinutes();
document.querySelectorAll("[data-days]").forEach(function(r){if(r.getAttribute("data-days").split(" ").indexOf(k)>-1)r.className="today"});
document.querySelectorAll("[data-wh]").forEach(function(el){var h=JSON.parse(el.getAttribute("data-wh"))[k],t=function(s){var p=s.split(":");return p[0]*60+ +p[1]};var o=h&&h.open&&m>=t(h.from)&&m<t(h.to);
el.querySelector("i").className="dot"+(o?" on":"");el.querySelector("b").textContent=o?"Open now":"Closed now"})}catch(e){}})()</script>`

export function renderClinicSite(d: ClinicSite | null | undefined, o: { origin: string; slug: string; branch?: string | null; preview?: boolean }): SiteResult {
  if (!d || !d.org) return { status: 404, html: notFound(o.origin) }
  const cfg: SiteConfig = d.site ?? {}
  const base = `${o.origin.replace(/\/$/, '')}/clinic/${d.org.slug}`
  const multi = d.clinics.length > 1
  let c: SiteClinic | null = null
  if (o.branch) {
    c = d.clinics.find((x) => x.slug === o.branch?.toLowerCase()) ?? null
    if (!c) return { status: 404, html: notFound(o.origin) }
    if (!multi) return { status: 301, location: base }
  } else if (!multi) c = d.clinics[0] ?? null
  const url = c && multi ? `${base}/${c.slug}` : base
  const name = d.org.name
  const services = list(cfg.services).length ? list(cfg.services) : DEFAULT_SERVICES
  const areas = list(cfg.areas); const langs = list(cfg.languages)
  const photos = list(cfg.photos).map(safeUrl).filter(Boolean).slice(0, 12)
  const logo = safeUrl(d.org.logo_url)
  const docs = d.doctors.filter((x) => !c || !x.clinic_ids?.length || x.clinic_ids.includes(c.id))
  const cities = [...new Set(d.clinics.map((x) => clean(x.city)).filter(Boolean))]
  const area = c ? branchArea(c) : cities.join(', ')
  const label = c && multi ? `${name}, ${shortBranch(name, c.name)}` : name
  const title = cut(area ? `${label} – Dentist in ${area}` : `${label} – Dental clinic`, 70)
  const headline = clean(cfg.headline)
  const phone = c?.phone ?? d.clinics.find((x) => x.phone)?.phone
  const desc = cut(clean(`${headline ? `${headline}. ` : ''}${name} is a dental clinic${area ? ` in ${area}` : ''}. ${services.slice(0, 4).join(', ')} and more.${d.booking ? ' Book online' : ''}${phone ? `${d.booking ? ' or call' : ' Call'} ${fmtPhone(phone)}.` : d.booking ? '.' : ''}`).replace(/\.\./g, '.'), 158)
  const book = d.booking ? `${o.origin.replace(/\/$/, '')}/book/${d.org.slug}` : ''
  const faqs = [...parseFaq(cfg.faq), ...autoFaq(d, c, services, cfg)].filter((f, i, a) => a.findIndex((x) => x.q.toLowerCase() === f.q.toLowerCase()) === i).slice(0, 10)
  const ogImg = photos[0] || (logo.startsWith('http') ? logo : '')
  const sameAs = [cfg.gmb_url, cfg.instagram, cfg.facebook, cfg.youtube].map(safeUrl).filter(Boolean)
  const since = Number(cfg.established) > 1900 ? Number(cfg.established) : 0

  // schema.org
  const branchLd = (b: SiteClinic, id: string) => {
    const g = mapCoords(b.map_url)
    return {
      '@type': 'Dentist', '@id': `${id}#clinic`, name: multi ? `${name} – ${b.name}` : name, url: id, ...(b.phone ? { telephone: tel(b.phone) } : {}), ...(b.email ? { email: b.email } : {}),
      ...(photos.length ? { image: photos.slice(0, 5) } : ogImg ? { image: ogImg } : {}), ...(logo.startsWith('http') ? { logo } : {}),
      address: { '@type': 'PostalAddress', streetAddress: clean(b.address) || undefined, addressLocality: clean(b.city) || clean(b.locality) || undefined, addressRegion: clean(b.state) || undefined, postalCode: clean(b.pincode) || undefined, addressCountry: 'IN' },
      ...(g ? { geo: { '@type': 'GeoCoordinates', latitude: g[0], longitude: g[1] } } : {}), hasMap: dirUrl(name, b),
      openingHoursSpecification: openingSpec(b.working_hours), priceRange: '₹₹', currenciesAccepted: 'INR', paymentAccepted: 'Cash, UPI, Card',
      medicalSpecialty: 'Dentistry', availableService: services.slice(0, 20).map((s) => ({ '@type': 'MedicalProcedure', name: s })),
      ...(areas.length ? { areaServed: areas.map((a) => ({ '@type': 'Place', name: a })) } : {}), ...(langs.length ? { knowsLanguage: langs } : {}),
      ...(since ? { foundingDate: String(since) } : {}), ...(sameAs.length ? { sameAs } : {}),
      ...(book ? { potentialAction: { '@type': 'ReserveAction', target: book, name: 'Book an appointment' } } : {}),
      ...(docs.length ? { employee: docs.slice(0, 12).map((x) => ({ '@type': 'Person', name: x.name, jobTitle: clean([x.title, x.specialization].filter(Boolean).join(', ')) || 'Dentist', ...(x.qualifications ? { hasCredential: clean(x.qualifications) } : {}) })) } : {}),
    }
  }
  const graph: unknown[] = c ? [{ ...branchLd(c, url), ...(clean(cfg.about) ? { description: cut(clean(cfg.about), 300) } : {}) }]
    : [{ '@type': 'MedicalOrganization', '@id': `${base}#org`, name, url: base, ...(logo.startsWith('http') ? { logo } : {}), medicalSpecialty: 'Dentistry', ...(sameAs.length ? { sameAs } : {}), subOrganization: d.clinics.map((b) => ({ '@id': `${base}/${b.slug}#clinic`, '@type': 'Dentist', name: `${name} – ${b.name}`, url: `${base}/${b.slug}` })) }]
  if (faqs.length) graph.push({ '@type': 'FAQPage', mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) })
  if (c && multi) graph.push({ '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name, item: base }, { '@type': 'ListItem', position: 2, name: c.name, item: url }] })

  // page parts
  const wa = phone && isMobile(phone) ? `https://wa.me/${tel(phone).slice(1)}?text=${encodeURIComponent(`Hello ${name}, I would like to book a dental appointment.`)}` : ''
  const ctas = [book && `<a class="btn p" href="${e(book)}">${I.cal}Book appointment</a>`, phone && `<a class="btn" href="tel:${e(tel(phone))}">${I.phone}Call ${e(fmtPhone(phone))}</a>`,
    wa && `<a class="btn" href="${e(wa)}" rel="nofollow noopener" target="_blank">${I.wa}WhatsApp</a>`, c && `<a class="btn" href="${e(dirUrl(name, c))}" rel="noopener" target="_blank">${I.pin}Directions</a>`].filter(Boolean).join('')
  const rowsToday = c ? hoursRows(c.working_hours) : []
  const chips = [since && `Since ${since}`, docs.length && `${docs.length} dentist${docs.length === 1 ? '' : 's'}`, langs.length && langs.join(' · '), cfg.emergency && 'Emergency care', Number(cfg.fee_from) > 0 && `Consultation from ₹${Number(cfg.fee_from).toLocaleString('en-IN')}`].filter(Boolean)
  const status = c ? `<span class="eyebrow" data-wh='${e(JSON.stringify(c.working_hours ?? {}))}'><i class="dot"></i><b>${e(rowsToday.length ? rowsToday.map((r) => `${r.days} ${r.hours}`)[0] : 'Timings below')}</b>${area ? ` · ${e(area)}` : ''}</span>` : `<span class="eyebrow">${e(d.clinics.length)} branches${cities.length ? ` · ${e(cities.join(', '))}` : ''}</span>`
  const hero = `<div class="w hero"><div>${status}<h1>${e(c && multi ? `${name}, ${shortBranch(name, c.name)}` : name)}${area ? ` <span style="color:var(--at)">– Dentist in ${e(area)}</span>` : ''}</h1>
<p class="lead">${e(headline || `Friendly, modern dental care${area ? ` in ${area}` : ''}. ${services.slice(0, 3).join(', ')} and more, explained clearly before we begin.`)}</p><div class="cta">${ctas}</div>${chips.length ? `<div class="chips">${chips.map((x) => `<span class="chip">${e(x)}</span>`).join('')}</div>` : ''}</div>
<div class="ph">${photos[0] ? `<img src="${e(photos[0])}" alt="${e(`${name}${area ? `, ${area}` : ''} – clinic`)}" fetchpriority="high" width="800" height="600">${c && fullAddress(c) ? `<div class="k">${e(fullAddress(c))}</div>` : ''}` : `<div class="facts">${since ? `<div><b>${new Date().getFullYear() - since}+ years</b><span>caring for smiles</span></div>` : ''}<div><b>${e(services.length)}+ treatments</b><span>under one roof</span></div>${docs.length ? `<div><b>${docs.length} dentist${docs.length === 1 ? '' : 's'}</b><span>${e(docs.slice(0, 2).map((x) => x.name).join(', '))}</span></div>` : ''}</div>`}</div></div>`
  const about = clean(cfg.about) ? `<section class="about" id="about"><div class="w"><h2>About ${e(name)}</h2>${String(cfg.about).split(/\n\s*\n/).map((p) => `<p>${e(p.trim())}</p>`).join('')}</div></section>` : ''
  const svc = `<section id="services"><div class="w"><h2>Dental treatments${area ? ` in ${e(area)}` : ''}</h2><div class="grid">${services.map((s) => `<div class="card svc"><i>${I.tooth}</i><h3>${e(s)}</h3></div>`).join('')}</div></div></section>`
  const doctors = docs.length ? `<section id="doctors"><div class="w"><h2>Our dentists</h2><div class="grid">${docs.map((x) => `<div class="card doc"><span class="av">${e(initials(x.name))}</span><div><h3>${e(x.name)}</h3><small>${e(docLine(x))}</small>${x.visiting ? '<span class="tag">Visiting consultant</span>' : ''}</div></div>`).join('')}</div></div></section>` : ''
  const gallery = photos.length > 1 ? `<section id="photos"><div class="w"><h2>Inside the clinic</h2><div class="gal">${photos.slice(1).map((p, i) => `<img src="${e(p)}" alt="${e(`${name} clinic photo ${i + 2}`)}" loading="lazy" width="480" height="360">`).join('')}</div></div></section>` : ''
  const loc = c ? `<section id="location"><div class="w"><h2>Timings and location</h2><div class="loc"><div class="card"><table class="hrs"><tbody>${rowsToday.map((r) => `<tr data-days="${r.keys.join(' ')}"><td>${e(r.long.replace(' to ', ' – '))}</td><td>${e(r.hours)}</td></tr>`).join('')}</tbody></table>
<p class="addr"><b>${e(name)}</b><br>${e(fullAddress(c))}${c.phone ? `<br><a href="tel:${e(tel(c.phone))}">${e(fmtPhone(c.phone))}</a>` : ''}${c.email ? ` · <a href="mailto:${e(c.email)}">${e(c.email)}</a>` : ''}</p><div class="cta"><a class="btn s" href="${e(dirUrl(name, c))}" target="_blank" rel="noopener">${I.pin}Get directions</a>${book ? `<a class="btn s p" href="${e(book)}">${I.cal}Book a visit</a>` : ''}</div></div>
<iframe class="map" title="${e(`Map to ${name}`)}" src="${e(embedUrl(name, c))}" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe></div></div></section>` : ''
  const branches = multi ? `<section id="branches"><div class="w"><h2>${c ? 'Our other branches' : 'Our branches'}</h2><div class="grid">${d.clinics.filter((b) => b.id !== c?.id).map((b) => `<div class="card br"><h3><a href="${e(`${base}/${b.slug}`)}">${e(b.name)}</a></h3><p>${e(fullAddress(b))}</p><a class="btn s" href="${e(`${base}/${b.slug}`)}">Timings and map</a></div>`).join('')}</div></div></section>` : ''
  const areasSec = areas.length ? `<section id="areas"><div class="w"><h2>Patients visit us from</h2><div class="areas">${areas.map((a) => `<span class="chip">${e(a)}</span>`).join('')}</div></div></section>` : ''
  const faq = faqs.length ? `<section id="faq"><div class="w"><h2>Questions patients ask</h2>${faqs.map((f, i) => `<details${i === 0 ? ' open' : ''}><summary>${e(f.q)}</summary><p>${e(f.a)}</p></details>`).join('')}</div></section>` : ''
  const nav = [about && ['#about', 'About'], ['#services', 'Treatments'], doctors && ['#doctors', 'Dentists'], c && ['#location', 'Timings'], multi && !c && ['#branches', 'Branches'], faq && ['#faq', 'FAQ']].filter(Boolean) as string[][]
  const reviewUrl = safeUrl(d.review_url)
  const foot = `<footer><div class="w r"><span>© ${new Date().getFullYear()} ${e(name)}</span>${d.privacy ? `<a href="${e(`${o.origin.replace(/\/$/, '')}/privacy/${d.org.slug}`)}">Privacy notice</a>` : ''}${reviewUrl ? `<a href="${e(reviewUrl)}" target="_blank" rel="noopener">Review us on Google</a>` : ''}${sameAs.filter((s) => s !== safeUrl(cfg.gmb_url)).map((s) => `<a href="${e(s)}" target="_blank" rel="noopener">${e(/instagram/i.test(s) ? 'Instagram' : /facebook/i.test(s) ? 'Facebook' : /youtu/i.test(s) ? 'YouTube' : 'Link')}</a>`).join('')}<span style="margin-left:auto">Website by <a href="https://dentosys.in/?ref=clinic-page">DentoSys</a></span></div></footer>`
  const bar = `<div class="bar">${phone ? `<a class="btn" href="tel:${e(tel(phone))}" aria-label="Call">${I.phone}Call</a>` : ''}${wa ? `<a class="btn" href="${e(wa)}" rel="nofollow noopener" target="_blank">${I.wa}WhatsApp</a>` : ''}${book ? `<a class="btn p" href="${e(book)}">${I.cal}Book</a>` : c ? `<a class="btn p" href="${e(dirUrl(name, c))}" target="_blank" rel="noopener">${I.pin}Directions</a>` : ''}</div>`
  const crumb = c && multi ? `<div class="w crumb"><a href="${e(base)}">${e(name)}</a> › ${e(c.name)}</div>` : ''

  const html = `<!doctype html><html lang="en-IN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${e(title)}</title><meta name="description" content="${e(desc)}"><link rel="canonical" href="${e(url)}">${o.preview ? '<meta name="robots" content="noindex"><base target="_blank">' : '<meta name="robots" content="index,follow,max-image-preview:large">'}
<meta property="og:type" content="website"><meta property="og:site_name" content="${e(name)}"><meta property="og:title" content="${e(title)}"><meta property="og:description" content="${e(desc)}"><meta property="og:url" content="${e(url)}"><meta property="og:locale" content="en_IN">${ogImg ? `<meta property="og:image" content="${e(ogImg)}"><meta name="twitter:card" content="summary_large_image">` : '<meta name="twitter:card" content="summary">'}
${c?.city ? `<meta name="geo.region" content="IN"><meta name="geo.placename" content="${e(clean(c.city))}">` : ''}${(() => { const g = c && mapCoords(c.map_url); return g ? `<meta name="geo.position" content="${g[0]};${g[1]}"><meta name="ICBM" content="${g[0]}, ${g[1]}">` : '' })()}
<meta name="theme-color" content="#fafaf7">${logo ? `<link rel="icon" href="${e(logo)}">` : ''}<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>${css(d.org.accent ?? 'lime')}</style>${jsonLd({ '@context': 'https://schema.org', '@graph': graph })}</head><body>
<header><div class="w hb">${logo ? `<img class="logo" src="${e(logo)}" alt="${e(name)} logo" width="40" height="40">` : `<span class="mono">${e(initials(name))}</span>`}<span class="bn">${e(name)}</span><nav aria-label="Sections">${nav.map(([h, l]) => `<a href="${h}">${l}</a>`).join('')}</nav>${book ? `<a class="btn s p" href="${e(book)}">Book</a>` : phone ? `<a class="btn s p" href="tel:${e(tel(phone))}">Call</a>` : ''}</div></header>
<main>${crumb}${hero}${about}${svc}${doctors}${gallery}${loc}${branches}${areasSec}${faq}</main>${foot}${bar}${c ? OPEN_JS : ''}</body></html>`
  return { status: 200, html, canonical: url }
}

function notFound(origin: string) {
  return `<!doctype html><html lang="en-IN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Clinic not found</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.6 system-ui,sans-serif;background:#fafaf7;color:#16181d;text-align:center;padding:16px}a{color:#4c6808}</style></head>
<body><div><h1 style="font-weight:600">This clinic page is not available</h1><p>The link may be old, or the clinic has not published its page yet.</p><p><a href="${e(origin)}">Go to DentoSys</a></p></div></body></html>`
}

/** /sitemap-clinics.xml: every published clinic page, one URL per branch when a clinic has several. */
export function renderClinicSitemap(rows: { slug: string; updated_at?: string | null; branches?: string[] }[], origin: string) {
  const o = origin.replace(/\/$/, '')
  const urls = rows.flatMap((r) => { const lm = r.updated_at ? `<lastmod>${e(String(r.updated_at).slice(0, 10))}</lastmod>` : ''; const b = r.branches ?? []
    return [`<url><loc>${e(`${o}/clinic/${r.slug}`)}</loc>${lm}</url>`, ...(b.length > 1 ? b.map((s) => `<url><loc>${e(`${o}/clinic/${r.slug}/${s}`)}</loc>${lm}</url>`) : [])] })
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`
}
