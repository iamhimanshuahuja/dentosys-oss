/* dentosys.in/clinic/<slug>[/<branch>]: the clinic's public website, rendered here as plain HTML so Google reads it
   without running JavaScript. Data: Postgres `clinic_site` (migration 0031) with the publishable key (public by design;
   the function only returns what the clinic chose to publish). Unknown or unpublished → 404 page (noindex). */
import { renderClinicSite } from '../../src/site/clinicPage.ts'

declare const Netlify: { env: { get(k: string): string | undefined } }

export default async (req: Request, context: { next: () => Promise<Response> }) => {
  const env = (k: string) => { try { return Netlify.env.get(k) } catch { return undefined } }
  const sbUrl = env('NEXT_PUBLIC_SUPABASE_URL') ?? env('VITE_SUPABASE_URL'), sbKey = env('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY') ?? env('VITE_SUPABASE_PUBLISHABLE_KEY')
  if (env('VITE_DATA_PROVIDER') === 'demo' || !sbUrl || !sbKey) return context.next() // demo builds (or no Supabase set) render the page in the app
  const url = new URL(req.url)
  const parts = url.pathname.split('/').filter(Boolean).map((p) => decodeURIComponent(p).toLowerCase())
  if (parts.length < 2 || parts.length > 3 || !/^[a-z0-9-]{2,40}$/.test(parts[1]!)) return context.next()
  const origin = env('SITE_URL') ?? 'https://dentosys.in'
  let data: unknown = null
  try {
    const r = await fetch(`${sbUrl}/rest/v1/rpc/clinic_site`, {
      method: 'POST', headers: { apikey: sbKey, 'content-type': 'application/json' }, body: JSON.stringify({ p_slug: parts[1] }),
    })
    if (!r.ok) return context.next() // database trouble: let the app try
    data = await r.json()
  } catch { return context.next() }
  const out = renderClinicSite(data as never, { origin, slug: parts[1]!, branch: parts[2] ?? null })
  if (out.status === 301) return new Response(null, { status: 301, headers: { location: out.location } })
  return new Response(out.html, { status: out.status, headers: {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': out.status === 200 ? 'public, max-age=300' : 'no-store',
    'netlify-cdn-cache-control': out.status === 200 ? 'public, s-maxage=600, stale-while-revalidate=86400' : 'no-store',
    ...(out.status === 200 ? { link: `<${out.canonical}>; rel="canonical"` } : { 'x-robots-tag': 'noindex' }),
  } })
}

export const config = { path: ['/clinic/*'], cache: 'manual' }
