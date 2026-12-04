# DentoSys MCP server

Remote MCP server (Streamable HTTP, stateless) implemented as the Supabase Edge Function `supabase/functions/mcp`,
reverse-proxied by Netlify so clients use **`https://dentosys.in/mcp`** (edge function `netlify/edge-functions/mcp-proxy.ts`).

## Mode: READ-ONLY by default
Writes are off unless the Edge Function secret `MCP_ALLOW_WRITES=true` is set. In read-only mode the write tools
(`create_record`, `create_records`, `update_record`, `delete_record`) are not even listed, and `call_function` refuses
state-changing functions (`send_message`, `next_number`, `send_coupon`, …). Allowed: `whoami`, `list_tables`, `list_records`,
`get_record`, `ask_ai`, and the read-only functions (`check_coupon`, `ai_quota`, `message_delivery`, `hq_system_status`, `hq_message_delivery`).

To enable writes later: `supabase secrets set MCP_ALLOW_WRITES=true --project-ref <project-ref>` (no redeploy needed beyond a cold start).

## How it stays safe
- The caller's own Supabase JWT is forwarded to PostgREST, so **RLS and the permission map (0002_security.sql) apply exactly as in the app**. The service role is never used.
- Clinic users see only their organisation. The super admin additionally sees HQ tables (leads, platform_settings, …).
- When writes are enabled they are audited by the existing DB triggers under the signed-in user. `audit_logs`, `ai_usage`, `ai_chat_logs`, `ai_summaries`, `message_logs` stay read-only through MCP.
- `ask_ai` calls the existing `ai` function with the caller's JWT, so quota, scope and logging still apply.

## Deploy
```bash
supabase functions deploy mcp --project-ref <project-ref> --no-verify-jwt
```
(The function validates the token itself with `auth.getUser`; `--no-verify-jwt` lets it return proper MCP 401s and serve `/login`.)
Then push the repo so Netlify picks up the `/mcp` proxy rule.

## Smoke test
```bash
curl -s https://dentosys.in/mcp                      # info document
curl -s https://dentosys.in/mcp/login -H 'content-type: application/json' \
  -d '{"email":"you@clinic.in","password":"…"}'     # → access_token, refresh_token
curl -s https://dentosys.in/mcp -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```
Or use MCP Inspector: `npx @modelcontextprotocol/inspector` → Streamable HTTP → `https://dentosys.in/mcp` with the Authorization header.

## Connect (Claude Code)
```bash
claude mcp add --transport http dentosys https://dentosys.in/mcp --header "Authorization: Bearer <access_token>"
```
Access tokens last about an hour; `POST /mcp/refresh {refresh_token}` returns a new one.

## Limitations / next steps
- Static bearer tokens only. Claude Desktop's custom-connector UI expects OAuth 2.1 (follow-up: Supabase Auth OAuth server + `/.well-known/oauth-protected-resource`).
- `list_records` returns `select *`; no joins.
- No custom rate limiting beyond Supabase's.
