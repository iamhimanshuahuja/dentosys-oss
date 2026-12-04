#!/bin/bash
# DentoSys — build on this Mac and upload straight to Netlify (no Netlify build minutes used).
# Double-click, or run: scripts/deploy-netlify.command
# First run opens a browser once to log in to Netlify and pick your site.
# Needs NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in .env (Vite reads it during the build),
# or VITE_DATA_PROVIDER=demo for a demo build.
set -euo pipefail
cd "$(dirname "$0")/.."
grep -qE '^(NEXT_PUBLIC|VITE)_SUPABASE_URL=.+|^VITE_DATA_PROVIDER=demo' .env 2>/dev/null \
  || { echo "Add your Supabase URL and publishable key to .env first (see .env.example)."; exit 1; }
echo "→ Installing packages"; npm ci --silent
echo "→ Building"; npm run build
# Manual uploads don't read netlify.toml rules, so copy them into the build as _redirects/_headers
python3 - <<'PY'
import tomllib
t=tomllib.load(open('netlify.toml','rb'))
open('dist/_redirects','w').write(''.join(f"{r['from']}  {r['to']}  {r.get('status',301)}{'!' if r.get('force') else ''}\n" for r in t.get('redirects',[])))
open('dist/_headers','w').write(''.join(x['for']+'\n'+''.join(f"  {k}: {v}\n" for k,v in x['values'].items()) for x in t.get('headers',[])))
PY
echo "→ Uploading to Netlify (production)"
[ -f .netlify/state.json ] || npx -y netlify-cli link
npx -y netlify-cli deploy --prod --dir=dist --no-build --message "Manual deploy $(git rev-parse --short HEAD)"
echo; echo "✅ Deployed. Open your site and hard-refresh (Cmd+Shift+R)."
read -r -p "Press Enter to close…" _ || true
