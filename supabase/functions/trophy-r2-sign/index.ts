import {
  createAdminSupabaseClient,
  verifyDispatchAccess,
} from '../_shared/auth.ts';
import { handleCorsPreflight, jsonResponse } from '../_shared/cors.ts';

const encoder = new TextEncoder();

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256Hex(data: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', encoder.encode(data));
  return toHex(hash);
}

async function hmacSha256(
  key: Uint8Array | ArrayBuffer,
  message: string
): Promise<ArrayBuffer> {
  const rawKey = key instanceof Uint8Array ? key : new Uint8Array(key);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    rawKey,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  return await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(message));
}

async function getSigningKey(
  secretAccessKey: string,
  dateStamp: string,
  region: string,
  service: string
): Promise<ArrayBuffer> {
  const kDate = await hmacSha256(encoder.encode(`AWS4${secretAccessKey}`), dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, service);
  return await hmacSha256(kService, 'aws4_request');
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function encodeS3Path(bucket: string, key: string): string {
  const cleanKey = key.replace(/^\/+/, '');
  const encodedKey = cleanKey
    .split('/')
    .map((segment) => encodeRfc3986(segment))
    .join('/');
  return `/${encodeRfc3986(bucket)}/${encodedKey}`;
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso, // YYYYMMDDTHHMMSSZ
    dateStamp: iso.slice(0, 8), // YYYYMMDD
  };
}

function getR2Config() {
  const accountId = Deno.env.get('R2_ACCOUNT_ID')?.trim() || '';
  const accessKeyId = Deno.env.get('R2_ACCESS_KEY_ID')?.trim() || '';
  const secretAccessKey =
    Deno.env.get('R2_SECRET_ACCESS_KEY')?.trim() ||
    Deno.env.get('R2_SECRET_ACCESS')?.trim() ||
    '';
  const bucketName = Deno.env.get('R2_BUCKET_NAME')?.trim() || 'trophy-room';
  const endpoint = (
    Deno.env.get('R2_ENDPOINT')?.trim() ||
    (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '')
  ).replace(/\/+$/, '');

  return {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucketName,
    endpoint,
  };
}

/**
 * Generates an AWS SigV4 presigned URL for Cloudflare R2 (GET, PUT, or DELETE).
 */
async function createR2PresignedUrl(params: {
  method: 'GET' | 'PUT' | 'DELETE';
  fileKey: string;
  expiresInSeconds: number;
}): Promise<string> {
  const { accessKeyId, secretAccessKey, bucketName, endpoint } = getR2Config();
  if (!accessKeyId || !secretAccessKey || !endpoint) {
    throw new Error(
      'R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_ACCOUNT_ID (or R2_ENDPOINT) must be set in Supabase Edge Function Secrets.'
    );
  }

  const endpointUrl = new URL(endpoint);
  const host = endpointUrl.host;
  const canonicalUri = encodeS3Path(bucketName, params.fileKey);
  const region = 'auto';
  const service = 's3';

  const clampedExpiry = Math.max(60, Math.min(604800, Math.floor(params.expiresInSeconds)));
  const { amzDate, dateStamp } = formatAmzDate(new Date());
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;

  const queryEntries: Array<[string, string]> = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${accessKeyId}/${credentialScope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(clampedExpiry)],
    ['X-Amz-SignedHeaders', 'host'],
  ];

  queryEntries.sort((a, b) => a[0].localeCompare(b[0]));
  const canonicalQueryString = queryEntries
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .join('&');

  const canonicalHeaders = `host:${host}\n`;
  const canonicalRequest = [
    params.method,
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join('\n');

  const signingKey = await getSigningKey(secretAccessKey, dateStamp, region, service);
  const signature = toHex(await hmacSha256(signingKey, stringToSign));

  return `${endpoint}${canonicalUri}?${canonicalQueryString}&X-Amz-Signature=${signature}`;
}

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
  }

  try {
    const supabase = createAdminSupabaseClient();
    const authError = await verifyDispatchAccess(req, supabase);
    if (authError) return authError;

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = typeof body.action === 'string' ? body.action : '';
    const fileKey = typeof body.fileKey === 'string' ? body.fileKey.trim() : '';

    if (!fileKey || fileKey.includes('..')) {
      return jsonResponse({ ok: false, error: 'Invalid or missing fileKey.' }, 400);
    }

    if (action === 'upload') {
      const expiresInSeconds =
        typeof body.expiresInSeconds === 'number' ? body.expiresInSeconds : 3600;
      const url = await createR2PresignedUrl({
        method: 'PUT',
        fileKey,
        expiresInSeconds,
      });
      return jsonResponse({ ok: true, url });
    }

    if (action === 'download') {
      const expiresInSeconds =
        typeof body.expiresInSeconds === 'number' ? body.expiresInSeconds : 86400;
      const url = await createR2PresignedUrl({
        method: 'GET',
        fileKey,
        expiresInSeconds,
      });
      return jsonResponse({ ok: true, url });
    }

    if (action === 'delete') {
      const deleteUrl = await createR2PresignedUrl({
        method: 'DELETE',
        fileKey,
        expiresInSeconds: 300,
      });
      const res = await fetch(deleteUrl, { method: 'DELETE' });
      if (!res.ok && res.status !== 404) {
        const text = await res.text().catch(() => '');
        return jsonResponse(
          { ok: false, error: `R2 delete failed (${res.status}): ${text.slice(0, 200)}` },
          502
        );
      }
      return jsonResponse({ ok: true, deleted: true });
    }

    return jsonResponse({ ok: false, error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      500
    );
  }
});
