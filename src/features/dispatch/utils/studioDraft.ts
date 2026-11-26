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

export interface CreateStudioDraftResult {
  ok: true;
  draftId: string;
}

export interface CreateStudioDraftError {
  ok: false;
  error: string;
}

/**
 * Pre-populates a new Editorial CMS draft in `public.entries` from a
 * Personal Dispatch post's title, author, source URL, and summary, and primes
 * local Studio Portal state so opening `/journal/?draft=<id>` lands directly
 * on the new draft in TipTap.
 */
export async function createStudioDraftFromDispatchPost(
  post: DispatchReaderPost,
  userId: string
): Promise<CreateStudioDraftResult | CreateStudioDraftError> {
  const id = generateUUID();
  const nowIso = new Date().toISOString();
  const draftTitle = post.title.trim() || 'Untitled Dispatch Response';
  const slug = buildDraftSlug(draftTitle, id);

  const safeTitle = escapeHtml(draftTitle);
  const safeSource = escapeHtml(post.sourceName);
  const safeAuthor = post.author ? escapeHtml(post.author) : null;
  const safeUrl = escapeHtml(post.url);
  const safeSummary = post.summary ? escapeHtml(post.summary) : null;

  const attributionLine = [
    safeAuthor ? `By ${safeAuthor}` : null,
    safeSource,
  ]
    .filter(Boolean)
    .join(' · ');

  const summaryBlock = safeSummary
    ? `<blockquote><p>${safeSummary}</p><p><small>— ${attributionLine} (<a href="${safeUrl}" target="_blank" rel="noopener noreferrer">${safeTitle}</a>)</small></p></blockquote>`
    : `<blockquote><p>Responding to <a href="${safeUrl}" target="_blank" rel="noopener noreferrer">${safeTitle}</a> — ${attributionLine}</p></blockquote>`;

  const bodyHtml = `${summaryBlock}<p></p>`;

  const metadata: EntryMetadata = {
    desk: 'commonwealth',
    category: 'Dan Reads the News',
    excerpt: post.summary ?? undefined,
    isPrivate: false,
    credit_title: draftTitle,
    credit_creator: post.author ?? undefined,
    credit_source: post.sourceName,
    credit_source_url: post.url,
    idea_lineage: {
      stage: 'draft',
      parent_title: draftTitle,
      evolution_note: `Seeded from Personal Dispatch (${post.sourceName})`,
    },
    seedOrigin: {
      source: 'dispatch_reader',
      postId: post.id,
      sourceName: post.sourceName,
      author: post.author,
      url: post.url,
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

    // Prime Studio Portal local cache & mode so navigating to /journal opens this draft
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

    return { ok: true, draftId: entryRow.id };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to create Studio draft.',
    };
  }
}
