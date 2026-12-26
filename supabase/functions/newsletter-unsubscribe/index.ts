import { createAdminSupabaseClient } from '../_shared/auth.ts';
import { corsHeaders, handleCorsPreflight, jsonResponse } from '../_shared/cors.ts';
import {
  DEFAULT_SITE_URL,
  escapeHtml,
  getNewsletterSenderConfig,
} from '../_shared/newsletter-email.ts';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function renderHtmlConfirmation(params: {
  title: string;
  message: string;
  siteUrl: string;
}): Response {
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(params.title)} | Rock The Western World</title>
</head>
<body style="margin:0;padding:40px 16px;background:#FAF8F5;color:#1C1917;font-family:Georgia,serif;">
  <div style="max-width:520px;margin:0 auto;border:2px solid #1C1917;background:#FAF8F5;padding:32px;text-align:center;">
    <p style="font-family:Helvetica,Arial,sans-serif;font-size:11px;font-weight:700;letter-spacing:0.2em;text-transform:uppercase;color:#B45309;margin:0 0 10px;">
      ◆ THE DISPATCH ◆
    </p>
    <h1 style="margin:0 0 14px;font-size:24px;">${escapeHtml(params.title)}</h1>
    <p style="margin:0 0 24px;font-size:15px;line-height:1.65;color:#44403C;">${escapeHtml(params.message)}</p>
    <a href="${escapeHtml(params.siteUrl)}" style="display:inline-block;padding:10px 20px;background:#1C1917;color:#FAF8F5;text-decoration:none;font-family:Helvetica,Arial,sans-serif;font-size:11px;font-weight:700;letter-spacing:0.15em;text-transform:uppercase;">
      Return to Rock The Western World
    </a>
  </div>
</body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: {
      ...corsHeaders,
      'Content-Type': 'text/html; charset=utf-8',
    },
  });
}

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return email;
  if (local.length <= 2) return `${local[0] || '*'}*@${domain}`;
  return `${local.slice(0, 2)}***@${domain}`;
}

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  if (req.method !== 'GET' && req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
  }

  try {
    const url = new URL(req.url);
    const config = getNewsletterSenderConfig();
    const siteUrl = config.siteUrl || DEFAULT_SITE_URL;

    let token = url.searchParams.get('token')?.trim() || '';
    let action: 'unsubscribe' | 'resubscribe' = 'unsubscribe';
    let wantsJson =
      url.searchParams.get('format') === 'json' ||
      (req.headers.get('accept') || '').includes('application/json');

    if (req.method === 'POST') {
      const contentType = (req.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('application/json')) {
        wantsJson = true;
        const body = await req.json().catch(() => ({}));
        if (typeof body?.token === 'string' && body.token.trim()) {
          token = body.token.trim();
        }
        if (body?.action === 'resubscribe') {
          action = 'resubscribe';
        }
      } else if (contentType.includes('application/x-www-form-urlencoded')) {
        // RFC 8058 One-Click Unsubscribe sends `List-Unsubscribe=One-Click`
        const formText = await req.text().catch(() => '');
        const formParams = new URLSearchParams(formText);
        if (!token && formParams.get('token')) {
          token = formParams.get('token')!.trim();
        }
      }
    }

    if (!token || !UUID_REGEX.test(token)) {
      if (wantsJson) {
        return jsonResponse(
          { ok: false, error: 'Invalid or missing unsubscribe token.' },
          400
        );
      }
      return renderHtmlConfirmation({
        title: 'Invalid Unsubscribe Link',
        message:
          'This unsubscribe link appears to be incomplete or expired. Please reply to any dispatch email and I will remove you manually right away.',
        siteUrl,
      });
    }

    const supabase = createAdminSupabaseClient();
    const { data: subscriber, error: findError } = await supabase
      .from('subscribers')
      .select('id, email, status')
      .eq('unsubscribe_token', token)
      .maybeSingle();

    if (findError) {
      return jsonResponse({ ok: false, error: findError.message }, 500);
    }

    if (!subscriber) {
      if (wantsJson) {
        return jsonResponse(
          { ok: false, error: 'We could not find a subscription matching this link.' },
          404
        );
      }
      return renderHtmlConfirmation({
        title: 'Subscription Not Found',
        message:
          'We could not find a matching subscription for this link — you may already be removed.',
        siteUrl,
      });
    }

    if (action === 'resubscribe') {
      const { error: updateErr } = await supabase
        .from('subscribers')
        .update({
          status: 'active',
          subscribed_at: new Date().toISOString(),
          unsubscribed_at: null,
        })
        .eq('id', subscriber.id);

      if (updateErr) {
        return jsonResponse({ ok: false, error: updateErr.message }, 500);
      }

      return jsonResponse({
        ok: true,
        status: 'active',
        maskedEmail: maskEmail(subscriber.email),
      });
    }

    const { error: unsubErr } = await supabase
      .from('subscribers')
      .update({
        status: 'unsubscribed',
        unsubscribed_at: new Date().toISOString(),
      })
      .eq('id', subscriber.id);

    if (unsubErr) {
      return jsonResponse({ ok: false, error: unsubErr.message }, 500);
    }

    if (wantsJson) {
      return jsonResponse({
        ok: true,
        status: 'unsubscribed',
        maskedEmail: maskEmail(subscriber.email),
      });
    }

    return renderHtmlConfirmation({
      title: 'You Have Been Unsubscribed',
      message: `${maskEmail(subscriber.email)} has been removed from Rock The Western World dispatches. Thank you for reading along.`,
      siteUrl,
    });
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      500
    );
  }
});
