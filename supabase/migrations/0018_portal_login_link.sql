-- ════════════════════════════════════════════════════════════════════════════
-- 0018 · Clinic-specific patient login link  (dentosys.in/p/<portal_key>)
--   • each clinic gets an opaque random key (not the slug or id) → it can be printed as a QR and revoked by generating a new one
--   • public.public_portal(key) returns only what a login page needs to look like the clinic: name, logo, theme, branches
--   • the public booking page (public_clinic / public_slots / public_book) is NOT touched
-- ════════════════════════════════════════════════════════════════════════════

alter table public.organizations add column if not exists portal_key text not null default app.token();
create unique index if not exists organizations_portal_key_key on public.organizations (portal_key);

create or replace function public.public_portal(key text) returns jsonb language sql stable security definer set search_path = public as $$
  select case when o.id is null then null else jsonb_build_object(
    'org', jsonb_build_object('id', o.id, 'name', o.name, 'slug', o.slug, 'logo_url', o.logo_url,
                              'settings', jsonb_build_object('brand', o.settings -> 'brand')),
    'clinics', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'city', c.city, 'address', c.address, 'phone', c.phone) order by c.name)
                         from clinics c where c.org_id = o.id and c.is_active), '[]'),
    'portal_enabled', coalesce((select f.enabled from org_features f where f.org_id = o.id and f.feature_key = 'patient_portal'), true)
  ) end
  from organizations o where o.portal_key = public_portal.key and o.status in ('trial','active')
$$;
grant execute on function public.public_portal(text) to anon, authenticated;
