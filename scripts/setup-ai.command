#!/bin/bash
# DentoSys — set up the AI assistant on Supabase (double-click on a Mac, or run in Terminal).
#   1. stores your AI provider settings as Edge Function secrets (AI_PROVIDER / AI_API_KEY / AI_MODEL / AI_BASE_URL)
#   2. deploys the `ai` Edge Function
# Values are read at run time from an env file (default: this project's git-ignored .env; override with AI_ENV=/path/to/.env).
# Needed in that file: SUPABASE_PROJECT_REF, AI_API_KEY; optional AI_PROVIDER (anthropic | openai | gemini), AI_MODEL, AI_BASE_URL.
# The Supabase CLI needs a personal access token: SUPABASE_ACCESS_TOKEN in .env, or you are asked once and it is saved there.
set -euo pipefail
cd "$(dirname "$0")/.."
DS_ENV=".env"
AI_ENV="${AI_ENV:-$DS_ENV}"
[ -f "$AI_ENV" ] || { echo "Can't find $AI_ENV (copy .env.example to .env and fill it in, or set AI_ENV=/path/to/.env)"; exit 1; }
get() { [ -f "$2" ] && grep -E "^$1=" "$2" | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' || true; }

PROJECT_REF="${SUPABASE_PROJECT_REF:-$(get SUPABASE_PROJECT_REF "$DS_ENV")}"
if [ -z "$PROJECT_REF" ]; then
  URL="$(get NEXT_PUBLIC_SUPABASE_URL "$DS_ENV")"; [ -n "$URL" ] || URL="$(get VITE_SUPABASE_URL "$DS_ENV")"
  PROJECT_REF="$(printf '%s' "$URL" | sed -nE 's#^https://([a-z0-9]+)\.supabase\.co.*#\1#p')"
fi
[ -n "$PROJECT_REF" ] || { echo "Set SUPABASE_PROJECT_REF (or NEXT_PUBLIC_SUPABASE_URL) in $DS_ENV"; exit 1; }

AI_PROVIDER="$(get AI_PROVIDER "$AI_ENV")"; AI_API_KEY="$(get AI_API_KEY "$AI_ENV")"
AI_MODEL="$(get AI_MODEL "$AI_ENV")"; AI_BASE_URL="$(get AI_BASE_URL "$AI_ENV")"
[ -n "$AI_API_KEY" ] || { echo "AI_API_KEY is empty in $AI_ENV"; exit 1; }

SB="npx -y supabase@latest"
can_see() { SUPABASE_ACCESS_TOKEN="$1" $SB projects list 2>/dev/null | grep -q "$PROJECT_REF"; }

TOKEN="${SUPABASE_ACCESS_TOKEN:-$(get SUPABASE_ACCESS_TOKEN "$DS_ENV")}"
if [ -z "$TOKEN" ] || ! can_see "$TOKEN"; then
  echo
  echo "The Supabase CLI needs a personal access token from the account that owns project $PROJECT_REF:"
  echo "  1. Opening https://supabase.com/dashboard/account/tokens (sign in with that account)"
  echo "  2. Generate new token → name it 'dentosys-cli' → copy it"
  open "https://supabase.com/dashboard/account/tokens" 2>/dev/null || xdg-open "https://supabase.com/dashboard/account/tokens" 2>/dev/null || true
  while :; do
    read -r -s -p "Paste the token (starts with sbp_) and press Enter: " TOKEN; echo
    if can_see "$TOKEN"; then break; fi
    echo "That token can't see project $PROJECT_REF. Check the account and try again."
  done
  { echo; echo "# Supabase personal access token: CLI / setup scripts only, never used in src/"; echo "SUPABASE_ACCESS_TOKEN=$TOKEN"; } >> "$DS_ENV"
  echo "Saved to .env (git-ignored) for next time."
fi
export SUPABASE_ACCESS_TOKEN="$TOKEN"

echo "→ Setting AI secrets (${AI_PROVIDER:-anthropic}${AI_MODEL:+, $AI_MODEL})"
ARGS=("AI_PROVIDER=${AI_PROVIDER:-anthropic}" "AI_API_KEY=$AI_API_KEY")
[ -n "$AI_MODEL" ] && ARGS+=("AI_MODEL=$AI_MODEL")
[ -n "$AI_BASE_URL" ] && ARGS+=("AI_BASE_URL=$AI_BASE_URL")
$SB secrets set --project-ref "$PROJECT_REF" "${ARGS[@]}" >/dev/null

echo "→ Deploying the ai Edge Function"
$SB functions deploy ai --project-ref "$PROJECT_REF" --use-api

echo
echo "✅ AI assistant is live. Open a patient → Quick look → Generate AI brief, or click “Ask AI” in the top bar."
read -r -p "Press Enter to close…" _ || true
