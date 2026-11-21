'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createClient } from '@/lib/supabase/client';
import { trophyDb } from '@/lib/trophy/db';
import { saveBookToOpfs, getBookFromOpfs, isBookInOpfs, deleteBookFromOpfs, getOpfsBookIds } from '@/lib/trophy/opfs';
import { extractBookMetadata, extractBookInfo, detectFormat, unSquishWords } from '@/lib/trophy/metadataExtractor';
import { isMangaBook, isComicBook } from '@/lib/trophy/sectorClassifier';
import {
  TrophyBook,
  TrophyProgress,
  SeriesGroup,
  FilterCategory,
  SortOption,
  IngestionProgressState,
  ReaderSettings,
  GroupByMode,
} from '@/types/trophy';

const LOCAL_OVERRIDES_KEY = 'trophy_book_metadata_overrides';

function getLocalBookOverrides(): Record<string, Partial<TrophyBook>> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(LOCAL_OVERRIDES_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveLocalBookOverride(bookId: string, updates: Partial<TrophyBook>) {
  if (typeof window === 'undefined') return;
  try {
    const existing = getLocalBookOverrides();
    existing[bookId] = {
      ...(existing[bookId] || {}),
      ...updates,
    };
    localStorage.setItem(LOCAL_OVERRIDES_KEY, JSON.stringify(existing));
  } catch (e) {
    console.warn('[Trophy Library] Failed to save local metadata override:', e);
  }
}

async function requestPresignedUploadUrl(fileKey: string, contentType: string): Promise<string> {
  try {
    const { getPresignedUploadUrl } = await import('@/lib/trophy/s3');
    return await getPresignedUploadUrl(fileKey, contentType);
  } catch {
    const res = await fetch('/api/trophy/presign-upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileKey, contentType }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Upload authorization failed (${res.status})`);
    }
    const data = await res.json();
    return data.uploadUrl;
  }
}

async function requestStreamUrl(fileKey: string, expiresInSeconds = 86400): Promise<string> {
  try {
    const { getPresignedDownloadUrl } = await import('@/lib/trophy/s3');
    return await getPresignedDownloadUrl(fileKey, expiresInSeconds);
  } catch {
    const res = await fetch('/api/trophy/stream-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileKey, expiresInSeconds }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Streaming URL request failed (${res.status})`);
    }
    const data = await res.json();
    return data.streamUrl;
  }
}

export function useTrophyLibrary(user: any) {
  const [books, setBooks] = useState<TrophyBook[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem('rww_trophy_cached_books_v3');
        if (cached) return JSON.parse(cached);
      } catch {}
    }
    return [];
  });
  const [progressMap, setProgressMap] = useState<Map<string, TrophyProgress>>(new Map());
  const [isLoading, setIsLoading] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem('rww_trophy_cached_books_v3');
        if (cached && JSON.parse(cached).length > 0) return false;
      } catch {}
    }
    return true;
  });
  const [filter, setFilter] = useState<FilterCategory>('all');
  const [groupBy, setGroupBy] = useState<GroupByMode>('series');
  const [sortOption, setSortOption] = useState<SortOption>('recently-read');
  const [searchQuery, setSearchQuery] = useState('');
  const [ingestionProgress, setIngestionProgress] = useState<IngestionProgressState | null>(null);

  // Reader Settings State
  const [settings, setSettings] = useState<ReaderSettings>({
    readingDirection: 'ltr',
    dualPageLandscape: false,
    fitMode: 'contain',
    amberFilterPercent: 0,
    fontSize: 100,
    fontFamily: 'serif',
    epubTheme: 'sepia',
    zoomLevel: 100,
  });

  // Load Settings from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem('rww_trophy_settings');
      if (saved) {
        setSettings((prev) => ({ ...prev, ...JSON.parse(saved) }));
      }
    } catch (e) {}
  }, []);

  const updateSettings = useCallback((newSettings: Partial<ReaderSettings>) => {
    setSettings((prev) => {
      const updated = { ...prev, ...newSettings };
      try {
        localStorage.setItem('rww_trophy_settings', JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });
  }, []);

  const isFetchingRef = useRef(false);

  // 1. Fetch Books and Reading Progress from Supabase (Concurrent & Resilient)
  const loadLibrary = useCallback(async () => {
    if (!user) {
      setIsLoading(false);
      return;
    }

    if (isFetchingRef.current) return;
    isFetchingRef.current = true;

    // Safety timeout: dismiss full-screen synchronizing screen within 6 seconds even if PostgREST stalls
    const safetyTimer = setTimeout(() => {
      setIsLoading(false);
      isFetchingRef.current = false;
    }, 6000);

    try {
      const supabase = createClient();

      // Fetch all books in 1000-row pages to bypass PostgREST max_rows limit
      async function fetchAllBooks() {
        const pageSize = 1000;
        const all: any[] = [];
        let from = 0;
        while (true) {
          const { data, error } = await supabase
            .from('trophy_books')
            .select('*')
            .order('series', { ascending: true })
            .range(from, from + pageSize - 1);

          if (error) {
            console.warn('[Trophy Library] Error fetching books batch:', error);
            break;
          }
          if (data && data.length > 0) {
            all.push(...data);
            if (data.length < pageSize) break;
            from += pageSize;
          } else {
            break;
          }
        }
        return all;
      }

      // Fetch all progress records in 1000-row pages
      async function fetchAllProgress() {
        const pageSize = 1000;
        const all: any[] = [];
        let from = 0;
        while (true) {
          const { data, error } = await supabase
            .from('trophy_progress')
            .select('*')
            .range(from, from + pageSize - 1);

          if (error) {
            console.warn('[Trophy Library] Error fetching progress batch:', error);
            break;
          }
          if (data && data.length > 0) {
            all.push(...data);
            if (data.length < pageSize) break;
            from += pageSize;
          } else {
            break;
          }
        }
        return all;
      }

      // Fetch Books and Progress concurrently in parallel
      const [booksData, progressData] = await Promise.all([
        fetchAllBooks(),
        fetchAllProgress(),
      ]);

      const progMap = new Map<string, TrophyProgress>();
      if (progressData.length > 0) {
        progressData.forEach((p: TrophyProgress) => {
          progMap.set(p.book_id, p);
        });
      }
      setProgressMap(progMap);

      if (booksData.length > 0) {
        const localOverrides = getLocalBookOverrides();
        const offlineBookIds = await getOpfsBookIds();

        const hydrated: TrophyBook[] = booksData.map((book: any) => {
          const isOffline = offlineBookIds.has(book.id);
          let prog = progMap.get(book.id) || null;
          if (!prog && typeof window !== 'undefined') {
            try {
              localStorage.removeItem(`rww_trophy_prog_${book.id}`);
            } catch {}
          }
          const override = localOverrides[book.id] || {};
          const merged = { ...book, ...override };

          const cleanTitle = unSquishWords(merged.title || '');
          const cleanSeries =
            merged.series && merged.series !== 'Standalone'
              ? unSquishWords(merged.series)
              : merged.series || 'Standalone';

          return {
            ...merged,
            title: cleanTitle,
            series: cleanSeries,
            isOffline,
            progress: prog,
          };
        });

        setBooks(hydrated);

        try {
          if (typeof window !== 'undefined') {
            localStorage.removeItem('rww_trophy_cached_books');
            localStorage.setItem('rww_trophy_cached_books_v3', JSON.stringify(hydrated));
          }
        } catch {}
      }
    } catch (err) {
      console.error('[Trophy Library] Error loading library:', err);
    } finally {
      clearTimeout(safetyTimer);
      setIsLoading(false);
      isFetchingRef.current = false;
    }
  }, [user?.id]);

  useEffect(() => {
    loadLibrary();
  }, [loadLibrary]);

  // 2. Ingest New Book / Comic into Cloudflare R2 + Supabase + OPFS
  const ingestFiles = async (files: FileList | File[]) => {
    if (!user) return;
    const fileArray = Array.from(files);
    if (fileArray.length === 0) return;

    for (let i = 0; i < fileArray.length; i++) {
      const file = fileArray[i];
      const format = detectFormat(file.name);

      setIngestionProgress({
        isIngesting: true,
        currentFileIndex: i + 1,
        totalFiles: fileArray.length,
        currentFileName: file.name,
        statusMessage: `Extracting cover and metadata (${i + 1}/${fileArray.length})...`,
      });

      try {
        // Step A: Extract cover & metadata in browser
        const extracted = await extractBookInfo(file);

        // Step B: Get presigned upload URL for the main file
        setIngestionProgress((prev: any) => prev ? { ...prev, statusMessage: `Uploading ${file.name} to Cloudflare R2...` } : null);
        const cleanFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const fileKey = `books/${format}/${cleanFileName}`;
        const contentType = file.type || 'application/octet-stream';
        const uploadUrl = await requestPresignedUploadUrl(fileKey, contentType);

        // Step C: Upload directly to Cloudflare R2
        await fetch(uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': contentType },
          body: file,
        });

        // Step D: If cover was extracted, upload cover to R2
        let coverKey: string | null = null;
        let coverUrl: string | null = null;
        if (extracted.coverBlob) {
          try {
            coverKey = `covers/${cleanFileName}.jpg`;
            const coverUploadUrl = await requestPresignedUploadUrl(coverKey, 'image/jpeg');
            await fetch(coverUploadUrl, {
              method: 'PUT',
              headers: { 'Content-Type': 'image/jpeg' },
              body: extracted.coverBlob,
            });

            // Generate direct stream URL for cover
            coverUrl = await requestStreamUrl(coverKey, 86400 * 7);
          } catch (e) {
            console.warn('Cover upload to R2 warning:', e);
          }
        }

        // Step E: Insert into Supabase trophy_books
        setIngestionProgress((prev: any) => prev ? { ...prev, statusMessage: `Indexing in Supabase catalog...` } : null);
        const supabase = createClient();
        const newBookRecord = {
          user_id: user.id,
          title: extracted.title,
          series: extracted.series,
          issue_number: extracted.issueNumber,
          format,
          file_key: fileKey,
          file_size: file.size,
          cover_key: coverKey,
          cover_url: coverUrl,
          author: extracted.author || null,
          description: extracted.description || null,
          reading_direction: extracted.readingDirection || 'ltr',
          page_count: extracted.pageCount || 1,
          tags: [format.toUpperCase(), extracted.series !== 'Standalone' ? 'Series' : 'Single'],
        };

        const { data: inserted, error: insertError } = await supabase
          .from('trophy_books')
          .insert(newBookRecord)
          .select()
          .single();

        if (insertError) throw insertError;

        // Step F: Save copy into local OPFS for offline reading
        if (inserted?.id) {
          await saveBookToOpfs(inserted.id, file);
        }
      } catch (err: any) {
        console.error(`Error ingesting ${file.name}:`, err);
      }
    }

    setIngestionProgress(null);
    await loadLibrary();
  };

  // 3. Update Reading Progress (Bookmarks & Last Read)
  const updateProgress = useCallback(async (
    bookId: string,
    lastPage: number,
    totalPages: number,
    currentCfi?: string | null
  ) => {
    if (!user) return;
    const percentRead = totalPages > 0 ? Math.min(100, Math.round((lastPage / totalPages) * 100)) : 0;
    const isCompleted = percentRead >= 98;
    const nowIso = new Date().toISOString();

    const progData: TrophyProgress = {
      book_id: bookId,
      user_id: user.id,
      last_page: lastPage,
      total_pages: totalPages,
      percent_read: percentRead,
      current_cfi: currentCfi || null,
      completed: isCompleted,
      last_read_at: nowIso,
    };

    // Optimistic UI update
    setProgressMap((prev) => {
      const next = new Map(prev);
      next.set(bookId, progData);
      return next;
    });
    setBooks((prev) =>
      prev.map((b) => (b.id === bookId ? { ...b, progress: progData } : b))
    );

    // Save to localStorage and Supabase
    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem(`rww_trophy_prog_${bookId}`, JSON.stringify(progData));
      }
      const supabase = createClient();
      await supabase.from('trophy_progress').upsert(progData, {
        onConflict: 'book_id,user_id',
      });
    } catch (err) {
      console.warn('Error saving reading progress to cloud:', err);
    }
  }, [user]);

  const clearProgress = useCallback(async (bookId: string) => {
    // Optimistic UI update
    setProgressMap((prev) => {
      const next = new Map(prev);
      next.delete(bookId);
      return next;
    });
    setBooks((prev) =>
      prev.map((b) => (b.id === bookId ? { ...b, progress: null } : b))
    );

    // Save to localStorage and Supabase
    try {
      if (typeof window !== 'undefined') {
        localStorage.removeItem(`rww_trophy_prog_${bookId}`);
      }
      const supabase = createClient();
      if (user?.id) {
        await supabase.from('trophy_progress').delete().eq('book_id', bookId).eq('user_id', user.id);
      } else {
        await supabase.from('trophy_progress').delete().eq('book_id', bookId);
      }
    } catch (err) {
      console.warn('Error clearing reading progress:', err);
    }
  }, [user]);

  // 4. Toggle Offline Download in OPFS
  const toggleOffline = async (book: TrophyBook): Promise<boolean> => {
    const isCurrentlyOffline = await isBookInOpfs(book.id);

    if (isCurrentlyOffline) {
      await deleteBookFromOpfs(book.id);
      setBooks((prev) =>
        prev.map((b) => (b.id === book.id ? { ...b, isOffline: false } : b))
      );
      return false;
    } else {
      // Stream from R2 to store in OPFS
      try {
        const streamUrl = await requestStreamUrl(book.file_key, 86400);

        if (!streamUrl) throw new Error('Could not obtain download stream URL');

        const fileRes = await fetch(streamUrl);
        const blob = await fileRes.blob();
        await saveBookToOpfs(book.id, blob);

        setBooks((prev) =>
          prev.map((b) => (b.id === book.id ? { ...b, isOffline: true } : b))
        );
        return true;
      } catch (err) {
        console.error('Failed to download book for offline:', err);
        return false;
      }
    }
  };

  // 5. Update Book Metadata with Optimistic UI updates
  const updateBookMetadata = async (
    bookId: string,
    updates: Partial<TrophyBook>,
    applyToEntireSeries: boolean = false
  ) => {
    if (!user) return;
    const currentBook = books.find((b) => b.id === bookId);
    if (!currentBook) return;

    // 1. Persist to local storage immediately so it NEVER disappears across reloads
    saveLocalBookOverride(bookId, updates);
    if (applyToEntireSeries && updates.series && currentBook.series) {
      books.forEach((b) => {
        if (b.series === currentBook.series) {
          saveLocalBookOverride(b.id, {
            series: updates.series,
            ...(updates.author ? { author: updates.author } : {}),
            ...(updates.publisher ? { publisher: updates.publisher } : {}),
            ...(updates.franchise ? { franchise: updates.franchise } : {}),
            ...(updates.medium ? { medium: updates.medium } : {}),
          });
        }
      });
    }

    // 2. Optimistic UI update for instant shelf responsiveness
    setBooks((prev) =>
      prev.map((b) => {
        if (b.id === bookId) {
          return { ...b, ...updates };
        }
        if (applyToEntireSeries && updates.series && b.series === currentBook.series) {
          return {
            ...b,
            series: updates.series,
            ...(updates.author ? { author: updates.author } : {}),
            ...(updates.publisher ? { publisher: updates.publisher } : {}),
            ...(updates.franchise ? { franchise: updates.franchise } : {}),
            ...(updates.medium ? { medium: updates.medium } : {}),
          };
        }
        return b;
      })
    );

    // 3. Save changes to Supabase with adaptive fallback
    try {
      const supabase = createClient();
      const dbPayload: any = {};
      if (updates.title !== undefined) dbPayload.title = updates.title;
      if (updates.series !== undefined) dbPayload.series = updates.series;
      if (updates.issue_number !== undefined) dbPayload.issue_number = updates.issue_number;
      if (updates.author !== undefined) dbPayload.author = updates.author;
      if (updates.description !== undefined) dbPayload.description = updates.description;
      if (updates.reading_direction !== undefined) dbPayload.reading_direction = updates.reading_direction;
      if (updates.page_count !== undefined) dbPayload.page_count = updates.page_count;
      if (updates.cover_url !== undefined) dbPayload.cover_url = updates.cover_url;
      if (updates.medium !== undefined) dbPayload.medium = updates.medium;
      if (updates.genres !== undefined) dbPayload.genres = updates.genres;
      if (updates.volume_number !== undefined && updates.volume_number !== null) dbPayload.volume_number = updates.volume_number;
      if (updates.franchise !== undefined) dbPayload.franchise = updates.franchise;
      if (updates.illustrator !== undefined) dbPayload.illustrator = updates.illustrator;
      if (updates.publisher !== undefined) dbPayload.publisher = updates.publisher;
      if (updates.published_year !== undefined) dbPayload.published_year = updates.published_year;
      if (updates.isbn !== undefined) dbPayload.isbn = updates.isbn;
      if (updates.is_favorite !== undefined) dbPayload.is_favorite = updates.is_favorite;
      if (updates.rating !== undefined) dbPayload.rating = updates.rating;
      if (updates.story_arc !== undefined) dbPayload.story_arc = updates.story_arc;
      if (updates.collections !== undefined) dbPayload.collections = updates.collections;
      if (updates.aspect_ratio !== undefined) dbPayload.aspect_ratio = updates.aspect_ratio;

      // Try full payload first
      const { error: fullErr } = await supabase
        .from('trophy_books')
        .update(dbPayload)
        .eq('id', bookId);

      if (fullErr) {
        console.warn('[Trophy Library] Full payload update failed, falling back to core fields:', fullErr.message);
        // Fallback: core columns that are always present in trophy_books
        const corePayload: any = {
          title: updates.title || currentBook.title,
          series: updates.series || currentBook.series,
          issue_number: updates.issue_number !== undefined ? updates.issue_number : currentBook.issue_number,
          reading_direction: updates.reading_direction || currentBook.reading_direction,
        };
        if (updates.author !== undefined) corePayload.author = updates.author;
        if (updates.description !== undefined) corePayload.description = updates.description;
        if (updates.cover_url !== undefined) corePayload.cover_url = updates.cover_url;
        if (updates.page_count !== undefined) corePayload.page_count = updates.page_count;

        await supabase.from('trophy_books').update(corePayload).eq('id', bookId);
      }

      if (applyToEntireSeries && updates.series && currentBook.series) {
        await supabase
          .from('trophy_books')
          .update({
            series: updates.series,
            ...(updates.author ? { author: updates.author } : {}),
          })
          .eq('series', currentBook.series);
      }
    } catch (err) {
      console.warn('[Trophy Library] Supabase background save notice (local state persisted):', err);
    }
  };

  // 6. Delete Book
  const deleteBook = async (book: TrophyBook) => {
    if (!user) return;
    const confirm = window.confirm(`Delete "${book.title}" from The Trophy Room?`);
    if (!confirm) return;

    try {
      const supabase = createClient();
      await supabase.from('trophy_books').delete().eq('id', book.id);
      await deleteBookFromOpfs(book.id);
      setBooks((prev) => prev.filter((b) => b.id !== book.id));
    } catch (err) {
      console.error('Error deleting book:', err);
    }
  };

  // 7. Filtered and Sorted Books
  const filteredBooks = useMemo(() => {
    return books
      .filter((book) => {
        // Smart Shelf: Reading Now
        if (filter === 'reading-now') {
          const isReadingNow = book.progress && !book.progress.completed && book.progress.percent_read > 0;
          if (!isReadingNow) return false;
        }

        // Canonical Primary Medium Shelves
        if (filter === 'comic') {
          if (!isComicBook(book)) return false;
        }
        if (filter === 'manga') {
          if (!isMangaBook(book)) return false;
        }
        if (filter === 'cookbook') {
          const isCookbook = book.medium === 'cookbook' || (book.tags || []).includes('cookbook');
          if (!isCookbook) return false;
        }
        if (filter === 'tech') {
          const isTech = book.medium === 'tech' || (book.tags || []).includes('tech');
          if (!isTech) return false;
        }
        if (filter === 'reference') {
          const isRef = book.medium === 'reference' || (book.tags || []).includes('reference');
          if (!isRef) return false;
        }
        if (filter === 'trivia') {
          const isTrivia = book.medium === 'trivia' || (book.tags || []).includes('trivia');
          if (!isTrivia) return false;
        }
        if (filter === 'wellness') {
          const isWellness = book.medium === 'wellness' || (book.tags || []).includes('wellness');
          if (!isWellness) return false;
        }
        if (filter === 'novel') {
          const isNovel = book.medium === 'novel' || (book.tags || []).includes('novel');
          if (!isNovel) return false;
        }
        if (filter === 'writing') {
          const isWriting = book.medium === 'writing' || (book.tags || []).includes('writing');
          if (!isWriting) return false;
        }
        if (filter === 'periodical' || filter === 'magazine') {
          const isPeriodical = book.medium === 'periodical' || book.medium === 'magazine' || (book.tags || []).includes('magazine');
          if (!isPeriodical) return false;
        }
        if (filter === 'favorites' && !book.is_favorite) return false;

        // Raw Format Filter
        if (filter === 'cbz' && book.format !== 'cbz') return false;
        if (filter === 'epub' && book.format !== 'epub') return false;
        if (filter === 'pdf' && book.format !== 'pdf') return false;
        if (filter === 'offline' && !book.isOffline) return false;
        if (filter === 'in-progress' && (!book.progress || book.progress.completed || book.progress.percent_read === 0)) return false;
        if (filter === 'completed' && !book.progress?.completed) return false;

        // Search Filter
        if (searchQuery && typeof searchQuery === 'string' && searchQuery.trim()) {
          const q = searchQuery.toLowerCase().trim();
          const matchTitle = String(book.title || '').toLowerCase().includes(q);
          const matchSeries = String(book.series || '').toLowerCase().includes(q);
          const matchAuthor = String(book.author || '').toLowerCase().includes(q);
          const matchPublisher = String(book.publisher || '').toLowerCase().includes(q);
          const matchFranchise = String(book.franchise || '').toLowerCase().includes(q);
          const matchTags = Array.isArray(book.tags)
            ? book.tags.some((t) => typeof t === 'string' && t.toLowerCase().includes(q))
            : false;
          return matchTitle || matchSeries || matchAuthor || matchPublisher || matchFranchise || matchTags;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortOption === 'recently-read') {
          const aTime = a.progress?.last_read_at ? new Date(a.progress.last_read_at).getTime() : 0;
          const bTime = b.progress?.last_read_at ? new Date(b.progress.last_read_at).getTime() : 0;
          return bTime - aTime;
        }
        if (sortOption === 'title-asc') return String(a.title || '').localeCompare(String(b.title || ''));
        if (sortOption === 'progress-desc') {
          const aP = a.progress?.percent_read || 0;
          const bP = b.progress?.percent_read || 0;
          return bP - aP;
        }
        if (sortOption === 'issue-asc') return (Number(a.issue_number) || 1) - (Number(b.issue_number) || 1);
        // default: series-asc
        const seriesCompare = String(a.series || '').localeCompare(String(b.series || ''));
        if (seriesCompare !== 0) return seriesCompare;
        return (Number(a.issue_number) || 1) - (Number(b.issue_number) || 1);
      });
  }, [books, filter, searchQuery, sortOption]);

  // 7. Group Filtered Books dynamically into Stacks (by Series, Custom Collection, Medium, Publisher, Franchise, or Author)
  const seriesGroups = useMemo<SeriesGroup[]>(() => {
    const groupMap = new Map<string, TrophyBook[]>();

    filteredBooks.forEach((book) => {
      if (groupBy === 'collection') {
        const bookCollections = Array.isArray(book.collections) && book.collections.length > 0
          ? book.collections
          : ['Unassigned'];
        bookCollections.forEach((cName) => {
          const cleanName = (typeof cName === 'string' ? cName.trim() : '') || 'Unassigned';
          if (!groupMap.has(cleanName)) {
            groupMap.set(cleanName, []);
          }
          groupMap.get(cleanName)!.push(book);
        });
      } else if (groupBy === 'medium') {
        const mediumLabels: Record<string, string> = {
          comic: 'Comics & Graphic Novels',
          manga: 'Manga Sanctuary',
          cookbook: 'Cookbooks & Food',
          tech: 'Tech & Programming',
          reference: '101 & Reference Guides',
          trivia: 'Trivia & Curiosities',
          wellness: 'Wellness & Mindfulness',
          writing: 'Writing & Craft',
          periodical: 'Periodicals & Essays',
          magazine: 'Periodicals & Essays',
          novel: 'Novels & Literature',
        };
        const medKey = String(book.medium || (book.format === 'cbz' ? 'comic' : book.format === 'epub' ? 'novel' : 'comic')).toLowerCase();
        const mName = mediumLabels[medKey] || 'General Books';
        if (!groupMap.has(mName)) {
          groupMap.set(mName, []);
        }
        groupMap.get(mName)!.push(book);
      } else if (groupBy === 'publisher') {
        const pubName = (book.publisher && typeof book.publisher === 'string' ? book.publisher.trim() : '') || 'Indie / Self-Published';
        if (!groupMap.has(pubName)) {
          groupMap.set(pubName, []);
        }
        groupMap.get(pubName)!.push(book);
      } else if (groupBy === 'franchise') {
        const franName = (book.franchise && typeof book.franchise === 'string' ? book.franchise.trim() : '') || 'Standalone Works';
        if (!groupMap.has(franName)) {
          groupMap.set(franName, []);
        }
        groupMap.get(franName)!.push(book);
      } else if (groupBy === 'author') {
        const authName = (book.author && typeof book.author === 'string' ? book.author.trim() : '') || 'Various Creators';
        if (!groupMap.has(authName)) {
          groupMap.set(authName, []);
        }
        groupMap.get(authName)!.push(book);
      } else {
        // Default: Series — never collapse unrelated 'Standalone' books into a single giant pile
        const rawSeries = book.series && typeof book.series === 'string' ? book.series.trim() : '';
        if (!rawSeries || rawSeries.toLowerCase() === 'standalone') {
          const singleKey = `__standalone__${book.id}`;
          groupMap.set(singleKey, [book]);
        } else {
          if (!groupMap.has(rawSeries)) {
            groupMap.set(rawSeries, []);
          }
          groupMap.get(rawSeries)!.push(book);
        }
      }
    });

    const groups: SeriesGroup[] = [];

    groupMap.forEach((sBooks, rawGroupKey) => {
      const seriesName = rawGroupKey.startsWith('__standalone__')
        ? sBooks[0]?.title || 'Standalone'
        : rawGroupKey;
      // Sort issues/items ascending
      sBooks.sort((a, b) => (Number(a.issue_number) || 1) - (Number(b.issue_number) || 1));
      const totalIssues = sBooks.length;
      const completedIssues = sBooks.filter((b) => b.progress?.completed).length;

      // Primary cover from issue 1 or first available that has cover_url
      const coverBook = sBooks.find((b) => b.cover_url) || sBooks[0];
      const formats = Array.from(new Set(sBooks.map((b) => b.format)));

      // Find latest read time
      let lastReadAt = 0;
      sBooks.forEach((b) => {
        if (b.progress?.last_read_at) {
          const t = new Date(b.progress.last_read_at).getTime();
          if (t > lastReadAt) lastReadAt = t;
        }
      });

      groups.push({
        seriesName,
        books: sBooks,
        totalIssues,
        completedIssues,
        coverUrl: coverBook?.cover_url || null,
        formats,
        lastReadAt,
        medium: sBooks[0]?.medium,
        publisher: sBooks[0]?.publisher,
        franchise: sBooks[0]?.franchise,
        groupByType: groupBy,
      });
    });

    // Sort series/collection groups
    return groups.sort((a, b) => {
      if (sortOption === 'recently-read') return b.lastReadAt - a.lastReadAt;
      if (sortOption === 'series-asc') return String(a.seriesName || '').localeCompare(String(b.seriesName || ''));
      if (sortOption === 'title-asc') return String(a.seriesName || '').localeCompare(String(b.seriesName || ''));
      return String(a.seriesName || '').localeCompare(String(b.seriesName || ''));
    });
  }, [filteredBooks, groupBy, sortOption]);

  return {
    books,
    filteredBooks,
    seriesGroups,
    progressMap,
    isLoading,
    filter,
    setFilter,
    groupBy,
    setGroupBy,
    sortOption,
    setSortOption,
    searchQuery,
    setSearchQuery,
    ingestionProgress,
    settings,
    updateSettings,
    ingestFiles,
    updateProgress,
    clearProgress,
    updateBookMetadata,
    toggleOffline,
    deleteBook,
    loadLibrary,
  };
}
