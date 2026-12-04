/* Environment config. Accepts both Vite-style (VITE_*) and Next-style (NEXT_PUBLIC_*) names,
   so values copied from the Supabase dashboard work as-is. */
const e = import.meta.env as Record<string, string | undefined>

export const SUPABASE_URL = e.VITE_SUPABASE_URL || e.NEXT_PUBLIC_SUPABASE_URL || ''
export const SUPABASE_KEY =
  e.VITE_SUPABASE_PUBLISHABLE_KEY || e.VITE_SUPABASE_ANON_KEY || e.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || e.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''

/** "supabase" when credentials are present (or explicitly set), otherwise "demo". */
export const DATA_PROVIDER: 'supabase' | 'demo' =
  (e.VITE_DATA_PROVIDER as 'supabase' | 'demo' | undefined) ?? (SUPABASE_URL && SUPABASE_KEY ? 'supabase' : 'demo')
