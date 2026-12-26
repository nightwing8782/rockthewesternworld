import { createStaticClient } from '@/lib/supabase/server';
import { Entry } from '@/types/database';
import fs from 'fs';
import path from 'path';

export async function getPublishedEntries(): Promise<Entry[]> {
  const map = new Map<string, Entry>();

  // 1. Fetch published entries from Supabase
  try {
    const supabase = createStaticClient();
    const { data, error } = await supabase
      .from('entries')
      .select(
        'id, user_id, entry_type, status, title, slug, metadata, published_at, created_at, updated_at, body_html'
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
              excerpt = cleanText.slice(0, 280).trim();
              if (cleanText.length > 280) excerpt += '…';
            }
          }
          map.set(s, {
            ...item,
            body_html: null,
            metadata: {
              ...(item.metadata || {}),
              excerpt,
              ...(readingMinutes && !item.metadata?.readingTime
                ? { readingTime: `${readingMinutes} min read` }
                : {}),
            },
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
            (cleanText ? `${cleanText.slice(0, 180).trim()}${cleanText.length > 180 ? '…' : ''}` : '');
          const words = cleanText ? cleanText.split(/\s+/).length : 0;
          const readingMinutes = words > 0 ? Math.max(1, Math.ceil(words / 220)) : undefined;

          map.set(s, {
            id: e.id || s,
            user_id: e.user_id || '',
            title: e.title ?? null,
            slug: s,
            body_json: null,
            body_html: null,
            entry_type: e.entry_type || 'essay',
            status: e.status || 'published',
            metadata: {
              ...(e.metadata || {}),
              excerpt,
              ...(readingMinutes && !e.metadata?.readingTime
                ? { readingTime: `${readingMinutes} min read` }
                : {}),
            },
            published_at: e.published_at ?? null,
            created_at: e.created_at || '',
            updated_at: e.updated_at || '',
          });
        }
      });
    }
  } catch {
    // Ignore missing archive
  }

  return Array.from(map.values()).sort((a, b) => {
    const timeA = new Date(a.published_at || a.created_at || '').getTime() || 0;
    const timeB = new Date(b.published_at || b.created_at || '').getTime() || 0;
    return timeB - timeA;
  });
}
