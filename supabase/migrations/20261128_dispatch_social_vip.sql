-- ============================================================================
-- Migration: V1.5 Social VIP Aggregator (Bluesky, Threads & X)
-- Adds `source_type` ('blog' | 'newsletter' | 'social') to `public.dispatch_sources`
-- so short-form social updates can be filtered separately from long-form essays
-- and bundled into a "Social Dispatches" section in the daily digest.
-- ============================================================================

alter table public.dispatch_sources
  add column if not exists source_type text not null default 'blog'
    check (source_type in ('blog', 'newsletter', 'social'));

create index if not exists idx_dispatch_sources_source_type
  on public.dispatch_sources(source_type);

-- Backfill existing email/Substack/Patreon sources as 'newsletter'
update public.dispatch_sources
set source_type = 'newsletter'
where source_type = 'blog'
  and (
    capture_method = 'email'
    or site_url ilike '%substack.com%'
    or site_url ilike '%patreon.com%'
    or feed_url ilike '%substack.com%'
    or feed_url ilike '%patreon.com%'
  );

-- Backfill any existing Bluesky / Threads / X / Mastodon feeds as 'social'
update public.dispatch_sources
set source_type = 'social'
where site_url ilike '%bsky.app%'
   or feed_url ilike '%bsky.app%'
   or site_url ilike '%threads.net%'
   or site_url ilike '%threads.com%'
   or site_url ilike '%x.com/%'
   or site_url ilike '%twitter.com/%'
   or feed_url ilike '%nitter%'
   or feed_url ilike '%xcancel%'
   or feed_url ilike '%rsshub.app/twitter%'
   or feed_url ilike '%rsshub.app/threads%'
   or feed_url ilike '%rsshub.app/bsky%';
