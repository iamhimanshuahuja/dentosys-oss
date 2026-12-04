/* /api/health for uptime monitors: proxied to the database health check (public.health, migration 0012).
   200 = all good; an error status means something is down. Reads the Supabase URL and publishable key from the
   site's environment variables, so nothing project-specific is kept in the repo. */
declare const Netlify: { env: { get(k: string): string | undefined } }

export default async () => {
  const env = (k: string) => { try { return Netlify.env.get(k) } catch { return undefined } }
  const url = env('NEXT_PUBLIC_SUPABASE_URL') ?? env('VITE_SUPABASE_URL')
  const key = env('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY') ?? env('VITE_SUPABASE_PUBLISHABLE_KEY')
  const headers = { 'content-type': 'application/json', 'cache-control': 'no-store' }
  if (!url || !key) return new Response(JSON.stringify({ status: 'not_configured' }), { status: 503, headers })
  try {
    const r = await fetch(`${url}/rest/v1/rpc/health`, { headers: { apikey: key } })
    return new Response(await r.text(), { status: r.status, headers })
  } catch {
    return new Response(JSON.stringify({ status: 'unreachable' }), { status: 502, headers })
  }
}

export const config = { path: '/api/health', cache: 'manual' }
