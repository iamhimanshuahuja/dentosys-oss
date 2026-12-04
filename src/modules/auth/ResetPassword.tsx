/* Landing page for the "Forgot password?" email. Supabase signs the user in from the link; they then choose a new password. */
import { useNavigate } from 'react-router-dom'
import { useSession } from '@/app/session'
import { Logo } from '@/components/ui/Logo'
import { Button, Card } from '@/components/ui/core'
import { ChangePasswordCard } from '@/components/ChangePassword'
import { Splash } from '@/App'

export default function ResetPassword() {
  const nav = useNavigate()
  const { session, loading } = useSession()
  if (loading) return <Splash />
  return (
    <div className="grid min-h-dvh place-items-center p-5">
      <div className="app-backdrop" />
      <div className="w-full max-w-md space-y-4">
        <div className="flex justify-center"><Logo /></div>
        {session ? (
          <>
            <p className="text-center text-sm text-ink-2">Choose a new password for <b>{session.user.email}</b>.</p>
            <ChangePasswordCard title="Set a new password" cta="Save and continue" onDone={() => nav('/app', { replace: true })} />
          </>
        ) : (
          <Card className="space-y-3 p-6 text-center">
            <div className="text-lg font-medium">This reset link has expired</div>
            <p className="text-sm text-ink-2">Reset links work once and for a limited time. Request a new one from the sign-in page.</p>
            <Button variant="primary" onClick={() => nav('/app/login')}>Back to sign in</Button>
          </Card>
        )}
      </div>
    </div>
  )
}
