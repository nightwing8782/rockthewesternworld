import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { DispatchDatabase } from '@/types/dispatch';

let cachedAdminClient: SupabaseClient<DispatchDatabase> | null = null;

/**
 * Service-role Supabase client for CLI & GitHub Actions cron scripts
 * (`scripts/dispatch-ingest.ts`, `scripts/dispatch-digest.ts`).
 * Never import this module in client components.
 */
export function getDispatchSupabaseAdmin(): SupabaseClient<DispatchDatabase> {
  if (cachedAdminClient) {
    return cachedAdminClient;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!supabaseUrl) {
    throw new Error(
      'Missing environment variable: NEXT_PUBLIC_SUPABASE_URL must be set.'
    );
  }

  if (!serviceRoleKey) {
    throw new Error(
      'Missing environment variable: SUPABASE_SERVICE_ROLE_KEY must be set.'
    );
  }

  cachedAdminClient = createClient<DispatchDatabase>(
    supabaseUrl,
    serviceRoleKey,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    }
  );

  return cachedAdminClient;
}
