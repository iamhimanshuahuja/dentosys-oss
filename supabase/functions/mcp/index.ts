// DentoSys MCP server (Supabase Edge Function, Deno) — remote, Streamable HTTP, stateless JSON-RPC 2.0.
//
// Security model: the caller's Supabase access token (JWT) is forwarded to PostgREST, so Row Level Security and the
// permission map in 0002_security.sql apply exactly as in the app. The service role is NEVER used here. A clinic user
// sees their own org; a super admin additionally sees HQ tables (leads, platform_settings, …).
// Every write is audited by the existing DB triggers under the signed-in user.
//
// Endpoints (base: https://<ref>.supabase.co/functions/v1/mcp):
//   POST /        MCP JSON-RPC (Authorization: Bearer <supabase access token>)
//   POST /login   { email, password } → { access_token, refresh_token, expires_at }   (helper to obtain a token)
//   POST /refresh { refresh_token }   → same shape
//   GET  /        small info document
//
// Deploy:  supabase functions deploy mcp --project-ref <project-ref> --no-verify-jwt
//   (--no-verify-jwt because MCP clients send their own header; the function validates the token itself via auth.getUser.)
// Env: SUPABASE_URL and SUPABASE_ANON_KEY are provided automatically by Supabase.
//      The server is READ-ONLY unless the secret MCP_ALLOW_WRITES=true is set.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, mcp-session-id, mcp-protocol-version, accept',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

// ------------------------------------------------------------------ catalogue (mirrors src/data/types.ts `Tables`)
const TABLES = [
  'organizations', 'clinics', 'profiles', 'roles', 'memberships', 'org_features', 'patients', 'patient_documents', 'chairs',
  'appointment_types', 'appointments', 'chart_entries', 'treatments', 'treatment_plans', 'plan_items', 'clinical_notes',
  'medicines', 'prescriptions', 'lab_orders', 'consent_templates', 'signed_consents', 'invoices', 'invoice_items', 'payments',
  'expenses', 'suppliers', 'inventory_items', 'stock_movements', 'message_templates', 'automations', 'message_logs', 'audit_logs',
  'leads', 'subscriptions', 'notifications', 'integrations', 'ai_usage', 'ai_summaries', 'ai_chat_logs', 'follow_ups', 'coupons',
  'coupon_redemptions', 'vendor_payments', 'attendance', 'platform_settings', 'lead_messages', 'member_pay', 'time_blocks',
  'rx_templates', 'consultant_cases', 'perio_charts', 'ortho_cases', 'ortho_visits', 'privacy_consents', 'data_requests', 'privacy_incidents',
] as const
// System-written logs: readable (if RLS allows) but never writable through MCP.
const READ_ONLY_TABLES = new Set(['privacy_consents', 'audit_logs', 'ai_usage', 'ai_chat_logs', 'ai_summaries', 'message_logs'])
// Server functions (Postgres RPC) exposed through `call_function`. Public/anonymous ones are excluded on purpose.
const FUNCTIONS: Record<string, { write: boolean; hint: string }> = {
  next_number: { write: true, hint: '{ org_id, kind } atomic counter (invoice / patient code …). Always pass org_id.' },
  send_message: { write: true, hint: '{ org_id, to, body, channel?, patient_id?, … } sends WhatsApp/SMS/email via the clinic provider.' },
  check_coupon: { write: false, hint: '{ code, patient_id, … } is this coupon valid for the patient?' },
  send_coupon: { write: true, hint: 'WhatsApp a coupon to patients.' },
  send_follow_up_now: { write: true, hint: '{ id } send a scheduled follow-up immediately.' },
  run_automations_now: { write: true, hint: '{ org_id } run reminders/follow-ups/reviews now.' },
  message_delivery: { write: false, hint: '{ id } provider delivery status for a message log.' },
  ai_quota: { write: false, hint: '{ org_id } today’s AI allowance { limit, used, left }.' },
  update_my_membership: { write: true, hint: '{ patch } edit own print profile.' },
  create_organization: { write: true, hint: 'Onboard a new clinic org (super admin / signed-up owner).' },
  hq_send_lead_messages: { write: true, hint: 'Super admin: WhatsApp leads.' },
  hq_send_test: { write: true, hint: 'Super admin: test the HQ sender.' },
  hq_message_delivery: { write: false, hint: 'Super admin: delivery status of a lead message.' },
  hq_system_status: { write: false, hint: 'Super admin: system status.' },
}
// READ-ONLY BY DEFAULT. Writes are enabled only by setting the Edge Function secret MCP_ALLOW_WRITES=true.
const READ_ONLY_MODE = Deno.env.get('MCP_ALLOW_WRITES') !== 'true'
const WRITE_TOOLS = new Set(['create_record', 'create_records', 'update_record', 'delete_record'])
const MAX_LIMIT = 200

