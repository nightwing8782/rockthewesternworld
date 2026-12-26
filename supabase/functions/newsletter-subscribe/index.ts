import { createAdminSupabaseClient } from '../_shared/auth.ts';
import { handleCorsPreflight, jsonResponse } from '../_shared/cors.ts';
import {
  getNewsletterSenderConfig,
  renderWelcomeEmail,
} from '../_shared/newsletter-email.ts';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function sendWelcomeViaResend(params: {
  email: string;
  unsubscribeToken: string;
  supabaseUrl: string;
}): Promise<{ sent: boolean; id?: string; reason?: string }> {
  const config = getNewsletterSenderConfig();
  if (!config.apiKey) {
    return { sent: false, reason: 'RESEND_API_KEY not configured' };
  }

  const pageUnsubUrl = `${config.siteUrl}/unsubscribe/?token=${encodeURIComponent(
    params.unsubscribeToken
  )}`;
  const oneClickUnsubUrl = `${params.supabaseUrl.replace(/\/+$/, '')}/functions/v1/newsletter-unsubscribe?token=${encodeURIComponent(
    params.unsubscribeToken
  )}`;

  const rendered = renderWelcomeEmail({
    email: params.email,
    unsubscribeUrl: pageUnsubUrl,
    siteUrl: config.siteUrl,
  });

  const payload: Record<string, unknown> = {
    from: config.from,
    to: [params.email],
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    headers: {
      'List-Unsubscribe': `<${oneClickUnsubUrl}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  };

  if (config.replyTo) {
    payload.reply_to = config.replyTo;
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.id) {
    return {
      sent: false,
      reason: String(data?.message || data?.error || `HTTP ${res.status}`),
    };
  }

  return { sent: true, id: String(data.id) };
}

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
  }

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return jsonResponse({ ok: false, error: 'Invalid JSON request body.' }, 400);
    }

    const honeypot = typeof body.honeypot === 'string' ? body.honeypot.trim() : '';
    const elapsedMs = typeof body.elapsedMs === 'number' ? body.elapsedMs : 2000;

    // Silent anti-spam drops matching client-side protection
    if (honeypot.length > 0 || elapsedMs < 800) {
      return jsonResponse({
        ok: true,
        subscribed: true,
        welcomeSent: false,
      });
    }

    const rawEmail = typeof body.email === 'string' ? body.email : '';
    const cleanEmail = rawEmail.trim().toLowerCase();
    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail) || cleanEmail.length > 254) {
      return jsonResponse(
        { ok: false, error: 'Please provide a valid email address.' },
        400
      );
    }

    const source =
      typeof body.source === 'string' && body.source.trim()
        ? body.source.trim().slice(0, 64)
        : 'broadsheet';

    const supabase = createAdminSupabaseClient();
    const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim() || '';

    const { data: existing, error: fetchError } = await supabase
      .from('subscribers')
      .select('id, email, status, unsubscribe_token, welcome_sent_at')
      .eq('email', cleanEmail)
      .maybeSingle();

    if (fetchError) {
      return jsonResponse(
        { ok: false, error: `Could not verify subscription: ${fetchError.message}` },
        500
      );
    }

    if (existing && existing.status === 'active') {
      return jsonResponse({
        ok: true,
        subscribed: true,
        alreadySubscribed: true,
        welcomeSent: false,
      });
    }

    const nowIso = new Date().toISOString();
    let subscriberId: string;
    let unsubscribeToken: string;
    let shouldSendWelcome = true;

    if (existing) {
      // Re-subscribe an unsubscribed reader
      const nextToken = existing.unsubscribe_token || crypto.randomUUID();
      const { data: updated, error: updateError } = await supabase
        .from('subscribers')
        .update({
          status: 'active',
          subscribed_at: nowIso,
          unsubscribed_at: null,
          unsubscribe_token: nextToken,
          source,
        })
        .eq('id', existing.id)
        .select('id, unsubscribe_token')
        .single();

      if (updateError || !updated) {
        return jsonResponse(
          { ok: false, error: `Could not reactivate subscription: ${updateError?.message}` },
          500
        );
      }

      subscriberId = updated.id;
      unsubscribeToken = updated.unsubscribe_token;
      shouldSendWelcome = !existing.welcome_sent_at;
    } else {
      const { data: inserted, error: insertError } = await supabase
        .from('subscribers')
        .insert({
          email: cleanEmail,
          status: 'active',
          source,
          subscribed_at: nowIso,
        })
        .select('id, unsubscribe_token')
        .single();

      if (insertError || !inserted) {
        return jsonResponse(
          { ok: false, error: `Could not create subscription: ${insertError?.message}` },
          500
        );
      }

      subscriberId = inserted.id;
      unsubscribeToken = inserted.unsubscribe_token;
    }

    let welcomeSent = false;
    let welcomeNote: string | undefined;

    if (shouldSendWelcome) {
      try {
        const welcomeRes = await sendWelcomeViaResend({
          email: cleanEmail,
          unsubscribeToken,
          supabaseUrl,
        });
        welcomeSent = welcomeRes.sent;
        welcomeNote = welcomeRes.reason;

        if (welcomeRes.sent) {
          await supabase
            .from('subscribers')
            .update({ welcome_sent_at: new Date().toISOString() })
            .eq('id', subscriberId);
        }
      } catch (welcomeErr) {
        welcomeNote =
          welcomeErr instanceof Error ? welcomeErr.message : String(welcomeErr);
      }
    }

    return jsonResponse({
      ok: true,
      subscribed: true,
      alreadySubscribed: false,
      welcomeSent,
      ...(welcomeNote ? { welcomeNote } : {}),
    });
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      500
    );
  }
});
