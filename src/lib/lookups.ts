import { createClient } from '@/lib/supabase/client';

export interface ImageResult {
  id: string;
  title: string;
  url: string;
  thumbUrl: string;
  artist: string;
  category: string;
}

export const CURATED_ARCHIVE: ImageResult[] = [
  // The Jury by John Morgan
  {
    id: 'jury-1',
    title: 'The Jury (1861)',
    url: '/images/the-jury.jpg',
    thumbUrl: '/images/the-jury.jpg',
    artist: 'Painting by John Morgan (1823–1886)',
    category: 'potomac',
  },
  // Chicago & Architecture
  {
    id: 'chi-1',
    title: 'Chicago River & Marina City Towers at Twilight',
    url: '/images/chicago-river.jpg',
    thumbUrl: '/images/chicago-river.jpg',
    artist: 'Photo by Neal Kharawala',
    category: 'chicago',
  },
  {
    id: 'chi-2',
    title: 'Art Deco Facade & Chicago Architectural Geometry',
    url: 'https://images.unsplash.com/photo-1519501025264-65ba15a82390?w=1600&auto=format&fit=crop&q=80',
    thumbUrl: 'https://images.unsplash.com/photo-1519501025264-65ba15a82390?w=500&auto=format&fit=crop&q=80',
    artist: 'Photo by Sawyer Bengtson',
    category: 'chicago',
  },
  {
    id: 'chi-3',
    title: 'Chicago Loop Elevated Train & Historical Shadows',
    url: 'https://images.unsplash.com/photo-1526778548025-fa2f459cd5c1?w=1600&auto=format&fit=crop&q=80',
    thumbUrl: 'https://images.unsplash.com/photo-1526778548025-fa2f459cd5c1?w=500&auto=format&fit=crop&q=80',
    artist: 'Photo by Max Bender',
    category: 'chicago',
  },
  // Capitol & Potomac
  {
    id: 'cap-1',
    title: 'United States Capitol Dome Framed at Dusk',
    url: 'https://images.unsplash.com/photo-1541872703-74c5e44368f9?w=1600&auto=format&fit=crop&q=80',
    thumbUrl: 'https://images.unsplash.com/photo-1541872703-74c5e44368f9?w=500&auto=format&fit=crop&q=80',
    artist: 'Photo by Andy Feliciotti',
    category: 'potomac',
  },
  {
    id: 'cap-2',
    title: 'Supreme Court Classical Columns & Marble Facade',
    url: 'https://images.unsplash.com/photo-1589829545856-d10d557cf95f?w=1600&auto=format&fit=crop&q=80',
    thumbUrl: 'https://images.unsplash.com/photo-1589829545856-d10d557cf95f?w=500&auto=format&fit=crop&q=80',
    artist: 'Photo by Claire Anderson',
    category: 'potomac',
  },
  // Desert Sublime
  {
    id: 'des-1',
    title: 'American Western Desert Basin & Distant Mesa',
    url: 'https://images.unsplash.com/photo-1469854523086-cc02fe5d8800?w=1600&auto=format&fit=crop&q=80',
    thumbUrl: 'https://images.unsplash.com/photo-1469854523086-cc02fe5d8800?w=500&auto=format&fit=crop&q=80',
    artist: 'Photo by Austin Schmid',
    category: 'desert',
  },
  {
    id: 'des-2',
    title: 'Open Highway Across the Mojave Wilderness',
    url: 'https://images.unsplash.com/photo-1509316975850-ff9c5deb0cd9?w=1600&auto=format&fit=crop&q=80',
    thumbUrl: 'https://images.unsplash.com/photo-1509316975850-ff9c5deb0cd9?w=500&auto=format&fit=crop&q=80',
    artist: 'Photo by Jeremy Bishop',
    category: 'desert',
  },
  // Broadsheet & Typewriters
  {
    id: 'typ-1',
    title: 'Vintage Mechanical Typewriter & Fresh Heavy Stock',
    url: 'https://images.unsplash.com/photo-1526280760714-f9e8b06f3181?w=1600&auto=format&fit=crop&q=80',
    thumbUrl: 'https://images.unsplash.com/photo-1526280760714-f9e8b06f3181?w=500&auto=format&fit=crop&q=80',
    artist: 'Photo by Patrick Fore',
    category: 'broadsheet',
  },
  {
    id: 'typ-2',
    title: 'Historical Classical Library Stacks & Leather Folios',
    url: 'https://images.unsplash.com/photo-1507842229450-78212b4b455b?w=1600&auto=format&fit=crop&q=80',
    thumbUrl: 'https://images.unsplash.com/photo-1507842229450-78212b4b455b?w=500&auto=format&fit=crop&q=80',
    artist: 'Photo by Giammarco Boscaro',
    category: 'broadsheet',
  },
  // Jazz & Vinyl
  {
    id: 'jaz-1',
    title: 'Analog Vinyl Record Spinning on Turntable',
    url: 'https://images.unsplash.com/photo-1539375665275-f9de415ef9ac?w=1600&auto=format&fit=crop&q=80',
    thumbUrl: 'https://images.unsplash.com/photo-1539375665275-f9de415ef9ac?w=500&auto=format&fit=crop&q=80',
    artist: 'Photo by Adrian Kister',
    category: 'jazz',
  },
  {
    id: 'jaz-2',
    title: 'Brass Trombone in Smoky Club Light',
    url: 'https://images.unsplash.com/photo-1511192336575-5a79af67a629?w=1600&auto=format&fit=crop&q=80',
    thumbUrl: 'https://images.unsplash.com/photo-1511192336575-5a79af67a629?w=500&auto=format&fit=crop&q=80',
    artist: 'Photo by Jens Thekkeveettil',
    category: 'jazz',
  },
  // Cinema & Noir
  {
    id: 'cin-1',
    title: 'Vintage Cinema Marquee Glowing in Night Mist',
    url: 'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?w=1600&auto=format&fit=crop&q=80',
    thumbUrl: 'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?w=500&auto=format&fit=crop&q=80',
    artist: 'Photo by Kilyan Sockalingum',
    category: 'cinema',
  },
  {
    id: 'cin-2',
    title: 'Shadow and Architectural Silhouettes in Noir Light',
    url: 'https://images.unsplash.com/photo-1509198397868-475647b2a1e5?w=1600&auto=format&fit=crop&q=80',
    thumbUrl: 'https://images.unsplash.com/photo-1509198397868-475647b2a1e5?w=500&auto=format&fit=crop&q=80',
    artist: 'Photo by Joshua Fuller',
    category: 'cinema',
  },
];