// ------------------------------------------------------------------ tool definitions
const tableEnum = { type: 'string', enum: [...TABLES], description: 'Table name (see list_tables).' }
const filterSchema = {
  type: 'array', description: 'AND-ed filters.',
  items: {
    type: 'object', required: ['column', 'op'],
    properties: {
      column: { type: 'string' },
      op: { type: 'string', enum: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'contains', 'is', 'notnull'] },
      value: { description: 'Value; array for "in"; null for "is null".' },
    },
  },
}
const TOOLS = [
  {
    name: 'whoami', description: 'Who am I signed in as? Returns the user, their organisations/clinics, role and permissions. Call this first to get org_id / clinic_id.',
    inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true },
  },
  {
    name: 'list_tables', description: 'List the tables you can query, and which are read-only through MCP.',
    inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true },
  },
  {
    name: 'list_records',
    description: 'Query a table (RLS-scoped to your organisation). Supports filters, free-text search, ordering and paging. Returns { rows, count }. Most tables have org_id; patients have first_name/last_name/phone/code; appointments have patient_id/clinic_id/starts_at/status.',
    inputSchema: {
      type: 'object', required: ['table'],
      properties: {
        table: tableEnum, filters: filterSchema,
        search: { type: 'object', required: ['term', 'columns'], properties: { term: { type: 'string' }, columns: { type: 'array', items: { type: 'string' } } }, description: 'Case-insensitive contains-match over the given columns.' },
        order: { type: 'array', items: { type: 'object', required: ['column'], properties: { column: { type: 'string' }, ascending: { type: 'boolean' } } } },
        limit: { type: 'integer', minimum: 1, maximum: MAX_LIMIT, description: `Default 50, max ${MAX_LIMIT}.` },
        offset: { type: 'integer', minimum: 0 },
      },
    }, annotations: { readOnlyHint: true },
  },
  {
    name: 'get_record', description: 'Fetch one row by id.',
    inputSchema: { type: 'object', required: ['table', 'id'], properties: { table: tableEnum, id: { type: 'string' } } }, annotations: { readOnlyHint: true },
  },
  {
    name: 'create_record', description: 'Insert one row. Include org_id for tenant tables. Phones are normalised to +91 by the database. Needs the matching permission (RLS).',
    inputSchema: { type: 'object', required: ['table', 'row'], properties: { table: tableEnum, row: { type: 'object' } } },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: 'create_records', description: 'Insert several rows in one call (max 100).',
    inputSchema: { type: 'object', required: ['table', 'rows'], properties: { table: tableEnum, rows: { type: 'array', items: { type: 'object' }, maxItems: 100 } } },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: 'update_record', description: 'Patch one row by id (only the given fields change).',
    inputSchema: { type: 'object', required: ['table', 'id', 'patch'], properties: { table: tableEnum, id: { type: 'string' }, patch: { type: 'object' } } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: 'delete_record', description: 'Delete one row by id. Irreversible. Confirm with the user first.',
    inputSchema: { type: 'object', required: ['table', 'id'], properties: { table: tableEnum, id: { type: 'string' } } },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  },
  {
    name: 'call_function',
    description: 'Call a DentoSys server function (Postgres RPC). Available: ' + Object.entries(FUNCTIONS).map(([k, v]) => `${k} — ${v.hint}`).join(' | '),
    inputSchema: { type: 'object', required: ['name'], properties: { name: { type: 'string', enum: Object.keys(FUNCTIONS) }, args: { type: 'object' } } },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: 'ask_ai', description: 'Ask the in-app AI (clinic-data only; uses the org’s daily AI allowance). task=chat needs org_id and question; task=patient_summary needs patient_id.',
    inputSchema: {
      type: 'object', required: ['task'],
      properties: {
        task: { type: 'string', enum: ['chat', 'patient_summary'] }, org_id: { type: 'string' }, clinic_id: { type: 'string' },
        question: { type: 'string' }, patient_id: { type: 'string' },
      },
    }, annotations: { readOnlyHint: false, destructiveHint: false },
  },
]

