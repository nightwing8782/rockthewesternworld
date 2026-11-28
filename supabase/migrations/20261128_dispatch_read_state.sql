-- ============================================================================
-- Migration: Quiet Read / Unread State for Personal Dispatch
-- Adds `is_read` to `public.dispatch_posts` (zero unread-count badges in UI;
-- powers calm Unread / All filtering and auto-mark-read on article open).
-- ============================================================================

alter table public.dispatch_posts
  add column if not exists is_read boolean not null default false;

create index if not exists idx_dispatch_posts_is_read_published
  on public.dispatch_posts(is_read, published_at desc);
