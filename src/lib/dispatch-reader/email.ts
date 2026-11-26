import * as React from 'react';
import { render } from '@react-email/components';
import { Resend } from 'resend';
import {
  DailyDigestEmail,
  type DailyDigestEmailProps,
} from '@/emails/DailyDigestEmail';
import {
  InstantAlertEmail,
  type InstantAlertEmailProps,
} from '@/emails/InstantAlertEmail';

const DEFAULT_FROM_ADDRESS =
  'Rock The Western World Dispatch <onboarding@resend.dev>';

let cachedResendClient: Resend | null = null;

function getResendClient(): Resend {
  if (cachedResendClient) {
    return cachedResendClient;
  }

  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'Missing environment variable: RESEND_API_KEY must be set to send emails.'
    );
  }

  cachedResendClient = new Resend(apiKey);
  return cachedResendClient;
}

function getRecipientEmail(): string {
  const recipient = process.env.ALERT_RECIPIENT_EMAIL?.trim();
  if (!recipient) {
    throw new Error(
      'Missing environment variable: ALERT_RECIPIENT_EMAIL must be set to send emails.'
    );
  }
  return recipient;
}

function getFromEmail(): string {
  return process.env.RESEND_FROM_EMAIL?.trim() || DEFAULT_FROM_ADDRESS;
}

export interface RenderedEmailPayload {
  subject: string;
  html: string;
  text: string;
}

export interface SendDispatchEmailResult {
  id: string;
  subject: string;
  to: string;
}

export async function renderInstantAlertEmail(
  props: InstantAlertEmailProps
): Promise<RenderedEmailPayload> {
  const subject = `[${props.sourceName}] ${props.postTitle}`;
  const element = React.createElement(InstantAlertEmail, props);
  const [html, text] = await Promise.all([
    render(element),
    render(element, { plainText: true }),
  ]);

  return { subject, html, text };
}

export async function sendInstantAlertEmail(
  props: InstantAlertEmailProps
): Promise<SendDispatchEmailResult> {
  const resend = getResendClient();
  const to = getRecipientEmail();
  const from = getFromEmail();
  const { subject, html, text } = await renderInstantAlertEmail(props);

  const { data, error } = await resend.emails.send({
    from,
    to,
    subject,
    html,
    text,
  });

  if (error || !data) {
    throw new Error(
      `Resend instant alert failed: ${error?.message ?? 'Unknown Resend error'}`
    );
  }

  return { id: data.id, subject, to };
}

export async function renderDailyDigestEmail(
  props: DailyDigestEmailProps
): Promise<RenderedEmailPayload> {
  const totalPosts = props.sourceGroups.reduce(
    (sum, group) => sum + group.posts.length,
    0
  );
  const subject = `Daily Dispatch (${props.editionDate}) — ${totalPosts} new ${
    totalPosts === 1 ? 'post' : 'posts'
  }`;
  const element = React.createElement(DailyDigestEmail, props);
  const [html, text] = await Promise.all([
    render(element),
    render(element, { plainText: true }),
  ]);

  return { subject, html, text };
}

export async function sendDailyDigestEmail(
  props: DailyDigestEmailProps
): Promise<SendDispatchEmailResult> {
  const resend = getResendClient();
  const to = getRecipientEmail();
  const from = getFromEmail();
  const { subject, html, text } = await renderDailyDigestEmail(props);

  const { data, error } = await resend.emails.send({
    from,
    to,
    subject,
    html,
    text,
  });

  if (error || !data) {
    throw new Error(
      `Resend daily digest failed: ${error?.message ?? 'Unknown Resend error'}`
    );
  }

  return { id: data.id, subject, to };
}
