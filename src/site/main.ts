/* Marketing site enhancements — tiny, no framework. Page is fully usable without JS. */
import { normPhone } from '@/lib/phone'
import './site.css'
import { DATA_PROVIDER, SUPABASE_KEY, SUPABASE_URL } from '@/lib/env'

document.documentElement.classList.add('js')
const $ = <T extends Element = HTMLElement>(s: string, r: ParentNode = document) => r.querySelector<T>(s)
const $$ = <T extends Element = HTMLElement>(s: string, r: ParentNode = document) => Array.from(r.querySelectorAll<T>(s))
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches

/* reveal on scroll + counters */
const fmtMoney = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n)
function count(el: HTMLElement) {
  const target = Number(el.dataset.count); const money = el.hasAttribute('data-money')
  if (reduce) { el.textContent = money ? fmtMoney(target) : String(target); return }
  const t0 = performance.now(), dur = 1300
  const tick = (t: number) => { const p = Math.min(1, (t - t0) / dur); const e = 1 - Math.pow(1 - p, 3); const v = Math.round(target * e); el.textContent = money ? fmtMoney(v) : String(v); if (p < 1) requestAnimationFrame(tick) }
  requestAnimationFrame(tick)
}
const io = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue
    e.target.classList.add('in')
    $$('[data-count]', e.target).forEach((c) => count(c))
    io.unobserve(e.target)
  }
}, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' })
$$('.reveal').forEach((el) => io.observe(el))

/* navbar */
const bar = $('[data-navbar]')!
const onScroll = () => bar.classList.toggle('scrolled', window.scrollY > 12)
window.addEventListener('scroll', onScroll, { passive: true }); onScroll()
const menu = $('[data-menu]')!
$('[data-menu-btn]')?.addEventListener('click', () => menu.classList.toggle('hidden'))
$$('a', menu).forEach((a) => a.addEventListener('click', () => menu.classList.add('hidden')))

/* tilt on hero mock */
const tilt = $('[data-tilt]')
if (tilt && !reduce && window.matchMedia('(pointer: fine)').matches) {
  const parent = tilt.parentElement!
  parent.addEventListener('mousemove', (e) => {
    const r = parent.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width - 0.5; const y = (e.clientY - r.top) / r.height - 0.5
    tilt.style.transform = `perspective(1400px) rotateX(${(-y * 4).toFixed(2)}deg) rotateY(${(x * 5).toFixed(2)}deg)`
  })
  parent.addEventListener('mouseleave', () => { tilt.style.transform = '' })
}

/* pricing cycle */
$$('.cycle-btn').forEach((b) => b.addEventListener('click', () => {
  $$('.cycle-btn').forEach((x) => x.classList.toggle('is-on', x === b))
  const cycle = b.dataset.cycle as 'monthly' | 'yearly'
  $$('[data-price]').forEach((p) => { p.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 300, easing: 'ease-out' }); p.textContent = `₹${p.dataset[cycle]}` })
}))

/* animated dental chart teaser */
const teeth = $('[data-teeth]')
if (teeth) {
  const nums = [18, 17, 16, 15, 14, 13, 12, 11, 48, 47, 46, 45, 44, 43, 42, 41]
  const marks: Record<number, string> = { 16: 'c-fill', 46: 'c-crown', 14: 'c-caries', 36: 'c-imp', 11: 'c-fill', 47: 'c-caries', 18: 'c-imp' }
  teeth.innerHTML = nums.map((n) => `<div class="tooth-cell" data-t="${n}">${n}</div>`).join('')
  const cells = $$('.tooth-cell', teeth)
  let i = 0
  const step = () => { const c = cells[i % cells.length]; const m = marks[Number(c.dataset.t)]; if (m) c.classList.add(m); c.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }], { duration: 400 }); i++ }
  if (!reduce) setInterval(step, 450); else cells.forEach((c) => { const m = marks[Number(c.dataset.t)]; if (m) c.classList.add(m) })
}

/* lead form → leads inbox (Supabase RPC or demo store) */
const form = $<HTMLFormElement>('#lead-form')
const status = $('[data-form-status]')
form?.addEventListener('submit', async (e) => {
  e.preventDefault()
  const data = Object.fromEntries(new FormData(form).entries()) as Record<string, string>
  if (data.company_website) return // honeypot
  if (!data.name?.trim() || data.phone.replace(/\D/g, '').length < 10) { status!.textContent = 'Please add your name and a valid 10-digit mobile number.'; status!.className = 'text-center text-xs text-rose'; return }
  const btn = form.querySelector('button')!; btn.disabled = true; btn.textContent = 'Sending…'
  const lead = { name: data.name, clinic_name: data.clinic_name, phone: normPhone(data.phone), email: data.email, city: data.city, plan: data.plan, message: data.message, source: 'website', utm: location.search }
  try {
    if (DATA_PROVIDER === 'supabase') {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/submit_lead`, { method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ lead }) })
      if (!r.ok) throw new Error(await r.text())
    } else {
      const pending = JSON.parse(localStorage.getItem('dentosys.pendingLeads') ?? '[]'); pending.push({ ...lead, created_at: new Date().toISOString() })
      localStorage.setItem('dentosys.pendingLeads', JSON.stringify(pending))
    }
    // analytics hook (GA4 / Meta pixel) if present
    ;(window as unknown as { gtag?: (...a: unknown[]) => void }).gtag?.('event', 'generate_lead', { plan: data.plan })
    ;(window as unknown as { clarity?: (...a: unknown[]) => void }).clarity?.('event', 'lead_submitted')
    form.innerHTML = `<div class="grid h-full place-items-center py-16 text-center"><div><div class="mx-auto grid size-16 place-items-center rounded-full bg-accent text-2xl text-accent-ink">✓</div><div class="mt-4 text-2xl font-medium">Thanks, ${data.name.split(' ')[0]}!</div><p class="mt-2 text-ink-2">We'll WhatsApp you within one working day to set up your demo.</p><a href="/app/login" class="mt-6 inline-block rounded-full glass px-6 py-3 font-medium">Explore the live demo meanwhile →</a></div></div>`
  } catch {
    btn.disabled = false; btn.textContent = 'Book my free demo'
    status!.textContent = 'That didn\'t go through. Please email hello@dentosys.in instead.'; status!.className = 'text-center text-xs text-rose'
  }
})

const y = $('[data-year]'); if (y) y.textContent = String(new Date().getFullYear())
