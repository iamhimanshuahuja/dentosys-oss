/* /mcp and /mcp/*: reverse proxy to the Supabase Edge Function `mcp`, so MCP clients can use https://<your-domain>/mcp.
   The caller's Authorization header is passed through; the function validates the Supabase token itself. */
declare const Netlify: { env: { get(k: string): string | undefined } }

const PASS = ['authorization', 'content-type', 'accept', 'mcp-session-id', 'mcp-protocol-version', 'last-event-id', 'apikey']

export default async (req: Request) => {
  const env = (k: string) => { try { return Netlify.env.get(k) } catch { return undefined } }
  const base = env('NEXT_PUBLIC_SUPABASE_URL') ?? env('VITE_SUPABASE_URL')
  if (!base) return new Response('MCP is not configured on this site', { status: 503 })
  const url = new URL(req.url)
  const target = `${base}/functions/v1/mcp${url.pathname.replace(/^\/mcp/, '')}${url.search}`
  const headers = new Headers()
  for (const h of PASS) { const v = req.headers.get(h); if (v) headers.set(h, v) }
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.arrayBuffer()
  const r = await fetch(target, { method: req.method, headers, body })
  const out = new Headers(r.headers)
  out.set('cache-control', 'no-store')
  out.delete('content-encoding'); out.delete('content-length')
  return new Response(r.body, { status: r.status, headers: out })
}

export const config = { path: ['/mcp', '/mcp/*'], cache: 'manual' }
