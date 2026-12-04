-- 0031 clinic website: a public, Google-readable page per clinic at dentosys.in/clinic/<slug> (one page per branch when a
-- clinic has several, /clinic/<slug>/<branch>), served as plain HTML by the Netlify Edge Function `clinic-page` and listed
-- in /sitemap-clinics.xml. Content lives in the `clinic_page` feature config; the page only shows once the clinic publishes it.

-- Branch details that local search needs (area, PIN code, state, Google Maps link).
alter table public.clinics add column if not exists locality text;
alter table public.clinics add column if not exists pincode text;
alter table public.clinics add column if not exists state text;
alter table public.clinics add column if not exists map_url text;

-- URL-safe branch name: "Sunrise — MG Road" → "sunrise-mg-road"
create or replace function app.slugify(p text) returns text language sql immutable as $$
  select coalesce(nullif(trim(both '-' from regexp_replace(lower(coalesce(p, '')), '[^a-z0-9]+', '-', 'g')), ''), 'branch')
$$;

-- Public photos for the clinic page (anyone can view; staff with settings.manage add or remove them).
insert into storage.buckets (id, name, public) values ('site-media', 'site-media', true) on conflict (id) do nothing;
drop policy if exists "site_media_read" on storage.objects;
create policy "site_media_read" on storage.objects for select using (bucket_id = 'site-media');
drop policy if exists "site_media_write" on storage.objects;
create policy "site_media_write" on storage.objects for insert with check (bucket_id = 'site-media' and app.has_perm((storage.foldername(name))[1]::uuid, 'settings.manage'));
drop policy if exists "site_media_update" on storage.objects;
create policy "site_media_update" on storage.objects for update using (bucket_id = 'site-media' and app.has_perm((storage.foldername(name))[1]::uuid, 'settings.manage'));
drop policy if exists "site_media_delete" on storage.objects;
create policy "site_media_delete" on storage.objects for delete using (bucket_id = 'site-media' and app.has_perm((storage.foldername(name))[1]::uuid, 'settings.manage'));

-- Everything the public page shows, and nothing else. Null when the clinic is unknown, inactive or has not published.
create or replace function public.clinic_site(p_slug text) returns jsonb language sql stable security definer set search_path = public as $$
  select case when o.id is null then null else jsonb_build_object(
    'org', jsonb_build_object('name', o.name, 'slug', o.slug, 'logo_url', o.logo_url, 'accent', o.settings #>> '{brand,accent}'),
    'site', (select f.config - 'published' from org_features f where f.org_id = o.id and f.feature_key = 'clinic_page'),
    'clinics', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'slug', app.slugify(c.name), 'name', c.name, 'city', c.city, 'address', c.address,
        'locality', c.locality, 'pincode', c.pincode, 'state', c.state, 'map_url', c.map_url, 'phone', c.phone, 'email', c.email, 'working_hours', c.working_hours) order by c.created_at)
      from clinics c where c.org_id = o.id and c.is_active), '[]'),
    'doctors', coalesce((select jsonb_agg(jsonb_build_object('name', m.full_name, 'title', m.title, 'specialization', m.specialization,
        'qualifications', m.qualifications, 'visiting', m.is_visiting, 'clinic_ids', m.clinic_ids) order by m.is_visiting, m.created_at)
      from memberships m join roles r on r.id = m.role_id
      where m.org_id = o.id and m.is_active and m.is_clinician and coalesce(m.full_name, '') <> '' and (r.key = 'owner' or 'clinical.edit' = any (r.permissions))), '[]'),
    'booking', exists (select 1 from org_features f where f.org_id = o.id and f.feature_key = 'online_booking' and f.enabled),
    'privacy', exists (select 1 from org_features f where f.org_id = o.id and f.feature_key = 'privacy' and f.enabled),
    'review_url', (select f.config ->> 'review_url' from org_features f where f.org_id = o.id and f.feature_key = 'reviews'),
    'updated_at', greatest(o.updated_at, (select max(f.updated_at) from org_features f where f.org_id = o.id and f.feature_key = 'clinic_page'))
  ) end
  from organizations o
  where o.slug = lower(p_slug) and o.status in ('trial', 'active')
    and exists (select 1 from org_features f where f.org_id = o.id and f.feature_key = 'clinic_page' and f.enabled and coalesce((f.config ->> 'published')::boolean, false))
$$;

-- Every published clinic page, for the sitemap Google reads.
create or replace function public.clinic_sitemap() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('slug', o.slug, 'updated_at', greatest(o.updated_at, f.updated_at),
      'branches', (select coalesce(jsonb_agg(app.slugify(c.name) order by c.created_at), '[]') from clinics c where c.org_id = o.id and c.is_active)) order by o.slug), '[]')
  from organizations o join org_features f on f.org_id = o.id and f.feature_key = 'clinic_page' and f.enabled and coalesce((f.config ->> 'published')::boolean, false)
  where o.status in ('trial', 'active')
$$;

grant execute on function public.clinic_site(text) to anon, authenticated;
grant execute on function public.clinic_sitemap() to anon, authenticated;
