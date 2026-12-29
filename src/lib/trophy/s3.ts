import { createClient } from '@/lib/supabase/client';

async function invokeR2Signer(body: Record<string, unknown>): Promise<{
  ok: boolean;
  url?: string;
  deleted?: boolean;
  error?: string;
}> {
  const supabase = createClient();
  const { data, error } = await supabase.functions.invoke('trophy-r2-sign', {
    body,
  });

  if (error) {
    throw new Error(
      error.message || 'Could not reach the trophy-r2-sign Supabase Edge Function.'
    );
  }

  if (!data || data.ok === false) {
    throw new Error(data?.error || 'Cloudflare R2 signing request failed.');
  }

  return data;
}

/**
 * Generate a presigned PUT URL for direct client-to-R2 upload via server-side Edge Function.
 * R2 credentials live strictly in Supabase Edge Function Secrets (never in browser code).
 */
export async function getPresignedUploadUrl(
  fileKey: string,
  contentType: string,
  expiresInSeconds = 3600
): Promise<string> {
  const res = await invokeR2Signer({
    action: 'upload',
    fileKey,
    contentType,
    expiresInSeconds,
  });
  if (!res.url) {
    throw new Error('R2 signer did not return an upload URL.');
  }
  return res.url;
}

/**
 * Generate a presigned GET URL for streaming/reading a book from R2 via server-side Edge Function.
 */
export async function getPresignedDownloadUrl(
  fileKey: string,
  expiresInSeconds = 86400 // 24 hours
): Promise<string> {
  const res = await invokeR2Signer({
    action: 'download',
    fileKey,
    expiresInSeconds,
  });
  if (!res.url) {
    throw new Error('R2 signer did not return a download URL.');
  }
  return res.url;
}

/**
 * Delete a file from Cloudflare R2 via server-side Edge Function.
 */
export async function deleteR2Object(fileKey: string): Promise<void> {
  await invokeR2Signer({
    action: 'delete',
    fileKey,
  });
}