// ------------------------------------------------------------------ helpers
class ToolError extends Error {}
const text = (v: unknown, isError = false) => ({ content: [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v, null, 2) }], isError })
const asTable = (t: unknown) => {
  if (typeof t !== 'string' || !(TABLES as readonly string[]).includes(t)) throw new ToolError(`Unknown table "${t}". Use list_tables.`)
  return t
}
const assertWritable = (table: string) => {
  if (READ_ONLY_MODE) throw new ToolError('This MCP server is read-only (set the secret MCP_ALLOW_WRITES=true to enable writes).')
  if (READ_ONLY_TABLES.has(table)) throw new ToolError(`"${table}" is system-written and read-only through MCP.`)
}
const col = (c: unknown) => {
  if (typeof c !== 'string' || !/^[a-z_][a-z0-9_]*$/i.test(c)) throw new ToolError(`Invalid column "${c}".`)
  return c
}
const pgErr = (e: unknown) => {
  const x = e as { message?: string; code?: string; hint?: string; details?: string }
  const rls = x.code === '42501' || /row-level security|permission denied/i.test(x.message || '')
  return rls ? `Not allowed: your role lacks the permission for this action (${x.message}).` : [x.message, x.details, x.hint].filter(Boolean).join(' — ') || 'Request failed.'
}

