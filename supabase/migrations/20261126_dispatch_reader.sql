-- ============================================================================
-- Migration: Personal Dispatch & Discovery Reader (Namespaced for RTWW)
-- Tables: public.dispatch_sources, public.dispatch_posts, public.dispatch_candidates
-- Prefixed with `dispatch_` to avoid colliding with existing Studio Portal tables.
-- ============================================================================

-- Enable UUID generation
create extension if not exists "pgcrypto";

-- 1. VIP Writers & Feeds
create table if not exists public.dispatch_sources (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  site_url text not null unique,
  feed_url text not null unique,
  alert_mode text not null default 'daily_digest' check (alert_mode in ('instant', 'daily_digest')),
  is_active boolean not null default true,
  last_fetched_at timestamptz,
  created_at timestamptz not null default now()
);

-- 2. Ingested Articles
create table if not exists public.dispatch_posts (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references public.dispatch_sources(id) on delete cascade,
  guid text not null unique,
  title text not null,
  url text not null unique,
  author text,
  published_at timestamptz not null default now(),
  summary text,
  content_html text,
  outbound_links jsonb not null default '[]'::jsonb,
  is_emailed boolean not null default false,
  is_starred boolean not null default false,
  created_at timestamptz not null default now()
);

-- 3. Discovery Radar Candidates (Outbound Links from VIP Writers)
create table if not exists public.dispatch_candidates (
  id uuid primary key default gen_random_uuid(),
  domain text not null unique,
  sample_post_url text not null,
  sample_title text,
  found_via_source_id uuid references public.dispatch_sources(id) on delete set null,
  mention_count integer not null default 1,
  status text not null default 'pending' check (status in ('pending', 'subscribed', 'dismissed')),
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- Indexes for fast cron queries and chronological feed rendering
create index if not exists idx_dispatch_posts_published_at
  on public.dispatch_posts(published_at desc);

create index if not exists idx_dispatch_posts_unemailed
  on public.dispatch_posts(is_emailed)
  where is_emailed = false;

create index if not exists idx_dispatch_posts_source_id
  on public.dispatch_posts(source_id);

create index if not exists idx_dispatch_candidates_status_mentions
  on public.dispatch_candidates(status, mention_count desc);

-- Pre-seed initial VIP sources
insert into public.dispatch_sources (name, site_url, feed_url, alert_mode)
values
  (
    'GraphiContent',
    'http://graphicontent.blogspot.com/',
    'http://graphicontent.blogspot.com/feeds/posts/default',
    'daily_digest'
  ),
  (
    'The World That''s Coming',
    'https://theworldthatscoming.com/',
    'https://theworldthatscoming.com/feed/',
    'daily_digest'
  )
on conflict (site_url) do nothing;

-- ============================================================================
-- Row Level Security (Default-deny for `anon`; authorized Studio user via
-- Supabase Auth gets full access; GitHub Actions cron uses `service_role`)
-- ============================================================================
alter table public.dispatch_sources enable row level security;
alter table public.dispatch_posts enable row level security;
alter table public.dispatch_candidates enable row level security;

-- Drop existing policies cleanly for idempotent re-runs
drop policy if exists "Authenticated studio user manages dispatch_sources" on public.dispatch_sources;
drop policy if exists "Authenticated studio user manages dispatch_posts" on public.dispatch_posts;
drop policy if exists "Authenticated studio user manages dispatch_candidates" on public.dispatch_candidates;

create policy "Authenticated studio user manages dispatch_sources"
  on public.dispatch_sources
  for all
  to authenticated
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

create policy "Authenticated studio user manages dispatch_posts"
  on public.dispatch_posts
  for all
  to authenticated
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

create policy "Authenticated studio user manages dispatch_candidates"
  on public.dispatch_candidates
  for all
  to authenticated
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

-- Explicit privileges for authenticated Studio client and service_role cron scripts
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on table
  public.dispatch_sources,
  public.dispatch_posts,
  public.dispatch_candidates
  to authenticated;
grant all on table
  public.dispatch_sources,
  public.dispatch_posts,
  public.dispatch_candidates
  to service_role;