export async function lookupImages(theme: string = '', query: string = ''): Promise<ImageResult[]> {
  let results = CURATED_ARCHIVE;
  if (theme) {
    results = results.filter((i) => i.category === theme);
  }
  if (query) {
    const q = query.toLowerCase();
    results = results.filter(
      (i) => i.title.toLowerCase().includes(q) || i.artist.toLowerCase().includes(q) || i.category.toLowerCase().includes(q)
    );
  }
  return results.length > 0 ? results : CURATED_ARCHIVE.slice(0, 6);
}

const comicCache = new Map<string, any[]>();
const bookCache = new Map<string, any[]>();

// 1. Books Search: Open Library Search API (No API key, native CORS)
export async function lookupBooks(query: string) {
  const cleanQ = query.trim();
  if (!cleanQ) return [];

  const cacheKey = cleanQ.toLowerCase();
  if (bookCache.has(cacheKey)) {
    return bookCache.get(cacheKey)!;
  }

  const results: any[] = [];
  const seenTitles = new Set<string>();

  try {
    const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(cleanQ)}&limit=10`;
    const res = await fetch(url);
    if (res.ok) {
      const data = await res.json();
      const docs = data.docs || [];
      docs.forEach((doc: any) => {
        const title = doc.title || 'Untitled Book';
        const key = title.toLowerCase();
        if (!seenTitles.has(key)) {
          seenTitles.add(key);
          const author = doc.author_name ? doc.author_name.join(', ') : 'Unknown';
          const year = doc.first_publish_year || (doc.publish_year ? doc.publish_year[0] : undefined);
          const publisher = doc.publisher ? doc.publisher[0] : '';
          const isbn = doc.isbn ? doc.isbn[0] : '';
          const page_count = doc.number_of_pages_median || undefined;

          // Cover URL priority: cover_i -> isbn -> null
          let cover_image_url: string | null = null;
          if (doc.cover_i) {
            cover_image_url = `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg`;
          } else if (isbn) {
            cover_image_url = `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg`;
          }

          results.push({
            id: doc.key || `ol-${Math.random()}`,
            title,
            author,
            creator: author,
            publisher,
            year,
            isbn,
            page_count,
            pageCount: page_count,
            cover_image_url,
            coverUrl: cover_image_url,
            openLibraryKey: doc.key,
          });
        }
      });
    }

    if (results.length > 0) {
      bookCache.set(cacheKey, results);
    }
  } catch (e) {
    console.warn('Open Library books lookup error:', e);
  }

  return results;
}

// 2. Comics Search: Dual Open Library + Comic Vine Integration
export async function lookupComics(query: string) {
  const cleanQ = query.trim();
  if (!cleanQ) return [];

  const cacheKey = cleanQ.toLowerCase();
  if (comicCache.has(cacheKey)) {
    return comicCache.get(cacheKey)!;
  }

  const results: any[] = [];
  const seenTitles = new Set<string>();

  // A. Primary: Open Library Direct Comic Index (Instant, Native CORS, 100% Reliable)
  try {
    const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(cleanQ)}&limit=12`;
    const res = await fetch(url);
    if (res.ok) {
      const data = await res.json();
      const docs = data.docs || [];
      docs.forEach((doc: any) => {
        const title = doc.title || 'Untitled Comic';
        const key = title.toLowerCase();
        if (!seenTitles.has(key)) {
          seenTitles.add(key);

          const authors = doc.author_name || [];
          const writer = authors.length > 0 ? authors[0] : '';
          const artist = authors.length > 1 ? authors[1] : '';
          const publisher = doc.publisher ? doc.publisher[0] : '';
          const year = doc.first_publish_year || (doc.publish_year ? doc.publish_year[0] : undefined);
          const isbn = doc.isbn ? doc.isbn[0] : null;
          const coverId = doc.cover_i;

          let coverUrl: string | null = null;
          if (coverId) {
            coverUrl = `https://covers.openlibrary.org/b/id/${coverId}-L.jpg`;
          } else if (isbn) {
            coverUrl = `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg`;
          }

          results.push({
            id: doc.key || `ol-comic-${Math.random()}`,
            series: title,
            title: title,
            writer,
            artist,
            publisher,
            year,
            isbn: isbn || '',
            cover_image_url: coverUrl,
            coverUrl: coverUrl,
          });
        }
      });
    }
  } catch (e) {
    console.warn('Open Library comic lookup error:', e);
  }

  // B. Secondary: Attempt Comic Vine via Proxy (if proxy succeeds)
  try {
    const apiKey = '19536a6ffbf466470d0146dd18640f8a2601629a';
    const targetUrl = `https://comicvine.gamespot.com/api/volumes/?api_key=${apiKey}&format=json&filter=name:${encodeURIComponent(cleanQ)}&field_list=id,name,publisher,start_year,count_of_issues,image&limit=6`;
    const proxyUrl = `https://api.allorigins.win/get?url=${encodeURIComponent(targetUrl)}`;

    const res = await fetch(proxyUrl, { signal: AbortSignal.timeout(3500) });
    if (res.ok) {
      const data = await res.json();
      const parsed = typeof data.contents === 'string' ? JSON.parse(data.contents) : data.contents;
      const items = parsed?.results || [];

      items.forEach((item: any) => {
        const name = item.name || 'Untitled Comic';
        const key = name.toLowerCase();
        const cover = item.image?.medium_url || item.image?.small_url || item.image?.super_url || null;
        if (!seenTitles.has(key)) {
          seenTitles.add(key);
          results.unshift({
            id: String(item.id),
            series: name,
            title: name,
            publisher: item.publisher?.name || 'Independent / Creator-Owned',
            year: item.start_year ? parseInt(item.start_year, 10) : undefined,
            issue_count: item.count_of_issues,
            comic_vine_id: item.id,
            cover_image_url: cover,
            coverUrl: cover,
          });
        }
      });
    }
  } catch (cvErr) {
    // Non-blocking: Open Library results are already captured
  }

  if (results.length > 0) {
    comicCache.set(cacheKey, results);
  }

  return results;
}

