import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Button } from '@/components/ui/core'

/** A stale/missing lazy chunk (usually right after a deploy) or a flaky network. */
export const isChunkError = (e: unknown) =>
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk [\w-]+ failed|ChunkLoadError/i.test(
    String((e as Error)?.message ?? e),
  )

const RELOAD_KEY = 'dentosys:chunk-reload'

/** Reload once to pick up the new build; a second failure within 20 s falls through to the error screen. */
export function reloadOnceForChunk(): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0)
    if (Date.now() - last < 20_000) return false
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
  } catch { /* storage blocked: just reload */ }
  window.location.reload()
  return true
}

interface Props { children: ReactNode; /** change this (e.g. the pathname) to clear a previous error */ resetKey?: string }
interface State { error: Error | null }

/** Stops one broken screen from blanking the whole app. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }
  static getDerivedStateFromError(error: Error): State { return { error } }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[dentosys] screen crashed', error, info.componentStack)
    if (isChunkError(error)) reloadOnceForChunk()
  }
  componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null })
  }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="grid min-h-[60dvh] place-items-center p-6">
        <div className="card max-w-md p-6 text-center">
          <div className="text-lg font-medium">Something went wrong on this screen</div>
          <p className="mt-2 text-sm text-ink-2">
            {isChunkError(this.state.error) ? 'A new version of DentoSys was released. Reload to get it.' : 'Your data is safe. Try again, or reload the page.'}
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <Button onClick={() => this.setState({ error: null })}>Try again</Button>
            <Button variant="primary" onClick={() => window.location.reload()}>Reload</Button>
          </div>
        </div>
      </div>
    )
  }
}
