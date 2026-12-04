/* /clinic/:slug[/:branch] inside the app. On dentosys.in the Netlify Edge Function `clinic-page` serves this path as
   plain HTML first (that is what Google reads); this route renders the same page for the demo and as a fallback. */
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { db } from '@/data'
import { renderClinicSite, type ClinicSite } from '@/site/clinicPage'

export default function ClinicSitePage() {
  const { slug = '', branch } = useParams()
  const [html, setHtml] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    db.fn.call<ClinicSite | null>('clinic_site', { p_slug: slug }).catch(() => null).then((d) => {
      if (!live) return
      const out = renderClinicSite(d, { origin: location.origin, slug, branch })
      if (out.status === 301) { location.replace(out.location); return }
      // the page is a whole document (its own head, styles and schema), so it replaces this one
      document.open(); document.write(out.html); document.close()
      setHtml(out.html)
    })
    return () => { live = false }
  }, [slug, branch])
  return html ? null : <div className="grid min-h-dvh place-items-center bg-[#fafaf7]"><div className="size-8 animate-spin rounded-full border-2 border-black/10 border-t-black/50" /></div>
}
