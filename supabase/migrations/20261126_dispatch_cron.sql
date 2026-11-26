-- ============================================================================
-- Migration: Schedule Dispatch Reader Edge Functions via pg_cron + pg_net
--
-- Prerequisites (run once in Supabase SQL Editor — NEVER commit real secrets):
--   select vault.create_secret('https://<your-project-ref>.supabase.co', 'dispatch_project_url');
--   select vault.create_secret('<your-long-random-cron-secret>', 'dispatch_cron_secret');
--
-- Edge Function Secrets (set via Supabase CLI):
--   supabase secrets set \
--     CRON_SECRET=<same-long-random-cron-secret> \
--     RESEND_API_KEY=re_... \
--     RESEND_FROM_EMAIL="Rock The Western World <dispatch@yourdomain.com>" \
--     ALERT_RECIPIENT_EMAIL=you@example.com
--
-- Deploy Edge Functions:
--   supabase functions deploy dispatch-ingest --no-verify-jwt
--   supabase functions deploy dispatch-digest --no-verify-jwt
-- ============================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Helper function that reads project URL + CRON_SECRET from Supabase Vault
-- and invokes the target Edge Function via pg_net.
create or replace function public.invoke_dispatch_edge_function(function_slug text)
returns bigint
language plpgsql
security definer
set search_path = public, vault, net
as $$
declare
  v_project_url text;
  v_cron_secret text;
  v_request_id bigint;
begin
  select decrypted_secret
    into v_project_url
    from vault.decrypted_secrets
   where name = 'dispatch_project_url'
   limit 1;

  select decrypted_secret
    into v_cron_secret
    from vault.decrypted_secrets
   where name = 'dispatch_cron_secret'
   limit 1;

  if v_project_url is null or v_cron_secret is null then
    raise exception 'Missing Vault secrets: create dispatch_project_url and dispatch_cron_secret in vault.secrets before invoking %.', function_slug;
  end if;

  select net.http_post(
    url := rtrim(v_project_url, '/') || '/functions/v1/' || function_slug,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_cron_secret
    ),
    body := '{}'::jsonb
  )
  into v_request_id;

  return v_request_id;
end;
$$;

-- Lock down execution so anon/authenticated browser clients cannot invoke directly via RPC
revoke all on function public.invoke_dispatch_edge_function(text) from public, anon, authenticated;
grant execute on function public.invoke_dispatch_edge_function(text) to postgres, service_role;

-- Idempotently replace existing pg_cron schedules
do $$
declare
  v_job_id bigint;
begin
  for v_job_id in
    select jobid
      from cron.job
     where jobname in ('dispatch-reader-hourly-ingest', 'dispatch-reader-daily-digest')
  loop
    perform cron.unschedule(v_job_id);
  end loop;
end;
$$;

-- 1. Hourly RSS ingestion + Discovery Radar + Instant VIP Alerts (at :15 past every hour)
select cron.schedule(
  'dispatch-reader-hourly-ingest',
  '15 * * * *',
  $$select public.invoke_dispatch_edge_function('dispatch-ingest');$$
);

-- 2. Daily Editorial Digest email (12:00 UTC = 8:00 AM EDT / 7:00 AM EST)
select cron.schedule(
  'dispatch-reader-daily-digest',
  '0 12 * * *',
  $$select public.invoke_dispatch_edge_function('dispatch-digest');$$
);