// 3. iTunes Search API for Records / Music Albums
export async function lookupMusic(query: string) {
  if (!query.trim()) return [];
  try {
    const url = 'https://itunes.apple.com/search?term=' + encodeURIComponent(query) + '&entity=album&limit=10';
    const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
    if (res.ok) {
      const data = await res.json();
      const items = data.results || [];
      return items.map((item: any) => {
        let artwork = item.artworkUrl100 || null;
        if (artwork) {
          artwork = artwork.replace('100x100bb', '600x600bb');
        }
        return {
          id: String(item.collectionId),
          title: item.collectionName || 'Untitled Album',
          artist: item.artistName || 'Unknown Artist',
          year: item.releaseDate ? item.releaseDate.substring(0, 4) : '',
          label: item.copyright || item.primaryGenreName || '',
          coverUrl: artwork,
          genre: item.primaryGenreName || '',
          trackCount: item.trackCount || null,
        };
      });
    }
  } catch (e) {
    console.warn('iTunes Music API lookup warning:', e);
  }
  return [];
}

// 4. iTunes Podcast Search API for Podcasts
export async function lookupPodcasts(query: string) {
  if (!query.trim()) return [];
  try {
    const url = 'https://itunes.apple.com/search?term=' + encodeURIComponent(query) + '&entity=podcast&limit=10';
    const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
    if (res.ok) {
      const data = await res.json();
      const items = data.results || [];
      return items.map((item: any) => ({
        id: String(item.collectionId || item.trackId),
        podcastName: item.collectionName || item.trackName || 'Untitled Podcast',
        creator: item.artistName || 'Unknown Host / Studio',
        network: item.artistName || '',
        artworkUrl: item.artworkUrl600 || item.artworkUrl100 || null,
        feedUrl: item.feedUrl || '',
        primaryGenre: item.primaryGenreName || '',
      }));
    }
  } catch (e) {
    console.warn('iTunes Podcast API lookup warning:', e);
  }
  return [];
}

