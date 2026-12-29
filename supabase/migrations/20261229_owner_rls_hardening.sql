-- ============================================================================
-- Migration: Studio Owner RLS Hardening (Security Pass #2)
-- Replaces generic `auth.uid() is not null` / `using (true)` admin policies
-- with an explicit `public.is_studio_owner()` check pinned to the owner's
-- Supabase Auth UUID. Keeps all public read & newsletter signup flows intact,
-- and makes the database safe for future V2.0 paid-reader accounts.
-- ============================================================================

create or replace function public.is_studio_owner()
returns boolean
language sql
stable
as $$
  select auth.uid() = 'c582259c-8171-4e05-b69d-a91ba1270333'::uuid;
$$;

-- ----------------------------------------------------------------------------
-- 1. Newsletter Tables (subscribers, newsletter_broadcasts, deliveries)
-- ----------------------------------------------------------------------------
drop policy if exists "Authenticated studio user manages subscribers" on public.subscribers;
drop policy if exists "Allow author view subscribers" on public.subscribers;
create policy "Studio owner manages subscribers"
  on public.subscribers
  for all
  to authenticated
  using (public.is_studio_owner())
  with check (public.is_studio_owner());

drop policy if exists "Authenticated studio user reads newsletter_broadcasts" on public.newsletter_broadcasts;
create policy "Studio owner reads newsletter_broadcasts"
  on public.newsletter_broadcasts
  for select
  to authenticated
  using (public.is_studio_owner());

drop policy if exists "Authenticated studio user reads newsletter_deliveries" on public.newsletter_broadcast_deliveries;
create policy "Studio owner reads newsletter_deliveries"
  on public.newsletter_broadcast_deliveries
  for select
  to authenticated
  using (public.is_studio_owner());

-- ----------------------------------------------------------------------------
-- 2. Personal Dispatch Reader Tables
-- ----------------------------------------------------------------------------
drop policy if exists "Authenticated studio user manages dispatch_sources" on public.dispatch_sources;
create policy "Studio owner manages dispatch_sources"
  on public.dispatch_sources
  for all
  to authenticated
  using (public.is_studio_owner())
  with check (public.is_studio_owner());

drop policy if exists "Authenticated studio user manages dispatch_posts" on public.dispatch_posts;
create policy "Studio owner manages dispatch_posts"
  on public.dispatch_posts
  for all
  to authenticated
  using (public.is_studio_owner())
  with check (public.is_studio_owner());

drop policy if exists "Authenticated studio user manages dispatch_candidates" on public.dispatch_candidates;
create policy "Studio owner manages dispatch_candidates"
  on public.dispatch_candidates
  for all
  to authenticated
  using (public.is_studio_owner())
  with check (public.is_studio_owner());

do $$
begin
  if to_regclass('public.dispatch_wildcards') is not null then
    execute 'drop policy if exists "Authenticated studio user manages dispatch_wildcards" on public.dispatch_wildcards';
    execute 'drop policy if exists "Studio owner manages dispatch_wildcards" on public.dispatch_wildcards';
    execute $pol$
      create policy "Studio owner manages dispatch_wildcards"
        on public.dispatch_wildcards
        for all
        to authenticated
        using (public.is_studio_owner())
        with check (public.is_studio_owner())
    $pol$;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 3. Editorial Media Library & Storage Bucket
-- ----------------------------------------------------------------------------
drop policy if exists "Authenticated users can manage editorial media" on public.editorial_media;
create policy "Studio owner manages editorial media"
  on public.editorial_media
  for all
  to authenticated
  using (public.is_studio_owner())
  with check (public.is_studio_owner());

drop policy if exists "Authenticated users can manage entry media junction" on public.entry_media;
create policy "Studio owner manages entry media junction"
  on public.entry_media
  for all
  to authenticated
  using (public.is_studio_owner())
  with check (public.is_studio_owner());

drop policy if exists "Authenticated manage editorial-media" on storage.objects;
create policy "Studio owner manages editorial-media storage"
  on storage.objects
  for all
  to authenticated
  using (bucket_id = 'editorial-media' and public.is_studio_owner())
  with check (bucket_id = 'editorial-media' and public.is_studio_owner());
