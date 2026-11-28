-- ============================================================================
-- Migration: V1.1 Homepage Blogroll Crawler Tracking
-- Adds `blogroll_scanned_at` to `public.dispatch_sources` so `dispatch-ingest`
-- automatically crawls each VIP writer's homepage sidebar / links / blogroll
-- on initial add and periodically (weekly), without re-crawling every hour.
-- ============================================================================

alter table public.dispatch_sources
  add column if not exists blogroll_scanned_at timestamptz;

create index if not exists idx_dispatch_sources_blogroll_scanned
  on public.dispatch_sources(blogroll_scanned_at);
