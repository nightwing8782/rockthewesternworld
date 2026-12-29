import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { jsonResponse } from './cors.ts';

function timingSafeEqualString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function createAdminSupabaseClient(): SupabaseClient {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim();
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim();

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error(
      'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in Edge Function environment.'
    );
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

/**
 * Authorizes an incoming Edge Function request using either:
 * 1. `Authorization: Bearer <CRON_SECRET>` (pg_cron / pg_net scheduled invocation)
 * 2. A valid Supabase Auth user JWT verified via `supabaseAdmin.auth.getUser(token)`
 *    (manual "Sync Feeds Now" click from the authenticated `/dispatch` UI).
 */
export async function verifyDispatchAccess(
  req: Request,
  supabaseAdmin: SupabaseClient
): Promise<Response | null> {
  const authHeader = req.headers.get('authorization')?.trim() ?? '';
  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    return jsonResponse(
      { ok: false, error: 'Unauthorized: missing Bearer token.' },
      401
    );
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return jsonResponse(
      { ok: false, error: 'Unauthorized: empty Bearer token.' },
      401
    );
  }

  const cronSecret = Deno.env.get('CRON_SECRET')?.trim();
  if (cronSecret && timingSafeEqualString(token, cronSecret)) {
    return null;
  }

  // Fallback: verify authenticated Studio owner JWT
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (!error && data?.user) {
    const allowedUserId = Deno.env.get('ADMIN_USER_ID')?.trim();
    const allowedEmail = (
      Deno.env.get('ADMIN_EMAIL')?.trim() ||
      Deno.env.get('ALERT_RECIPIENT_EMAIL')?.trim() ||
      ''
    ).toLowerCase();

    if (allowedUserId && data.user.id !== allowedUserId) {
      return jsonResponse(
        { ok: false, error: 'Forbidden: studio owner access required.' },
        403
      );
    }

    if (!allowedUserId && allowedEmail) {
      const userEmail = (data.user.email || '').trim().toLowerCase();
      if (userEmail !== allowedEmail) {
        return jsonResponse(
          { ok: false, error: 'Forbidden: studio owner access required.' },
          403
        );
      }
    }

    return null;
  }

  return jsonResponse(
    { ok: false, error: 'Unauthorized: invalid CRON_SECRET or session token.' },
    401
  );
}