export async function subscribeUser(
  email: string,
  honeypot: string = '',
  elapsedMs: number = 2000,
  source: string = 'broadsheet'
): Promise<{
  success: boolean;
  alreadySubscribed?: boolean;
  welcomeSent?: boolean;
  message: string;
}> {
  // 1. Silent rejection for automated bot submissions that fill the hidden honeypot
  if (honeypot && honeypot.trim().length > 0) {
    console.warn('Bot detected via honeypot field. Silently ignoring.');
    return { success: true, message: 'Subscribed to The Dispatch' };
  }

  // 2. Silent rejection for ultra-fast bot submissions (< 800ms)
  if (elapsedMs < 800) {
    console.warn('Bot detected via sub-second timing threshold. Silently ignoring.');
    return { success: true, message: 'Subscribed to The Dispatch' };
  }

  const cleanEmail = email.trim().toLowerCase();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(cleanEmail)) {
    throw new Error('Please provide a valid email address.');
  }

  // Primary path: newsletter-subscribe Edge Function (handles upsert, unsubscribe_token & welcome email)
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (supabaseUrl && supabaseAnonKey) {
    try {
      const res = await fetch(
        `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/newsletter-subscribe`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: supabaseAnonKey,
            Authorization: `Bearer ${supabaseAnonKey}`,
          },
          body: JSON.stringify({
            email: cleanEmail,
            honeypot,
            elapsedMs,
            source,
          }),
        }
      );

      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        return {
          success: true,
          alreadySubscribed: Boolean(data.alreadySubscribed),
          welcomeSent: Boolean(data.welcomeSent),
          message: data.alreadySubscribed
            ? 'You are already subscribed to The Dispatch.'
            : 'Welcome aboard — you are subscribed to The Dispatch.',
        };
      }
      if (res.status === 400 && data?.error) {
        throw new Error(String(data.error));
      }
    } catch (edgeErr: any) {
      if (edgeErr?.message === 'Please provide a valid email address.') {
        throw edgeErr;
      }
      console.warn('newsletter-subscribe Edge Function fallback triggered:', edgeErr);
    }
  }

  // Fallback path: direct Supabase insert if Edge Function is not yet deployed
  const supabase = createClient();
  const { error } = await supabase.from('subscribers').insert({
    email: cleanEmail,
    status: 'active',
  });

  if (error && !error.message.toLowerCase().includes('duplicate')) {
    throw new Error('Unable to save your subscription right now. Please try again.');
  }

  return {
    success: true,
    alreadySubscribed: Boolean(error),
    welcomeSent: false,
    message: error
      ? 'You are already subscribed to The Dispatch.'
      : 'Welcome aboard — you are subscribed to The Dispatch.',
  };
}
