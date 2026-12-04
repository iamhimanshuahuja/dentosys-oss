/* Supabase adapter — the only file that imports @supabase/supabase-js. */
import { createClient, type SupabaseClient, type Session as SbSession } from '@supabase/supabase-js'
import type { AuthPort, DataProvider, FunctionsPort, ListQuery, Repository, Session, StoragePort } from '../provider'
import type { ID, Profile, TableName, Tables } from '../types'
import { authStorage } from '@/lib/remember'

export function createSupabaseProvider(url: string, anonKey: string): DataProvider {
  const sb = createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storage: authStorage, storageKey: 'dentosys.auth' } })

  async function toSession(s: SbSession | null): Promise<Session | null> {
    if (!s) return null
    const { data } = await sb.from('profiles').select('*').eq('id', s.user.id).maybeSingle()
    const profile: Profile = data ?? {
      id: s.user.id,
      full_name: (s.user.user_metadata?.full_name as string) ?? s.user.email ?? 'User',
      email: s.user.email ?? undefined,
      phone: s.user.phone ?? undefined,
    }
    return { user: profile, accessToken: s.access_token }
  }

  const auth: AuthPort = {
    async getSession() { const { data } = await sb.auth.getSession(); return toSession(data.session) },
    onChange(cb) {
      const { data } = sb.auth.onAuthStateChange((_e, s) => { void toSession(s).then(cb) })
      return () => data.subscription.unsubscribe()
    },
    async signInWithPassword(email, password) {
      const { data, error } = await sb.auth.signInWithPassword({ email, password })
      if (error) throw error
      return (await toSession(data.session))!
    },
    async signInWithOtp(id) {
      const isPhone = /^\+?\d{8,}$/.test(id.replace(/\s/g, ''))
      const { error } = isPhone ? await sb.auth.signInWithOtp({ phone: id }) : await sb.auth.signInWithOtp({ email: id })
      if (error) throw error
    },
    async verifyOtp(id, token) {
      const isPhone = /^\+?\d{8,}$/.test(id.replace(/\s/g, ''))
      const { data, error } = isPhone
        ? await sb.auth.verifyOtp({ phone: id, token, type: 'sms' })
        : await sb.auth.verifyOtp({ email: id, token, type: 'email' })
      if (error) throw error
      return (await toSession(data.session))!
    },
    async signUp({ email, password, full_name, phone }) {
      const { data, error } = await sb.auth.signUp({ email, password, options: { data: { full_name, phone } } })
      if (error) throw error
      return toSession(data.session)
    },
    async resetPassword(email) {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/app/reset-password` })
      if (error) throw error
    },
    async updatePassword(password) { const { error } = await sb.auth.updateUser({ password }); if (error) throw error },
    async signOut() { await sb.auth.signOut() },
  }

  const storage: StoragePort = {
    async upload(bucket, path, file) {
      const { error } = await sb.storage.from(bucket).upload(path, file, { upsert: true })
      if (error) throw error
      const { data } = await sb.storage.from(bucket).createSignedUrl(path, 60 * 60)
      return { path, url: data?.signedUrl ?? '' }
    },
    async getUrl(bucket, path) {
      const { data } = await sb.storage.from(bucket).createSignedUrl(path, 60 * 60)
      return data?.signedUrl ?? ''
    },
    async remove(bucket, path) { await sb.storage.from(bucket).remove([path]) },
    publicUrl(bucket, path) { return sb.storage.from(bucket).getPublicUrl(path).data.publicUrl },
  }

  const fn: FunctionsPort = {
    async call(name, args) {
      // AI runs in an Edge Function (provider key stays server-side); everything else is a Postgres RPC.
      if (name === 'ai') {
        const { data, error } = await sb.functions.invoke('ai', { body: args })
        if (error) {
          const res = (error as { context?: Response }).context
          let msg = 'AI is not available right now.'
          try { const j = await res?.json(); if (typeof j?.error === 'string') msg = j.error } catch { /* not JSON */ }
          if (res?.status === 404) msg = 'AI is not set up on the server yet — run scripts/setup-ai.command.'
          throw Object.assign(new Error(msg), { status: res?.status })
        }
        return data
      }
      // Online payment links: the provider keys stay in the Edge Function.
      if (name === 'payment_link') {
        const { data, error } = await sb.functions.invoke('payment-link', { body: args })
        if (error) {
          const res = (error as { context?: Response }).context
          let msg = 'Could not make the payment link.'
          try { const j = await res?.json(); if (typeof j?.error === 'string') msg = j.error } catch { /* not JSON */ }
          if (res?.status === 404 || !res?.status) msg = 'Could not reach the payment-link function on the server. Deploy it: supabase functions deploy payment-link --no-verify-jwt'
          throw Object.assign(new Error(msg), { status: res?.status })
        }
        return data
      }
      // Attachments go through an Edge Function too: the file is forwarded to the provider from memory and never stored.
      if (name === 'send_attachment') {
        const { data, error } = await sb.functions.invoke('send-attachment', { body: args })
        if (error) {
          const res = (error as { context?: Response }).context
          let msg = 'Could not send the attachment.'
          try { const j = await res?.json(); if (typeof j?.error === 'string') msg = j.error } catch { /* not JSON */ }
          // A missing function answers 404 without CORS headers, so the browser reports a network failure with no response at all.
          if (res?.status === 404 || !res?.status) msg = 'Could not reach the send-attachment function on the server. Deploy it: supabase functions deploy send-attachment'
          throw Object.assign(new Error(msg), { status: res?.status })
        }
        if (data?.status === 'failed') throw new Error(data.error || 'The provider rejected the attachment')
        return data
      }
      // Every other server function is a Postgres RPC (portable to any PostgREST host).
      const { data, error } = await sb.rpc(name, args)
      if (error) throw error
      return data
    },
  }

  function table<K extends TableName>(name: K): Repository<Tables[K]> {
    type T = Tables[K]
    return {
      async list(q: ListQuery = {}) {
        let query = sb.from(name).select('*', { count: 'exact' })
        for (const f of q.filters ?? []) {
          switch (f.op) {
            case 'eq': query = query.eq(f.column, f.value as never); break
            case 'neq': query = query.neq(f.column, f.value as never); break
            case 'gt': query = query.gt(f.column, f.value as never); break
            case 'gte': query = query.gte(f.column, f.value as never); break
            case 'lt': query = query.lt(f.column, f.value as never); break
            case 'lte': query = query.lte(f.column, f.value as never); break
            case 'in': query = query.in(f.column, f.value as never[]); break
            case 'contains': query = query.contains(f.column, f.value as never); break
            case 'is': query = query.is(f.column, f.value as null); break
            case 'notnull': query = query.not(f.column, 'is', null); break
          }
        }
        if (q.search?.term) {
          const t = q.search.term.replace(/[%,()]/g, ' ').trim()
          query = query.or(q.search.columns.map((c) => `${c}.ilike.%${t}%`).join(','))
        }
        for (const o of q.order ?? []) query = query.order(o.column, { ascending: o.ascending ?? true, ...(o.nulls ? { nullsFirst: o.nulls === 'first' } : {}) })
        if (q.limit != null) query = query.range(q.offset ?? 0, (q.offset ?? 0) + q.limit - 1)
        const { data, error, count } = await query
        if (error) throw error
        return { rows: (data ?? []) as T[], count: count ?? data?.length ?? 0 }
      },
      async get(id: ID) {
        const { data, error } = await sb.from(name).select('*').eq('id', id).maybeSingle()
        if (error) throw error
        return data as T | null
      },
      async insert(row) {
        const { data, error } = await sb.from(name).insert(row as never).select().single()
        if (error) throw error
        return data as T
      },
      async insertMany(rows) {
        const { data, error } = await sb.from(name).insert(rows as never).select()
        if (error) throw error
        return (data ?? []) as T[]
      },
      async update(id, patch) {
        const { data, error } = await sb.from(name).update(patch as never).eq('id', id).select().single()
        if (error) throw error
        return data as T
      },
      async remove(id) {
        const { error } = await sb.from(name).delete().eq('id', id)
        if (error) throw error
      },
      subscribe(cb) {
        const ch = sb.channel(`rt-${name}-${Math.random().toString(36).slice(2)}`)
          .on('postgres_changes', { event: '*', schema: 'public', table: name }, () => cb())
          .subscribe()
        return () => { void sb.removeChannel(ch) }
      },
    }
  }

  return { name: 'supabase', auth, storage, fn, table }
}

export type { SupabaseClient }
