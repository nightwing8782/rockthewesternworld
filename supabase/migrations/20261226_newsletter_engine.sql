-- ============================================================================
-- Migration: Newsletter Engine for Rock The Western World ("The Dispatch")
-- Upgrades public.subscribers with unsubscribe tokens & lifecycle metadata,
-- and adds public.newsletter_broadcasts + public.newsletter_broadcast_deliveries
-- for full-text issue broadcasting, audit history, and deliverability compliance.
-- ============================================================================

create extension if not exists "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. Upgrade public.subscribers
-- ----------------------------------------------------------------------------
create table if not exists public.subscribers (
  id uuid primary key default gen_random_uuid(),
  email text unique not null,
  status text not null default 'active' check (status in ('active', 'unsubscribed')),
  created_at timestamptz not null default now()
);

alter table public.subscribers
  add column if not exists unsubscribe_token uuid not null default gen_random_uuid(),
  add column if not exists subscribed_at timestamptz not null default now(),
  add column if not exists unsubscribed_at timestamptz,
  add column if not exists source text not null default 'broadsheet',
  add column if not exists welcome_sent_at timestamptz;

-- Backfill any existing rows missing a token or subscribed_at
update public.subscribers
set
  unsubscribe_token = coalesce(unsubscribe_token, gen_random_uuid()),
  subscribed_at = coalesce(subscribed_at, created_at, now())
where unsubscribe_token is null or subscribed_at is null;

create unique index if not exists idx_subscribers_unsubscribe_token
  on public.subscribers(unsubscribe_token);

create index if not exists idx_subscribers_status
  on public.subscribers(status);

alter table public.subscribers enable row level security;

-- Keep public subscribe fallback for anon inserts
drop policy if exists "Allow public subscribe" on public.subscribers;
create policy "Allow public subscribe"
  on public.subscribers
  for insert
  to anon, authenticated
  with check (true);

-- Authenticated Studio user can manage subscribers
drop policy if exists "Allow author view subscribers" on public.subscribers;
drop policy if exists "Authenticated studio user manages subscribers" on public.subscribers;
create policy "Authenticated studio user manages subscribers"
  on public.subscribers
  for all
  to authenticated
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

-- ----------------------------------------------------------------------------
-- 2. Newsletter Broadcast Audit Log (public.newsletter_broadcasts)
-- ----------------------------------------------------------------------------
create table if not exists public.newsletter_broadcasts (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid references public.entries(id) on delete set null,
  entry_slug text not null,
  issue_number integer,
  subject text not null,
  preview_text text,
  personal_note text,
  kicker text,
  category text,
  from_address text not null,
  reply_to text,
  delivery_mode text not null default 'full_text' check (delivery_mode in ('full_text', 'excerpt')),
  status text not null default 'completed' check (status in ('sending', 'completed', 'partial', 'failed')),
  recipient_count integer not null default 0,
  sent_count integer not null default 0,
  failed_count integer not null default 0,
  error_summary text,
  sent_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);

create index if not exists idx_newsletter_broadcasts_sent_at
  on public.newsletter_broadcasts(sent_at desc);

create index if not exists idx_newsletter_broadcasts_entry_slug
  on public.newsletter_broadcasts(entry_slug);

create index if not exists idx_newsletter_broadcasts_entry_id
  on public.newsletter_broadcasts(entry_id);

alter table public.newsletter_broadcasts enable row level security;

drop policy if exists "Authenticated studio user reads newsletter_broadcasts" on public.newsletter_broadcasts;
create policy "Authenticated studio user reads newsletter_broadcasts"
  on public.newsletter_broadcasts
  for select
  to authenticated
  using (auth.uid() is not null);

-- ----------------------------------------------------------------------------
-- 3. Per-Recipient Delivery Ledger (public.newsletter_broadcast_deliveries)
-- ----------------------------------------------------------------------------
create table if not exists public.newsletter_broadcast_deliveries (
  id uuid primary key default gen_random_uuid(),
  broadcast_id uuid not null references public.newsletter_broadcasts(id) on delete cascade,
  subscriber_id uuid references public.subscribers(id) on delete set null,
  email text not null,
  resend_id text,
  status text not null check (status in ('sent', 'failed')),
  error_message text,
  sent_at timestamptz not null default now()
);

create index if not exists idx_newsletter_deliveries_broadcast_id
  on public.newsletter_broadcast_deliveries(broadcast_id);

alter table public.newsletter_broadcast_deliveries enable row level security;

drop policy if exists "Authenticated studio user reads newsletter_deliveries" on public.newsletter_broadcast_deliveries;
create policy "Authenticated studio user reads newsletter_deliveries"
  on public.newsletter_broadcast_deliveries
  for select
  to authenticated
  using (auth.uid() is not null);

-- ----------------------------------------------------------------------------
-- 4. Grants
-- ----------------------------------------------------------------------------
grant usage on schema public to anon, authenticated, service_role;
grant insert on table public.subscribers to anon;
grant select, insert, update, delete on table
  public.subscribers,
  public.newsletter_broadcasts,
  public.newsletter_broadcast_deliveries
  to authenticated, service_role;
