/* Netlify's Free-plan "Powered by Netlify" badge is injected as <iframe id="nl-badge-frame">.
   It overlaps toasts, drawer buttons and prints, so we hide it for signed-in users
   (public pages keep it). CSS does the work; the observer re-hides it if the badge
   script restyles or re-inserts itself. Print always hides it (see index.css). */
const SELECTORS = ['#nl-badge-frame', 'iframe[title="Powered by Netlify"]']
let observer: MutationObserver | null = null

function hideAll() {
  for (const el of document.querySelectorAll<HTMLElement>(SELECTORS.join(','))) {
    el.style.setProperty('display', 'none', 'important')
    el.setAttribute('aria-hidden', 'true')
  }
}

export function setHostBadgeHidden(hidden: boolean) {
  document.documentElement.classList.toggle('ds-authed', hidden)
  if (hidden) {
    hideAll()
    if (!observer) { observer = new MutationObserver(hideAll); observer.observe(document.body, { childList: true, subtree: false, attributes: false }) }
  } else {
    observer?.disconnect(); observer = null
    for (const el of document.querySelectorAll<HTMLElement>(SELECTORS.join(','))) { el.style.removeProperty('display'); el.removeAttribute('aria-hidden') }
  }
}
