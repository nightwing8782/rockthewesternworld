import { createStaticClient } from '@/lib/supabase/server';
import { Entry, EntryMetadata } from '@/types/database';
import fs from 'fs';
import path from 'path';

function pickSummaryMetadata(
  rawMeta: EntryMetadata | undefined,
  excerpt: string,
  readingMinutes?: number
): EntryMetadata {
  const m = rawMeta || {};
  const summary: EntryMetadata = {};
  if (m.desk) summary.desk = m.desk;
  if (m.category) summary.category = m.category;
  if (m.kicker) summary.kicker = m.kicker;
  if (m.deck) summary.deck = m.deck;
  if (excerpt) summary.excerpt = excerpt;
  if (m.issue_number !== undefined) summary.issue_number = m.issue_number;
  if (m.readingTime) {
    summary.readingTime = m.readingTime;
  } else if (readingMinutes) {
    summary.readingTime = `${readingMinutes} min read`;
  }
  if (m.cover_image_url) summary.cover_image_url = m.cover_image_url;
  if (m.coverUrl) summary.coverUrl = m.coverUrl;
  if (m.cover_type) summary.cover_type = m.cover_type;
  if (m.typographic_ornament) summary.typographic_ornament = m.typographic_ornament;
  if (m.rating !== undefined) summary.rating = m.rating;
  if (m.imageCaption) summary.imageCaption = m.imageCaption;
  if (m.credit_title) summary.credit_title = m.credit_title;
  if (m.author) summary.author = m.author;
  if (m.artist) summary.artist = m.artist;
  if (m.writer) summary.writer = m.writer;
  return summary;
}

export async function getPublishedEntries(options?: { limit?: number }): Promise<Entry[]> {
  const map = new Map<string, Entry>();

  // 1. Fetch published entries from Supabase
  try {
    const supabase = createStaticClient();
    const { data, error } = await supabase
      .from('entries')
      .select(
        'id, entry_type, status, title, slug, metadata, published_at, created_at, body_html'
      )
      .eq('status', 'published')
      .order('published_at', { ascending: false });

    if (!error && data) {
      (data as Entry[]).forEach((item) => {
        const s = item.slug || item.id;
        if (s) {
          let excerpt = item.metadata?.excerpt || item.metadata?.deck || '';
          let readingMinutes: number | undefined;
          if (item.body_html) {
            const cleanText = item.body_html
              .replace(/<[^>]+>/g, ' ')
              .replace(/\s+/g, ' ')
              .trim();
            const words = cleanText ? cleanText.split(/\s+/).length : 0;
            readingMinutes = Math.max(1, Math.ceil(words / 220));
            if (!excerpt || excerpt.length < 120 || excerpt === item.metadata?.deck) {
              excerpt = cleanText.slice(0, 220).trim();
              if (cleanText.length > 220) excerpt += '…';
            }
          }
          map.set(s, {
            id: item.id,
            user_id: '',
            title: item.title ?? null,
            slug: s,
            body_json: null,
            body_html: null,
            entry_type: item.entry_type || 'essay',
            status: 'published',
            metadata: pickSummaryMetadata(item.metadata, excerpt, readingMinutes),
            published_at: item.published_at ?? null,
            created_at: item.created_at || '',
            updated_at: '',
          });
        }
      });
    }
  } catch {
    // Allow static build to proceed with local archive if Supabase is unavailable
  }

  // 2. Load and merge WordPress historical archive
  try {
    const archivePath = path.join(
      process.cwd(),
      'public',
      'archive',
      'imported-entries.json'
    );
    if (fs.existsSync(archivePath)) {
      const parsed: Partial<Entry>[] = JSON.parse(fs.readFileSync(archivePath, 'utf8'));
      parsed.forEach((e, idx) => {
        const s = e.slug || e.id || `wp-${idx}`;
        const isPublished = e.status ? e.status === 'published' : true;
        if (s && !map.has(s) && isPublished) {
          const cleanText = e.body_html
            ? e.body_html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
            : '';
          const excerpt =
            e.metadata?.excerpt ||
            e.metadata?.deck ||
            (cleanText ? `${cleanText.slice(0, 160).trim()}${cleanText.length > 160 ? '…' : ''}` : '');
          const words = cleanText ? cleanText.split(/\s+/).length : 0;
          const readingMinutes = words > 0 ? Math.max(1, Math.ceil(words / 220)) : undefined;

          map.set(s, {
            id: e.id || s,
            user_id: '',
            title: e.title ?? null,
            slug: s,
            body_json: null,
            body_html: null,
            entry_type: e.entry_type || 'essay',
            status: 'published',
            metadata: pickSummaryMetadata(e.metadata, excerpt, readingMinutes),
            published_at: e.published_at ?? null,
            created_at: e.created_at || '',
            updated_at: '',
          });
        }
      });
    }
  } catch {
    // Ignore missing archive
  }

  const sorted = Array.from(map.values()).sort((a, b) => {
    const timeA = new Date(a.published_at || a.created_at || '').getTime() || 0;
    const timeB = new Date(b.published_at || b.created_at || '').getTime() || 0;
    return timeB - timeA;
  });

  if (options?.limit && options.limit > 0) {
    return sorted.slice(0, options.limit);
  }
  return sorted;
}
