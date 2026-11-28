import { createClient } from '@/lib/supabase/client';
import type { Entry, EntryMetadata } from '@/types/database';
import type { DispatchReaderPost } from '@/types/dispatch';

function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildDraftSlug(title: string, id: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)+/g, '')
    .slice(0, 48);
  const suffix = id.slice(0, 8);
  return base ? `${base}-${suffix}` : `dispatch-${suffix}`;
}

/**
 * Normalizes a highlighted passage from `window.getSelection()` into clean
 * paragraphs while stripping stray leading/trailing whitespace.
 */
export function normalizeSelectedPassage(
  rawSelection: string | null | undefined
): string | null {
  if (!rawSelection) return null;
  const paragraphs = rawSelection
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  if (paragraphs.length === 0) return null;
  return paragraphs.join('\n\n').slice(0, 4000);
}

/**
 * Safely reads the active browser text selection (`window.getSelection()`),
 * optionally scoped to a specific DOM container so unrelated UI chrome isn't captured.
 */
export function readBrowserSelection(
  container?: HTMLElement | null
): string | null {
  if (typeof window === 'undefined' || !window.getSelection) return null;
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
    return null;
  }

  if (container) {
    const anchorIn =
      selection.anchorNode !== null && container.contains(selection.anchorNode);
    const focusIn =
      selection.focusNode !== null && container.contains(selection.focusNode);
    if (!anchorIn && !focusIn) {
      return null;
    }
  }

  return normalizeSelectedPassage(selection.toString());
}

export interface CreateStudioDraftOptions {
  selectedQuote?: string | null;
}

export interface CreateStudioDraftResult {
  ok: true;
  draftId: string;
  usedSelection: boolean;
}

export interface CreateStudioDraftError {
  ok: false;
  error: string;
}

/**
 * V1.2 Commentary Bridge:
 * Pre-populates a link-blogging Editorial CMS draft in `public.entries` from a
 * Personal Dispatch post. Uses any highlighted passage (`window.getSelection()`)
 * as a formatted blockquote, falling back to `post.summary`, with clean
 * attribution back to the original post and author.
 */
export async function createStudioDraftFromDispatchPost(
  post: DispatchReaderPost,
  userId: string,
  options?: CreateStudioDraftOptions
): Promise<CreateStudioDraftResult | CreateStudioDraftError> {
  const id = generateUUID();
  const nowIso = new Date().toISOString();
  const draftTitle = post.title.trim() || 'Untitled Dispatch Response';
  const slug = buildDraftSlug(draftTitle, id);

  const normalizedQuote = normalizeSelectedPassage(options?.selectedQuote);
  const usedSelection = Boolean(normalizedQuote);
  const quotedText = normalizedQuote || post.summary?.trim() || null;

  const safeTitle = escapeHtml(draftTitle);
  const safeSource = escapeHtml(post.sourceName);
  const safeAuthor = post.author ? escapeHtml(post.author) : null;
  const safeUrl = escapeHtml(post.url);
  const safeSourceUrl = escapeHtml(post.sourceSiteUrl);

  const attributionParts = [
    safeAuthor ? safeAuthor : null,
    `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer">${safeTitle}</a>`,
    `<a href="${safeSourceUrl}" target="_blank" rel="noopener noreferrer">${safeSource}</a>`,
  ].filter(Boolean);

  const quoteParagraphsHtml = quotedText
    ? quotedText
        .split(/\n{2,}/)
        .map((para) => `<p>${escapeHtml(para)}</p>`)
        .join('')
    : `<p>Commentary on <a href="${safeUrl}" target="_blank" rel="noopener noreferrer">${safeTitle}</a>.</p>`;

  const leadAttributionHtml = `<p><a href="${safeUrl}" target="_blank" rel="noopener noreferrer"><strong>${safeTitle}</strong></a>${safeAuthor ? ` by ${safeAuthor}` : ''} (<a href="${safeSourceUrl}" target="_blank" rel="noopener noreferrer">${safeSource}</a>):</p>`;

  const blockquoteHtml = `<blockquote>${quoteParagraphsHtml}<p><em>— ${attributionParts.join(', ')}</em></p></blockquote>`;

  const bodyHtml = `${leadAttributionHtml}${blockquoteHtml}<p></p>`;

  const metadata: EntryMetadata = {
    desk: 'commonwealth',
    category: 'Dan Reads the News',
    excerpt: quotedText ? quotedText.slice(0, 280) : undefined,
    isPrivate: false,
    cited_article: {
      title: draftTitle,
      author: post.author ?? undefined,
      sourceName: post.sourceName,
      sourceUrl: post.sourceSiteUrl,
      articleUrl: post.url,
    },
    idea_lineage: {
      stage: 'draft',
      parent_title: draftTitle,
      evolution_note: usedSelection
        ? `Seeded from highlighted passage in Personal Dispatch (${post.sourceName})`
        : `Seeded from Personal Dispatch (${post.sourceName})`,
    },
    seedOrigin: {
      source: 'dispatch_reader',
      postId: post.id,
      sourceName: post.sourceName,
      author: post.author,
      url: post.url,
      usedSelection,
    },
  };

  const entryRow: Entry = {
    id,
    user_id: userId,
    entry_type: 'essay',
    status: 'draft',
    title: draftTitle,
    slug,
    body_json: null,
    body_html: bodyHtml,
    metadata,
    published_at: null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  try {
    const supabase = createClient();
    const { error } = await supabase.from('entries').insert({
      id: entryRow.id,
      user_id: entryRow.user_id,
      entry_type: entryRow.entry_type,
      status: entryRow.status,
      title: entryRow.title,
      slug: entryRow.slug,
      body_html: entryRow.body_html,
      metadata: entryRow.metadata,
      published_at: null,
      created_at: entryRow.created_at,
      updated_at: entryRow.updated_at,
    });

    if (error) {
      return { ok: false, error: error.message };
    }

    // Prime Studio Portal local cache & mode so redirecting to /journal/?draft=<id> opens this draft immediately
    try {
      const savedLocal = localStorage.getItem('rww_local_entries');
      const parsed: Entry[] = savedLocal ? JSON.parse(savedLocal) : [];
      const next = [entryRow, ...parsed.filter((item) => item.id !== entryRow.id)];
      localStorage.setItem('rww_local_entries', JSON.stringify(next));
      localStorage.setItem('rww_studio_workspace_mode', 'editorial');
      localStorage.setItem('rww_studio_open_draft_id', entryRow.id);
    } catch {
      // Non-fatal if storage is unavailable
    }

    return { ok: true, draftId: entryRow.id, usedSelection };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to create Studio draft.',
    };
  }
}
