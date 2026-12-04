import { useLayoutEffect, type ReactNode } from 'react'

/** True on routes that keep their original look and markup (the public booking page). */
export const isLegacyPage = () => typeof location !== 'undefined' && location.pathname.startsWith('/book/')

/** Keeps a route on the original look of the shared styles (page backdrop, uppercase labels) while the rest of the app moves on.
 *  Used for the public booking page (/book/:slug), which must stay exactly as clinics have it printed and shared. */
export function LegacyLook({ children }: { children: ReactNode }) {
  useLayoutEffect(() => {
    const root = document.documentElement
    root.classList.add('legacy-look')
    return () => root.classList.remove('legacy-look')
  }, [])
  return <>{children}</>
}
