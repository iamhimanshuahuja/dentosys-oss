import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { Toaster, toast } from 'sonner'
import '@/styles/index.css'
import { SessionProvider } from '@/app/session'
import { TenantProvider } from '@/app/tenant'
import { ThemeProvider, useTheme } from '@/app/theme'
import { ConfirmProvider } from '@/components/ui/overlay'
import { App } from './App'

function Toasts() {
  const { resolved } = useTheme()
  return <Toaster theme={resolved} position="bottom-right" richColors closeButton toastOptions={{ style: { borderRadius: 16 } }} />
}

/* Safety net: any save that fails without its own error handling still tells the user why
   (permission denied, read-only view-as, network, validation from the database…). */
function friendly(e: unknown) {
  const m = (e as { message?: string })?.message ?? String(e ?? '')
  if (/row-level security|permission denied|not allowed/i.test(m)) return "You don't have permission to do that. Ask your clinic admin to update your role."
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'No internet connection — please try again.'
  if (/duplicate key/i.test(m)) return 'That already exists.'
  return m || 'Something went wrong'
}
window.addEventListener('unhandledrejection', (ev) => {
  const m = (ev.reason as { message?: string })?.message ?? ''
  if (/AbortError|ResizeObserver/i.test(m)) return
  toast.error(friendly(ev.reason))
})

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <SessionProvider>
        <TenantProvider>
          <ThemeProvider>
            <ConfirmProvider>
              <App />
              <Toasts />
            </ConfirmProvider>
          </ThemeProvider>
        </TenantProvider>
      </SessionProvider>
    </BrowserRouter>
  </React.StrictMode>,
)