async function runTool(sb: SupabaseClient, authHeader: string, name: string, a: Record<string, any>) {
  switch (name) {
    case 'whoami': {
      const { data: u } = await sb.auth.getUser()
      const [{ data: profile }, { data: memberships }] = await Promise.all([
        sb.from('profiles').select('*').eq('id', u.user!.id).maybeSingle(),
        sb.from('memberships').select('id, org_id, clinic_id, role_id, full_name, is_clinician, is_active, roles(key, name, permissions)').eq('user_id', u.user!.id),
      ])
      return text({ user: { id: u.user!.id, email: u.user!.email }, profile, memberships })
    }
    case 'list_tables':
      return text({ tables: TABLES.map((t) => ({ name: t, writable: !READ_ONLY_TABLES.has(t) && !READ_ONLY_MODE })), read_only_mode: READ_ONLY_MODE })
    case 'list_records': {
      const table = asTable(a.table)
      let q = sb.from(table).select('*', { count: 'exact' })
      for (const f of (a.filters ?? []) as { column: string; op: string; value: unknown }[]) {
        const c = col(f.column)
        switch (f.op) {
          case 'eq': q = q.eq(c, f.value as never); break
          case 'neq': q = q.neq(c, f.value as never); break
          case 'gt': q = q.gt(c, f.value as never); break
          case 'gte': q = q.gte(c, f.value as never); break
          case 'lt': q = q.lt(c, f.value as never); break
          case 'lte': q = q.lte(c, f.value as never); break
          case 'in': q = q.in(c, f.value as never[]); break
          case 'contains': q = q.contains(c, f.value as never); break
          case 'is': q = q.is(c, (f.value ?? null) as null); break
          case 'notnull': q = q.not(c, 'is', null); break
          default: throw new ToolError(`Unknown filter op "${f.op}".`)
        }
      }
      if (a.search?.term) {
        const t = String(a.search.term).replace(/[%,()]/g, ' ').trim()
        const cols = (a.search.columns as string[]).map(col)
        if (t && cols.length) q = q.or(cols.map((c) => `${c}.ilike.%${t}%`).join(','))
      }
      for (const o of (a.order ?? []) as { column: string; ascending?: boolean }[]) q = q.order(col(o.column), { ascending: o.ascending ?? true })
      const limit = Math.min(Math.max(Number(a.limit) || 50, 1), MAX_LIMIT), offset = Math.max(Number(a.offset) || 0, 0)
      const { data, error, count } = await q.range(offset, offset + limit - 1)
      if (error) throw error
      return text({ rows: data ?? [], count: count ?? data?.length ?? 0, limit, offset })
    }
    case 'get_record': {
      const { data, error } = await sb.from(asTable(a.table)).select('*').eq('id', a.id).maybeSingle()
      if (error) throw error
      return data ? text(data) : text(`No ${a.table} row with id ${a.id} (or you cannot see it).`, true)
    }
    case 'create_record': {
      const table = asTable(a.table); assertWritable(table)
      const { data, error } = await sb.from(table).insert(a.row as never).select().single()
      if (error) throw error
      return text(data)
    }
    case 'create_records': {
      const table = asTable(a.table); assertWritable(table)
      if (!Array.isArray(a.rows) || a.rows.length === 0 || a.rows.length > 100) throw new ToolError('rows must be an array of 1–100 objects.')
      const { data, error } = await sb.from(table).insert(a.rows as never).select()
      if (error) throw error
      return text({ inserted: data?.length ?? 0, rows: data })
    }
    case 'update_record': {
      const table = asTable(a.table); assertWritable(table)
      if (!a.patch || typeof a.patch !== 'object' || !Object.keys(a.patch).length) throw new ToolError('patch must be a non-empty object.')
      const { data, error } = await sb.from(table).update(a.patch as never).eq('id', a.id).select()
      if (error) throw error
      return data?.length ? text(data[0]) : text(`Nothing updated: no ${table} row ${a.id} that you may edit.`, true)
    }
    case 'delete_record': {
      const table = asTable(a.table); assertWritable(table)
      const { data, error } = await sb.from(table).delete().eq('id', a.id).select('id')
      if (error) throw error
      return data?.length ? text({ deleted: a.id }) : text(`Nothing deleted: no ${table} row ${a.id} that you may delete.`, true)
    }
    case 'call_function': {
      const f = FUNCTIONS[a.name]
      if (!f) throw new ToolError(`Function "${a.name}" is not exposed. Allowed: ${Object.keys(FUNCTIONS).join(', ')}`)
      if (f.write && READ_ONLY_MODE) throw new ToolError('This MCP server is in read-only mode.')
      const { data, error } = await sb.rpc(a.name, (a.args ?? {}) as never)
      if (error) throw error
      return text(data ?? { ok: true })
    }
    case 'ask_ai': {
      // Reuse the existing `ai` Edge Function with the caller's own JWT (quota, scope and logging all apply).
      const body = a.task === 'chat'
        ? { task: 'chat', org_id: a.org_id, clinic_id: a.clinic_id, question: a.question }
        : { task: 'patient_summary', patient_id: a.patient_id }
      const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/ai`, {
        method: 'POST', headers: { Authorization: authHeader, 'Content-Type': 'application/json', apikey: Deno.env.get('SUPABASE_ANON_KEY')! }, body: JSON.stringify(body),
      })
      const j = await r.json().catch(() => ({}))
      return text(j, !r.ok)
    }
    default: throw new ToolError(`Unknown tool "${name}".`)
  }
}

// ------------------------------------------------------------------ JSON-RPC
const rpcOk = (id: unknown, result: unknown) => ({ jsonrpc: '2.0', id, result })
const rpcErr = (id: unknown, code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } })

async function handleRpc(msg: any, sb: SupabaseClient, authHeader: string) {
  const { id, method, params } = msg ?? {}
  if (id === undefined) return null // notification (e.g. notifications/initialized) → no response
  switch (method) {
    case 'initialize':
      return rpcOk(id, {
        protocolVersion: ['2025-06-18', '2025-03-26', '2024-11-05'].includes(params?.protocolVersion) ? params.protocolVersion : '2025-06-18',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'dentosys', version: '1.0.0' },
        instructions: 'DentoSys dental practice management. Call whoami first to learn org_id/clinic_id and your permissions. All access is limited by your own role; writes are audited. Money is INR, phones are +91, teeth use FDI numbering.',
      })
    case 'ping': return rpcOk(id, {})
    case 'tools/list': return rpcOk(id, { tools: READ_ONLY_MODE ? TOOLS.filter((t) => !WRITE_TOOLS.has(t.name)) : TOOLS })
    case 'tools/call': {
      try {
        return rpcOk(id, await runTool(sb, authHeader, String(params?.name), (params?.arguments ?? {}) as Record<string, any>))
      } catch (e) {
        if (!(e instanceof ToolError)) console.error('tool', params?.name, e)
        return rpcOk(id, text(e instanceof ToolError ? e.message : pgErr(e), true))
      }
    }
    default: return rpcErr(id, -32601, `Method not found: ${method}`)
  }
}

// ------------------------------------------------------------------ HTTP
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  const url = new URL(req.url)
  const path = url.pathname.replace(/^\/functions\/v1\/mcp/, '').replace(/^\/mcp/, '').replace(/\/$/, '') || '/'
  const URL_ = Deno.env.get('SUPABASE_URL')!, ANON = Deno.env.get('SUPABASE_ANON_KEY')!

  if (req.method === 'GET' && path === '/') return json({ name: 'dentosys-mcp', transport: 'streamable-http', auth: 'Bearer <Supabase access token>; get one from POST /login', tools: TOOLS.map((t) => t.name) })
  if (req.method === 'DELETE') return new Response(null, { status: 204, headers: cors })

  if (req.method === 'POST' && (path === '/login' || path === '/refresh')) {
    const b = await req.json().catch(() => ({}))
    const auth = createClient(URL_, ANON, { auth: { persistSession: false } })
    const { data, error } = path === '/login'
      ? await auth.auth.signInWithPassword({ email: String(b.email || ''), password: String(b.password || '') })
      : await auth.auth.refreshSession({ refresh_token: String(b.refresh_token || '') })
    if (error || !data.session) return json({ error: error?.message || 'Sign-in failed' }, 401)
    const s = data.session
    return json({ access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at, token_type: 'bearer' })
  }

  if (req.method !== 'POST' || path !== '/') return json({ error: 'Not found' }, 404)

  const authHeader = req.headers.get('Authorization') || ''
  const unauth = () => new Response(JSON.stringify(rpcErr(null, -32001, 'Sign in required: send "Authorization: Bearer <access token>" (POST /login returns one).')), {
    status: 401, headers: { ...cors, 'Content-Type': 'application/json', 'WWW-Authenticate': 'Bearer realm="dentosys"' },
  })
  if (!/^Bearer\s+\S+/i.test(authHeader)) return unauth()
  const sb = createClient(URL_, ANON, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false, autoRefreshToken: false } })
  const { data: u, error: uErr } = await sb.auth.getUser()
  if (uErr || !u?.user) return unauth()

  let body: unknown
  try { body = await req.json() } catch { return json(rpcErr(null, -32700, 'Parse error'), 400) }
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => handleRpc(m, sb, authHeader)))).filter((x) => x !== null)
    return out.length ? json(out) : new Response(null, { status: 202, headers: cors })
  }
  const res = await handleRpc(body, sb, authHeader)
  return res ? json(res) : new Response(null, { status: 202, headers: cors })
})
