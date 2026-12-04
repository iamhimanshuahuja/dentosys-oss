/* Settings → Clinic website. The clinic's public page at /clinic/<slug> (served as HTML to Google by the Edge Function
   `clinic-page`, migration 0031): publish switch, Google readiness checklist, content, photos, branch details and a live
   preview of the draft rendered by the same function the public page uses. */
import { useMemo, useRef, useState } from 'react'
import { Check, Circle, Copy, ExternalLink, Globe, ImagePlus, Loader2, MapPin, Monitor, Smartphone, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/data'
import { useTenant } from '@/app/tenant'
import { defaultFeatureConfig, featureByKey } from '@/config/features'
import { fileToDataUrl } from '@/lib/image'
import { useList } from '@/lib/hooks'
import { treatsPatients } from '@/config/permissions'
import { appUrl } from '@/modules/print/share'
import { renderClinicSite, slugify, mapCoords, type ClinicSite, type SiteConfig } from '@/site/clinicPage'
import { Badge, Button, Card, PageHeader, Progress } from '@/components/ui/core'
import { FieldGrid, Input, Label, Toggle } from '@/components/ui/form'
import { Tabs } from '@/components/ui/overlay'
import type { Clinic } from '@/data/types'

const MAX_PHOTOS = 12
type Branch = Pick<Clinic, 'locality' | 'pincode' | 'state' | 'map_url'>

export default function ClinicWebsite() {
  const { org, features, clinics, members } = useTenant()
  const row = features.clinic_page
  const saved = { ...defaultFeatureConfig(featureByKey.clinic_page), ...(row?.config ?? {}) } as Record<string, unknown>
  const [draft, setDraft] = useState<Record<string, unknown> | null>(null)
  const cfg = draft ?? saved
  const [branchDraft, setBranchDraft] = useState<Record<string, Branch>>({})
  const [busy, setBusy] = useState(false)
  const [view, setView] = useState<'phone' | 'desktop'>('phone')
  const fileRef = useRef<HTMLInputElement>(null)
  const active = clinics.filter((c) => c.is_active)
  const roles = useList('roles').rows
  const base = `${appUrl(org)}/clinic/${org?.slug ?? ''}`
  const photos = (cfg.photos as string[] | undefined) ?? []

  const writeConfig = async (config: Record<string, unknown>) => {
    if (row) await db.table('org_features').update(row.id, { config })
    else await db.table('org_features').insert({ org_id: org!.id, feature_key: 'clinic_page', enabled: true, config })
  }
  const save = async () => {
    setBusy(true)
    try {
      await writeConfig({ ...saved, ...draft })
      for (const [id, patch] of Object.entries(branchDraft)) await db.table('clinics').update(id, patch)
      setDraft(null); setBranchDraft({}); toast.success('Clinic website saved')
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  const publish = async (on: boolean) => {
    try { await writeConfig({ ...saved, published: on }); if (draft) setDraft({ ...draft, published: on }); toast.success(on ? 'Your page is live. Google usually lists new pages within 3 to 14 days.' : 'Page hidden from the internet') }
    catch (e) { toast.error((e as Error).message) }
  }
  const addPhotos = async (files: FileList | null) => {
    if (!files?.length) return
    const room = MAX_PHOTOS - photos.length; if (room <= 0) return toast.error(`Up to ${MAX_PHOTOS} photos`)
    setBusy(true)
    try {
      const added: string[] = []
      for (const f of [...files].slice(0, room)) {
        const data = await fileToDataUrl(f, 1600, 'image/jpeg')
        const path = `${org!.id}/site/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`
        const up = await db.storage.upload('site-media', path, await (await fetch(data)).blob())
        added.push(db.storage.publicUrl('site-media', path) || up.url)
      }
      const next = { ...cfg, photos: [...photos, ...added] }
      await writeConfig({ ...saved, photos: next.photos }); setDraft(draft ? next : null)
      toast.success(`${added.length} photo${added.length === 1 ? '' : 's'} added`)
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false); if (fileRef.current) fileRef.current.value = '' }
  }
  const removePhoto = async (u: string) => {
    const next = photos.filter((p) => p !== u)
    await writeConfig({ ...saved, photos: next }); if (draft) setDraft({ ...draft, photos: next })
    const m = u.match(/\/site-media\/(.+)$/); if (m) void db.storage.remove('site-media', decodeURIComponent(m[1]!)).catch(() => undefined)
  }
  const movePhoto = async (i: number) => { // make it the main photo
    const next = [photos[i]!, ...photos.filter((_, j) => j !== i)]
    await writeConfig({ ...saved, photos: next }); if (draft) setDraft({ ...draft, photos: next })
  }

  const branch = (c: Clinic): Clinic => ({ ...c, ...(branchDraft[c.id] ?? {}) })
  const setBranch = (c: Clinic, k: keyof Branch, v: string) => setBranchDraft({ ...branchDraft, [c.id]: { ...(branchDraft[c.id] ?? {}), [k]: v } })

  // live preview of the draft, rendered exactly like the public page
  const site: ClinicSite | null = org ? {
    org: { name: org.name, slug: org.slug, logo_url: org.logo_url, accent: org.settings?.brand?.accent },
    site: cfg as SiteConfig, booking: !!features.online_booking?.enabled, privacy: !!features.privacy?.enabled,
    review_url: String((features.reviews?.config as Record<string, unknown> | undefined)?.review_url ?? '') || null,
    clinics: active.map((c) => { const b = branch(c); return { id: b.id, slug: slugify(b.name), name: b.name, city: b.city, address: b.address, locality: b.locality, pincode: b.pincode, state: b.state, map_url: b.map_url, phone: b.phone, email: b.email, working_hours: b.working_hours } }),
    doctors: members.filter((m) => m.is_active !== false && treatsPatients(m, roles.find((r) => r.id === m.role_id)) && m.full_name).map((m) => ({ name: m.full_name!, title: m.title, specialization: m.specialization, qualifications: m.qualifications, visiting: m.is_visiting, clinic_ids: m.clinic_ids })),
  } : null
  const preview = useMemo(() => { const r = site && renderClinicSite(site, { origin: appUrl(org), slug: org!.slug, preview: true }); return r && r.status === 200 ? r.html : '' }, [JSON.stringify(site)]) // eslint-disable-line react-hooks/exhaustive-deps

  // Google readiness
  const bs = active.map(branch)
  const about = String(cfg.about ?? '').trim()
  const checks: { ok: boolean; label: string; fix: string }[] = [
    { ok: !!saved.published, label: 'Page is published', fix: 'Turn on "Show my page on the internet" above.' },
    { ok: bs.length > 0 && bs.every((b) => (b.address ?? '').trim().length > 10 && /\d{6}/.test(`${b.pincode ?? ''} ${b.address ?? ''}`)), label: 'Full address with PIN code', fix: 'Add the address and PIN code for every branch below.' },
    { ok: bs.length > 0 && bs.every((b) => !!(b.locality ?? '').trim()), label: 'Area or sector named', fix: 'Fill in "Area / locality", e.g. Sector 21. People search "dentist in Sector 21".' },
    { ok: bs.length > 0 && bs.every((b) => !!mapCoords(b.map_url) || /^https:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|g\.page|www\.google\.[a-z.]+\/maps)/.test(b.map_url ?? '')), label: 'Google Maps link for every branch', fix: 'In Google Maps open your clinic, tap Share, copy the link and paste it below.' },
    { ok: bs.length > 0 && bs.every((b) => !!b.phone), label: 'Phone number', fix: 'Add the branch phone in Settings → Branches.' },
    { ok: about.length >= 300, label: `About text (${about.length}/300 characters)`, fix: 'Write a few sentences in your own words about the clinic, your dentists and the area you serve.' },
    { ok: ((cfg.services as string[]) ?? []).length >= 5, label: 'At least 5 treatments listed', fix: 'Add the treatments you offer, in the words patients search for.' },
    { ok: photos.length >= 3, label: `At least 3 photos (${photos.length})`, fix: 'Add photos of the front of the clinic, the reception and a treatment room.' },
    { ok: ((cfg.areas as string[]) ?? []).length >= 3, label: 'Nearby areas you serve', fix: 'List 3 or more sectors, colonies or towns your patients come from.' },
    { ok: !!String(cfg.gmb_url ?? '').trim(), label: 'Linked to your Google Business Profile', fix: 'Paste your Google Business Profile link, and add this page as the Website in that profile.' },
    { ok: !!features.online_booking?.enabled, label: 'Online booking on', fix: 'Turn on Online booking in Settings → Features so the page has a Book button.' },
  ]
  const score = Math.round((checks.filter((c) => c.ok).length / checks.length) * 100)
  const fields = featureByKey.clinic_page.config!.filter((f) => f.key !== 'published')
  const dirty = !!draft || Object.keys(branchDraft).length > 0
  const copy = (u: string) => { void navigator.clipboard?.writeText(u); toast.success('Link copied') }

  return (
    <div className="pb-20">
      <PageHeader title="Clinic website" subtitle="Your page on Google: timings, map, dentists, treatments and booking"
        actions={dirty ? <Button variant="primary" disabled={busy} onClick={() => void save()}>{busy ? <Loader2 className="size-4 animate-spin" /> : null}Save changes</Button> : undefined} />

      <div className="grid gap-3 lg:grid-cols-[1.25fr_1fr]">
        <Card className="p-5" data-site-status>
          <div className="flex items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-accent/15 text-accent-text"><Globe className="size-5" /></span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2"><div className="font-medium">Your clinic page</div>{saved.published ? <Badge tone="mint">Live</Badge> : <Badge>Hidden</Badge>}</div>
              <a href={base} target="_blank" rel="noopener" className="mt-0.5 block truncate text-sm text-accent-text underline-offset-2 hover:underline">{base.replace(/^https?:\/\//, '')}</a>
            </div>
            <Toggle label="Show my page on the internet" checked={!!saved.published} onChange={(v) => void publish(v)} />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button size="sm" icon={<Copy className="size-4" />} onClick={() => copy(base)}>Copy link</Button>
            <a href={base} target="_blank" rel="noopener"><Button size="sm" icon={<ExternalLink className="size-4" />}>Open page</Button></a>
            <a href={`https://wa.me/?text=${encodeURIComponent(`${org?.name}: timings, location and online booking ${base}`)}`} target="_blank" rel="noopener"><Button size="sm">Share on WhatsApp</Button></a>
          </div>
          {active.length > 1 && <div className="mt-4 space-y-1.5 text-sm"><div className="label">Branch pages</div>{active.map((c) => <div key={c.id} className="flex items-center gap-2"><MapPin className="size-3.5 shrink-0 text-muted" /><span className="min-w-0 flex-1 truncate">{c.name}</span><button type="button" className="shrink-0 text-xs text-accent-text" onClick={() => copy(`${base}/${slugify(c.name)}`)}>Copy link</button></div>)}</div>}
        </Card>

        <Card className="p-5" data-site-score>
          <div className="flex items-center justify-between gap-2"><div className="font-medium">Ready for Google</div><div className="text-xl font-medium num">{score}%</div></div>
          <Progress value={score} className="mt-2" />
          <ul className="mt-3 space-y-2 text-sm">
            {checks.map((c) => (
              <li key={c.label} className="flex gap-2">
                {c.ok ? <Check className="mt-0.5 size-4 shrink-0 text-accent-text" /> : <Circle className="mt-0.5 size-4 shrink-0 text-muted" />}
                <div className="min-w-0"><div className={c.ok ? 'text-ink-2' : ''}>{c.label}</div>{!c.ok && <div className="text-xs text-muted">{c.fix}</div>}</div>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card className="mt-3 p-5 text-sm" data-site-steps>
        <div className="font-medium">Get found on Google</div>
        <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-ink-2">
          <li>Fill in the details below until the checklist is green, then publish the page. DentoSys lists it for Google automatically.</li>
          <li>Open your <a className="text-accent-text underline" href="https://business.google.com/" target="_blank" rel="noopener">Google Business Profile</a> → Edit profile → Contact → Website, and paste <b className="font-medium text-ink">{base.replace(/^https?:\/\//, '')}</b>. This is the biggest single step for showing up in Google Maps.</li>
          <li>Use exactly the same clinic name, address and phone on Google, Practo, Justdial and this page.</li>
          <li>Ask happy patients for a Google review. Turn on <b className="font-medium text-ink">Google review requests</b> in Settings → Features to send the link after each visit.</li>
          <li>Put the link in your Instagram bio and WhatsApp Business profile, and print it on your visiting card.</li>
        </ol>
      </Card>

      <div className="mt-3 grid gap-3 xl:grid-cols-[1.1fr_1fr]">
        <div className="min-w-0 space-y-3">
          <Card className="p-5" data-site-photos>
            <div className="mb-3 flex items-center justify-between gap-2">
              <div><div className="font-medium">Photos</div><div className="text-xs text-muted">The first photo is the main picture. Clinic front, reception, treatment room, team.</div></div>
              <Button size="sm" icon={busy ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />} disabled={busy || photos.length >= MAX_PHOTOS} onClick={() => fileRef.current?.click()}>Add</Button>
              <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => void addPhotos(e.target.files)} />
            </div>
            {photos.length ? (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {photos.map((p, i) => (
                  <div key={p} className="group relative aspect-[4/3] overflow-hidden rounded-xl bg-[rgb(var(--line)/0.08)]">
                    <img src={p} alt="" className="size-full object-cover" />
                    {i === 0 ? <span className="absolute left-1.5 top-1.5 rounded-full bg-black/60 px-2 py-0.5 text-[10px] text-white">Main</span>
                      : <button type="button" className="absolute left-1.5 top-1.5 rounded-full bg-black/60 px-2 py-0.5 text-[10px] text-white" onClick={() => void movePhoto(i)}>Make main</button>}
                    <button type="button" aria-label="Remove photo" className="absolute right-1.5 top-1.5 grid size-7 place-items-center rounded-full bg-black/60 text-white" onClick={() => void removePhoto(p)}><Trash2 className="size-3.5" /></button>
                  </div>
                ))}
              </div>
            ) : <button type="button" onClick={() => fileRef.current?.click()} className="grid h-28 w-full place-items-center rounded-xl border border-dashed hairline text-sm text-muted">Add clinic photos</button>}
          </Card>

          <Card className="p-5" data-site-branches>
            <div className="font-medium">Branch address details</div>
            <div className="mb-3 text-xs text-muted">Google matches searches like "dentist in Sector 21" to the area, PIN code and map pin.</div>
            <div className="space-y-4">
              {active.map((c0) => { const c = branch(c0); return (
                <div key={c.id} className="rounded-xl border hairline p-3">
                  <div className="mb-2 text-sm font-medium">{c.name}<span className="ml-2 text-xs font-normal text-muted">{c.address || 'No address yet: add it in Settings → Branches'}</span></div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div><Label>Area / locality</Label><Input value={c.locality ?? ''} placeholder="Sector 21" onChange={(e) => setBranch(c0, 'locality', e.target.value)} /></div>
                    <div><Label>PIN code</Label><Input value={c.pincode ?? ''} inputMode="numeric" maxLength={6} placeholder="122011" onChange={(e) => setBranch(c0, 'pincode', e.target.value.replace(/\D/g, ''))} /></div>
                    <div><Label>State</Label><Input value={c.state ?? ''} placeholder="Haryana" onChange={(e) => setBranch(c0, 'state', e.target.value)} /></div>
                    <div className="sm:col-span-3"><Label help="In Google Maps open your clinic, tap Share and paste the link.">Google Maps link</Label><Input value={c.map_url ?? ''} placeholder="https://maps.app.goo.gl/…" onChange={(e) => setBranch(c0, 'map_url', e.target.value.trim())} /></div>
                  </div>
                </div>
              ) })}
            </div>
          </Card>

          <Card className="p-5" data-site-content>
            <div className="mb-3 font-medium">Page content</div>
            <FieldGrid fields={fields} values={cfg} onChange={(k, v) => setDraft({ ...cfg, [k]: v })} />
            {dirty && <div className="mt-4 flex justify-end"><Button variant="primary" disabled={busy} onClick={() => void save()}>Save changes</Button></div>}
          </Card>
        </div>

        <Card className="flex min-w-0 flex-col p-3 xl:sticky xl:top-20 xl:max-h-[calc(100dvh-6rem)]" data-site-preview>
          <div className="mb-2 flex items-center justify-between gap-2 px-2 pt-1">
            <div className="font-medium">Preview{dirty && <span className="ml-2 text-xs font-normal text-muted">unsaved changes</span>}</div>
            <Tabs size="sm" id="site-view" value={view} onChange={setView} items={[{ value: 'phone', label: <span className="flex items-center gap-1"><Smartphone className="size-3.5" />Phone</span> }, { value: 'desktop', label: <span className="flex items-center gap-1"><Monitor className="size-3.5" />Desktop</span> }]} />
          </div>
          <div className="min-h-0 flex-1 overflow-hidden rounded-xl bg-[#fafaf7]">
            {view === 'phone'
              ? <iframe title="Phone preview" srcDoc={preview} className="mx-auto block h-[640px] w-full max-w-[390px] border-0 xl:h-full xl:min-h-[640px]" />
              : <div className="h-[640px] overflow-hidden xl:h-full xl:min-h-[640px]"><iframe title="Desktop preview" srcDoc={preview} className="origin-top-left border-0" style={{ width: '200%', height: '200%', transform: 'scale(0.5)' }} /></div>}
          </div>
        </Card>
      </div>
    </div>
  )
}
