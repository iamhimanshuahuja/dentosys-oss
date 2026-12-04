/* Settings → Patient portal: the clinic's own login link + QR, how the login page looks, and link rotation. */
import { Link } from 'react-router-dom'
import { ExternalLink, KeyRound, MapPin, Monitor, Moon, Sun } from 'lucide-react'
import { toast } from 'sonner'
import { useTenant } from '@/app/tenant'
import { ACCENTS } from '@/app/theme'
import { cn, initials } from '@/lib/utils'
import { appUrl } from '@/modules/print/share'
import { QRShareCard } from '@/components/QRCode'
import { Button, Card, CardHeader, PageHeader } from '@/components/ui/core'
import { useConfirm } from '@/components/ui/overlay'

export default function PortalSettings() {
  const { org, clinics, updateOrg } = useTenant()
  const confirm = useConfirm()
  if (!org) return null
  const brand = org.settings.brand
  const accent = ACCENTS[brand.accent] ?? ACCENTS.lime
  const link = org.portal_key ? `${appUrl(org)}/p/${org.portal_key}` : ''

  const setTheme = async (theme: 'dark' | 'light' | 'system') => { await updateOrg({ settings: { ...org.settings, brand: { ...brand, theme } } }); toast.success('Portal appearance saved') }
  const rotate = async () => {
    if (!(await confirm({ title: 'Generate a new portal link?', body: 'The current link and any printed QR codes will stop working. Patients can still sign in from the new link.', confirm: 'Generate new link', danger: true }))) return
    await updateOrg({ portal_key: crypto.randomUUID().replace(/-/g, '') }); toast.success('New link generated. Download the new QR.')
  }

  return (
    <div>
      <PageHeader title="Patient portal" subtitle="Your clinic's own login page: scanning the QR opens your clinic directly, with your logo, branches and colours." actions={link ? <a href={link} target="_blank" rel="noreferrer"><Button icon={<ExternalLink className="size-4" />}>Open login page</Button></a> : undefined} />
      <div className="space-y-3">
        {link
          ? <QRShareCard title="Patient portal link & QR" subtitle="Patients land on your login page and go straight to your clinic, even if their number is also registered at another clinic" url={link} filename={`${org.slug}-portal-qr`} posterTitle={org.name} posterSubtitle="Scan to see your visits, prescriptions & bills" />
          : <Card className="p-5 text-sm text-muted">The portal link isn't available yet. Apply database migration 0018.</Card>}

        <div className="grid gap-3 xl:grid-cols-2">
          <Card className="pb-5">
            <CardHeader title="What patients see" subtitle="Your logo, name and branches, in your accent colour" />
            <div className="px-5 pt-4">
              <div className="rounded-2xl border hairline p-5 text-center">
                {org.logo_url
                  ? <img src={org.logo_url} alt="" className="mx-auto size-14 rounded-xl bg-white object-contain p-1" />
                  : <div className="mx-auto grid size-14 place-items-center rounded-xl text-lg font-semibold" style={{ background: `rgb(${accent.rgb})`, color: `rgb(${accent.ink})` }}>{initials(org.name)}</div>}
                <div className="mt-3 font-medium">{org.name}</div>
                <div className="text-xs text-muted">Patient portal · visits, prescriptions &amp; bills</div>
                <div className="mt-3 space-y-1.5 text-left">
                  {clinics.slice(0, 3).map((c) => <div key={c.id} className="flex items-start gap-2 rounded-xl border hairline p-2 text-xs"><MapPin className="mt-0.5 size-3.5 shrink-0" style={{ color: `rgb(${accent.rgb})` }} /><span><span className="font-medium">{c.name}</span>{c.address && <span className="block text-muted">{c.address}</span>}</span></div>)}
                </div>
                <div className="mt-4 rounded-full py-2 text-sm font-medium" style={{ background: `rgb(${accent.rgb})`, color: `rgb(${accent.ink})` }}>Send OTP</div>
              </div>
              <p className="mt-3 text-xs text-muted">Logo comes from <Link className="text-accent-text hover:underline" to="/app/settings/print">Prints &amp; letterhead</Link>, branches from <Link className="text-accent-text hover:underline" to="/app/settings/branches">Clinic profile</Link>, accent colour ({accent.label}) from <Link className="text-accent-text hover:underline" to="/app/settings/branding">Branding &amp; theme</Link>.</p>
            </div>
          </Card>

          <div className="space-y-3">
            <Card className="pb-5">
              <CardHeader title="Login page appearance" subtitle="Dark or light for patients opening your link" />
              <div className="grid grid-cols-3 gap-3 px-5 pt-4">
                {([['dark', 'Dark', <Moon key="d" className="size-5" />], ['light', 'Light', <Sun key="l" className="size-5" />], ['system', 'Follow device', <Monitor key="s" className="size-5" />]] as const).map(([k, l, icon]) => (
                  <button key={k} onClick={() => void setTheme(k)} className={cn('flex flex-col items-center gap-2 rounded-2xl border p-4 text-sm transition', (brand.theme ?? 'dark') === k ? 'border-transparent bg-accent text-accent-ink' : 'hairline text-ink-2 hover:text-ink')}>{icon}{l}</button>
                ))}
              </div>
            </Card>
            <Card className="pb-5">
              <CardHeader title="Link security" subtitle="The link holds a random key, not your clinic name or id" />
              <div className="space-y-3 px-5 pt-4 text-sm text-ink-2">
                <p>If a printed QR leaks or you want to retire old posters, generate a new link. The old one stops working immediately. Your online booking link is not affected.</p>
                <Button icon={<KeyRound className="size-4" />} onClick={() => void rotate()}>Generate new link</Button>
              </div>
            </Card>
          </div>
        </div>
      </div>
    </div>
  )
}
