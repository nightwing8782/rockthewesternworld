-- ============================================================================
-- Migration: V1.4 Paid Subscription Capture Pipelines
-- Adds `capture_method` ('rss' | 'email' | 'clip') and `inbound_sender_pattern`
-- to `public.dispatch_sources`, and seeds public-safe paid newsletter sources
-- (zero billing details, zero private tokens) plus ProPublica RSS.
-- ============================================================================

alter table public.dispatch_sources
  add column if not exists capture_method text not null default 'rss'
    check (capture_method in ('rss', 'email', 'clip'));

alter table public.dispatch_sources
  add column if not exists inbound_sender_pattern text;

create index if not exists idx_dispatch_sources_capture_method
  on public.dispatch_sources(capture_method);

-- Seed public RSS donor source + paid email-forwarded newsletter sources
insert into public.dispatch_sources (
  name,
  site_url,
  feed_url,
  alert_mode,
  capture_method,
  inbound_sender_pattern
)
values
  (
    'ProPublica',
    'https://www.propublica.org/',
    'https://www.propublica.org/feeds/propublica/main',
    'daily_digest',
    'rss',
    null
  ),
  (
    'Puck',
    'https://puck.news/',
    'email://puck.news',
    'daily_digest',
    'email',
    'puck.news'
  ),
  (
    'Platformer',
    'https://www.platformer.news/',
    'email://platformer.news',
    'daily_digest',
    'email',
    'platformer.news,platformer@substack.com,casey newton'
  ),
  (
    'Off Message',
    'https://www.offmessage.net/',
    'email://offmessage.net',
    'daily_digest',
    'email',
    'offmessage.net,offmessage@substack.com,brianbeutler@substack.com,brian beutler'
  ),
  (
    'Law Dork',
    'https://www.lawdork.com/',
    'email://lawdork.com',
    'daily_digest',
    'email',
    'lawdork.com,lawdork@substack.com,chrisgeidner@substack.com,chris geidner'
  ),
  (
    'Lenny''s Newsletter',
    'https://www.lennysnewsletter.com/',
    'email://lennysnewsletter.com',
    'daily_digest',
    'email',
    'lennysnewsletter.com,lenny@substack.com,lenny rachitsky'
  ),
  (
    'Foreign Policy Briefs',
    'https://foreignpolicy.com/',
    'email://foreignpolicy.com',
    'daily_digest',
    'email',
    'foreignpolicy.com'
  ),
  (
    'Douglas Wolk (Patreon)',
    'https://www.patreon.com/douglaswolk',
    'email://patreon.com/douglaswolk',
    'daily_digest',
    'email',
    'douglas wolk,all of the marvels'
  ),
  (
    'Andrew Hickey (Patreon)',
    'https://www.patreon.com/andrewhickey',
    'email://patreon.com/andrewhickey',
    'daily_digest',
    'email',
    'andrew hickey,500 songs'
  )
on conflict do nothing;
