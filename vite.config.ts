import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'

/**
 * Two entry points:
 *  - index.html  → SEO marketing site (static, pre-rendered HTML — crawlable by Google)
 *  - app.html    → the React SPA (/app, /portal, /hq, /book/:slug, /display/:id, /checkin/:id)
 * In dev, SPA paths are rewritten to app.html (production uses netlify.toml / vercel.json rewrites).
 */
const SPA_PREFIXES = ['/app', '/portal', '/hq', '/book', '/display', '/checkin', '/d', '/c', '/p', '/status', '/privacy/', '/clinic/']
function spaRewrite(): Plugin {
  return {
    name: 'dentosys-spa-rewrite',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const url = req.url ?? '/'
        if (SPA_PREFIXES.some((p) => (p.endsWith("/") ? url.startsWith(p) && url.length > p.length : url === p || url.startsWith(`${p}/`) || url.startsWith(`${p}?`))) && !url.includes('.')) req.url = '/app.html'
        next()
      })
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, _res, next) => {
        const url = req.url ?? '/'
        if (SPA_PREFIXES.some((p) => (p.endsWith("/") ? url.startsWith(p) && url.length > p.length : url === p || url.startsWith(`${p}/`))) && !url.includes('.')) req.url = '/app.html'
        next()
      })
    },
  }
}

/**
 * Microsoft Clarity (optional). Set VITE_CLARITY_ID to your Clarity project id and the snippet is added to both pages;
 * leave it unset and no analytics script is shipped. App text is masked either way (data-clarity-mask in app.html).
 */
function clarity(id: string | undefined): Plugin {
  const clean = (id ?? '').trim()
  const snippet = /^[a-z0-9]{6,20}$/i.test(clean)
    ? `<script type="text/javascript">!function(t,e,i,a,n,s,c){t[i]=t[i]||function(){(t[i].q=t[i].q||[]).push(arguments)},(s=e.createElement(a)).async=1,s.src="https://www.clarity.ms/tag/${clean}",(c=e.getElementsByTagName(a)[0]).parentNode.insertBefore(s,c)}(window,document,"clarity","script"),window.clarity("set","spa",!0),window.clarity("set","allowAllDomains",!0),window.clarity("set","disableExtractionStrictMode",!0),window.clarity("set","excludeMutations",!1)</script>`
    : ''
  return {
    name: 'dentosys-clarity',
    transformIndexHtml: (html) => html.replace(/<!-- %CLARITY%[^>]*-->/, snippet),
  }
}

export default defineConfig(({ mode }) => ({
  envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
  plugins: [react(), tailwindcss(), spaRewrite(), clarity(loadEnv(mode, process.cwd(), ['VITE_']).VITE_CLARITY_ID)],
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  build: {
    rollupOptions: {
      input: { site: path.resolve(__dirname, 'index.html'), app: path.resolve(__dirname, 'app.html') },
      output: {
        manualChunks(id: string) {
          if (id.includes('node_modules')) {
            if (id.includes('supabase')) return 'supabase'
            if (id.includes('framer-motion') || id.includes('motion-dom') || id.includes('motion-utils')) return 'motion'
            if (id.includes('date-fns')) return 'date'
            if (id.includes('react')) return 'react'
          }
        },
      },
    },
  },
}))
