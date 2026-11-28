-- ============================================================================
-- Migration: V2.0 Semantic "More Like This" Discovery (pgvector + Wildcards)
--
-- Zero external AI API keys required: embeddings are generated natively inside
-- Supabase Edge Runtime using `Supabase.ai.Session('gte-small')` (384 dims).
--
-- Deploy Edge Function:
--   npx supabase functions deploy dispatch-semantic --no-verify-jwt
-- ============================================================================

create extension if not exists vector with schema extensions;

set search_path = public, extensions;

-- 1. Add 384-dimensional semantic embedding column to dispatch_posts
alter table public.dispatch_posts
  add column if not exists embedding vector(384);

create index if not exists idx_dispatch_posts_embedding_hnsw
  on public.dispatch_posts
  using hnsw (embedding vector_cosine_ops);

-- 2. Wildcard Discovery queue for semantically matched essays from indie RSS directories
create table if not exists public.dispatch_wildcards (
  id uuid primary key default gen_random_uuid(),
  url text not null unique,
  domain text not null,
  site_url text not null,
  title text not null,
  author text,
  summary text,
  published_at timestamptz not null default now(),
  directory_name text not null,
  similarity_score double precision not null default 0,
  matched_post_id uuid references public.dispatch_posts(id) on delete set null,
  matched_post_title text,
  matched_source_name text,
  status text not null default 'pending' check (status in ('pending', 'saved', 'dismissed')),
  discovered_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_dispatch_wildcards_status_score
  on public.dispatch_wildcards (status, similarity_score desc, discovered_at desc);

create index if not exists idx_dispatch_wildcards_domain
  on public.dispatch_wildcards (domain);

-- 3. Row Level Security (authenticated Studio user + service_role)
alter table public.dispatch_wildcards enable row level security;

drop policy if exists "Authenticated studio user manages dispatch_wildcards" on public.dispatch_wildcards;

create policy "Authenticated studio user manages dispatch_wildcards"
  on public.dispatch_wildcards
  for all
  to authenticated
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

grant select, insert, update, delete on table public.dispatch_wildcards to authenticated;
grant all on table public.dispatch_wildcards to service_role;

-- 4. In-Archive "More Like This" RPC for ArticleReaderModal
create or replace function public.match_similar_dispatch_posts(
  target_post_id uuid,
  match_count integer default 4
)
returns table (
  id uuid,
  source_id uuid,
  source_name text,
  title text,
  url text,
  author text,
  published_at timestamptz,
  summary text,
  similarity double precision
)
language plpgsql
security invoker
set search_path = public, extensions
as $$
declare
  v_target_embedding vector(384);
  v_limit integer := least(greatest(coalesce(match_count, 4), 1), 12);
begin
  select p.embedding
    into v_target_embedding
    from public.dispatch_posts p
   where p.id = target_post_id;

  if v_target_embedding is null then
    return;
  end if;

  return query
  select
    p.id,
    p.source_id,
    coalesce(s.name, 'Unknown Source') as source_name,
    p.title,
    p.url,
    p.author,
    p.published_at,
    p.summary,
    (1 - (p.embedding <=> v_target_embedding))::double precision as similarity
  from public.dispatch_posts p
  left join public.dispatch_sources s on s.id = p.source_id
  where p.id <> target_post_id
    and p.embedding is not null
  order by p.embedding <=> v_target_embedding asc
  limit v_limit;
end;
$$;

revoke all on function public.match_similar_dispatch_posts(uuid, integer) from public, anon;
grant execute on function public.match_similar_dispatch_posts(uuid, integer) to authenticated, service_role;

-- 5. Automatically schedule weekly Sunday semantic wildcard sweep if pg_cron + helper exist
do $$
declare
  v_job_id bigint;
begin
  if to_regclass('cron.job') is not null
     and to_regprocedure('public.invoke_dispatch_edge_function(text)') is not null then
    for v_job_id in
      select jobid
        from cron.job
       where jobname = 'dispatch-reader-weekly-semantic'
    loop
      perform cron.unschedule(v_job_id);
    end loop;

    perform cron.schedule(
      'dispatch-reader-weekly-semantic',
      '0 14 * * 0',
      $cron$select public.invoke_dispatch_edge_function('dispatch-semantic');$cron$
    );
  end if;
end;
$$;
