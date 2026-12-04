/* dentosys.in/sitemap-clinics.xml: every published clinic page (Postgres `clinic_sitemap`, migration 0031).
   Listed in robots.txt so Google finds new clinic pages on its own. */
import { renderClinicSitemap } from '../../src/site/clinicPage.ts'

declare const Netlify: { env: { get(k: string): string | undefined } }

export default async () => {
  const env = (k: string) => { try { return Netlify.env.get(k) } catch { return undefined } }
  const sbUrl = env('NEXT_PUBLIC_SUPABASE_URL') ?? env('VITE_SUPABASE_URL'), sbKey = env('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY') ?? env('VITE_SUPABASE_PUBLISHABLE_KEY')
  let rows: { slug: string; updated_at?: string; branches?: string[] }[] = []
  if (sbUrl && sbKey) try {
    const r = await fetch(`${sbUrl}/rest/v1/rpc/clinic_sitemap`, {
      method: 'POST', headers: { apikey: sbKey, 'content-type': 'application/json' }, body: '{}',
    })
    if (r.ok) rows = (await r.json()) ?? []
  } catch { /* empty sitemap is still valid */ }
  return new Response(renderClinicSitemap(rows, env('SITE_URL') ?? 'https://dentosys.in'), { headers: {
    'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600', 'netlify-cdn-cache-control': 'public, s-maxage=3600, stale-while-revalidate=86400',
  } })
}

export const config = { path: '/sitemap-clinics.xml', cache: 'manual' }
