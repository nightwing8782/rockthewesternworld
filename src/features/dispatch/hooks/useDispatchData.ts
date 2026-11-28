'use client';

import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { sanitizeHtml } from '@/lib/security/sanitize';
import type {
  DispatchAlertMode,
  DispatchCandidate,
  DispatchOutboundLink,
  DispatchPost,
  DispatchRadarCandidateItem,
  DispatchReaderPost,
  DispatchSimilarPostItem,
  DispatchSource,
  DispatchSourceType,
  DispatchWildcard,
  DispatchWildcardItem,
  SemanticDiscoverySummary,
} from '@/types/dispatch';
import {
  deriveSiteHomeUrl,
  discoverFeedInBrowser,
  extractHostnameLabel,
  inferSourceType,
  normalizeHttpUrl,
} from '../utils/feedDiscovery';
import { createStudioDraftFromDispatchPost } from '../utils/studioDraft';
import type { ClipArticlePayload, ClipArticleResult } from '../utils/clipper';

export type DispatchActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string };

export interface UseDispatchDataProps {
  userId: string | null;
}

export function useDispatchData({ userId }: UseDispatchDataProps) {
  const [sources, setSources] = useState<DispatchSource[]>([]);
  const [posts, setPosts] = useState<DispatchReaderPost[]>([]);
  const [candidates, setCandidates] = useState<DispatchRadarCandidateItem[]>([]);
  const [wildcards, setWildcards] = useState<DispatchWildcardItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const fetchDispatchSnapshot = useCallback(async () => {
    const supabase = createClient();
    const [sourcesRes, postsRes, candidatesRes, wildcardsRes] =
      await Promise.all([
        supabase
          .from('dispatch_sources')
          .select('*')
          .order('created_at', { ascending: true }),
        supabase
          .from('dispatch_posts')
          .select(
            'id, source_id, guid, title, url, author, published_at, summary, content_html, outbound_links, is_emailed, is_starred, is_read, created_at'
          )
          .order('published_at', { ascending: false })
          .limit(150),
        supabase
          .from('dispatch_candidates')
          .select('*')
          .eq('status', 'pending')
          .order('mention_count', { ascending: false })
          .order('last_seen_at', { ascending: false })
          .limit(50),
        supabase
          .from('dispatch_wildcards')
          .select('*')
          .eq('status', 'pending')
          .order('similarity_score', { ascending: false })
          .order('discovered_at', { ascending: false })
          .limit(20),
      ]);

    if (sourcesRes.error) throw new Error(sourcesRes.error.message);
    if (postsRes.error) throw new Error(postsRes.error.message);
    if (candidatesRes.error) throw new Error(candidatesRes.error.message);

    const loadedSources = (sourcesRes.data ?? []) as DispatchSource[];
    const sourceById = new Map(loadedSources.map((s) => [s.id, s]));

    const loadedPosts: DispatchReaderPost[] = (
      (postsRes.data ?? []) as DispatchPost[]
    ).map((post) => {
      const source = sourceById.get(post.source_id);
      const cleanedHtml = post.content_html
        ? sanitizeHtml(post.content_html)
        : null;
      return {
        id: post.id,
        sourceId: post.source_id,
        sourceName: source?.name ?? 'Unknown Source',
        sourceSiteUrl: source?.site_url ?? post.url,
        sourceType:
          source?.source_type ??
          inferSourceType(source?.site_url ?? post.url, source?.feed_url),
        title: post.title,
        url: post.url,
        author: post.author,
        publishedAt: post.published_at,
        summary: post.summary,
        sanitizedHtml: cleanedHtml || null,
        outboundLinks: Array.isArray(post.outbound_links)
          ? (post.outbound_links as DispatchOutboundLink[])
          : [],
        isStarred: Boolean(post.is_starred),
        isRead: Boolean(post.is_read),
      };
    });

    const loadedCandidates: DispatchRadarCandidateItem[] = (
      (candidatesRes.data ?? []) as DispatchCandidate[]
    ).map((candidate) => {
      const via = candidate.found_via_source_id
        ? sourceById.get(candidate.found_via_source_id)
        : undefined;
      return {
        id: candidate.id,
        domain: candidate.domain,
        samplePostUrl: candidate.sample_post_url,
        sampleTitle: candidate.sample_title,
        mentionCount: candidate.mention_count,
        lastSeenAt: candidate.last_seen_at,
        foundViaSourceName: via?.name ?? null,
        foundViaSourceUrl: via?.site_url ?? null,
      };
    });

    // Gracefully degrade if V2.0 SQL migration has not been applied yet
    const loadedWildcards: DispatchWildcardItem[] = wildcardsRes.error
      ? []
      : ((wildcardsRes.data ?? []) as DispatchWildcard[]).map((wildcard) => ({
          id: wildcard.id,
          url: wildcard.url,
          domain: wildcard.domain,
          siteUrl: wildcard.site_url,
          title: wildcard.title,
          author: wildcard.author,
          summary: wildcard.summary,
          publishedAt: wildcard.published_at,
          directoryName: wildcard.directory_name,
          similarityScore: Number(wildcard.similarity_score ?? 0),
          matchedPostId: wildcard.matched_post_id,
          matchedPostTitle: wildcard.matched_post_title,
          matchedSourceName: wildcard.matched_source_name,
          discoveredAt: wildcard.discovered_at,
        }));

    return { loadedSources, loadedPosts, loadedCandidates, loadedWildcards };
  }, []);

  const loadAll = useCallback(
    async (isManualRefresh = false) => {
      if (!userId) return;
      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setLoadError(null);

      try {
        const {
          loadedSources,
          loadedPosts,
          loadedCandidates,
          loadedWildcards,
        } = await fetchDispatchSnapshot();
        setSources(loadedSources);
        setPosts(loadedPosts);
        setCandidates(loadedCandidates);
        setWildcards(loadedWildcards);
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to load Dispatch Reader tables from Supabase.';
        setLoadError(message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [userId, fetchDispatchSnapshot]
  );

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;

    fetchDispatchSnapshot()
      .then(
        ({ loadedSources, loadedPosts, loadedCandidates, loadedWildcards }) => {
          if (cancelled) return;
          setSources(loadedSources);
          setPosts(loadedPosts);
          setCandidates(loadedCandidates);
          setWildcards(loadedWildcards);
          setLoadError(null);
        }
      )
      .catch((err) => {
        if (cancelled) return;
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to load Dispatch Reader tables from Supabase.';
        setLoadError(message);
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [userId, fetchDispatchSnapshot]);

  const toggleStar = useCallback(
    async (
      postId: string,
      nextStarred: boolean
    ): Promise<DispatchActionResult<{ id: string; isStarred: boolean }>> => {
      setPosts((prev) =>
        prev.map((p) => (p.id === postId ? { ...p, isStarred: nextStarred } : p))
      );

      try {
        const supabase = createClient();
        const { error } = await supabase
          .from('dispatch_posts')
          .update({ is_starred: nextStarred })
          .eq('id', postId);

        if (error) {
          setPosts((prev) =>
            prev.map((p) =>
              p.id === postId ? { ...p, isStarred: !nextStarred } : p
            )
          );
          return { ok: false, error: error.message };
        }

        return { ok: true, data: { id: postId, isStarred: nextStarred } };
      } catch (err) {
        setPosts((prev) =>
          prev.map((p) =>
            p.id === postId ? { ...p, isStarred: !nextStarred } : p
          )
        );
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to update star.',
        };
      }
    },
    []
  );

  const toggleRead = useCallback(
    async (
      postId: string,
      nextRead: boolean
    ): Promise<DispatchActionResult<{ id: string; isRead: boolean }>> => {
      setPosts((prev) =>
        prev.map((p) => (p.id === postId ? { ...p, isRead: nextRead } : p))
      );

      try {
        const supabase = createClient();
        const { error } = await supabase
          .from('dispatch_posts')
          .update({ is_read: nextRead })
          .eq('id', postId);

        if (error) {
          setPosts((prev) =>
            prev.map((p) =>
              p.id === postId ? { ...p, isRead: !nextRead } : p
            )
          );
          return { ok: false, error: error.message };
        }

        return { ok: true, data: { id: postId, isRead: nextRead } };
      } catch (err) {
        setPosts((prev) =>
          prev.map((p) => (p.id === postId ? { ...p, isRead: !nextRead } : p))
        );
        return {
          ok: false,
          error:
            err instanceof Error ? err.message : 'Failed to update read state.',
        };
      }
    },
    []
  );

  const markManyRead = useCallback(
    async (
      postIds: string[]
    ): Promise<DispatchActionResult<{ count: number }>> => {
      const uniqueIds = Array.from(new Set(postIds)).filter(Boolean);
      if (uniqueIds.length === 0) {
        return { ok: true, data: { count: 0 } };
      }

      const idSet = new Set(uniqueIds);
      setPosts((prev) =>
        prev.map((p) => (idSet.has(p.id) ? { ...p, isRead: true } : p))
      );

      try {
        const supabase = createClient();
        const { error } = await supabase
          .from('dispatch_posts')
          .update({ is_read: true })
          .in('id', uniqueIds);

        if (error) {
          setPosts((prev) =>
            prev.map((p) => (idSet.has(p.id) ? { ...p, isRead: false } : p))
          );
          return { ok: false, error: error.message };
        }

        return { ok: true, data: { count: uniqueIds.length } };
      } catch (err) {
        setPosts((prev) =>
          prev.map((p) => (idSet.has(p.id) ? { ...p, isRead: false } : p))
        );
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Failed to mark dispatches as read.',
        };
      }
    },
    []
  );

  const addSource = useCallback(
    async (input: {
      siteUrl: string;
      alertMode: DispatchAlertMode;
      sourceType?: DispatchSourceType;
      captureMethod?: 'rss' | 'email';
      inboundSenderPattern?: string;
      manualFeedUrl?: string;
      manualName?: string;
    }): Promise<DispatchActionResult<DispatchSource>> => {
      const normalizedInputUrl = normalizeHttpUrl(input.siteUrl);
      if (!normalizedInputUrl) {
        return {
          ok: false,
          error: 'Please enter a valid http(s) website URL.',
        };
      }

      let resolvedSiteUrl =
        deriveSiteHomeUrl(normalizedInputUrl) || normalizedInputUrl;
      let resolvedName = input.manualName?.trim() || '';

      // V1.4+: Direct Inbound Email Newsletter allowlist creation (zero RSS probe)
      if (input.captureMethod === 'email') {
        if (!resolvedName) {
          resolvedName = extractHostnameLabel(resolvedSiteUrl);
        }

        let emailFeedUrl: string;
        try {
          const parsed = new URL(resolvedSiteUrl);
          const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
          const cleanPath = parsed.pathname.replace(/\/+$/, '');
          emailFeedUrl = `email://${host}${cleanPath}`;
        } catch {
          emailFeedUrl = `email://${resolvedName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
        }

        const cleanedPattern = (input.inboundSenderPattern ?? '')
          .split(',')
          .map((p) => p.trim().toLowerCase())
          .filter(Boolean)
          .join(',');

        if (!cleanedPattern) {
          return {
            ok: false,
            error:
              'Enter at least one sender matcher (such as the newsletter domain, sender email, or publication name).',
          };
        }

        try {
          const supabase = createClient();
          const { data, error } = await supabase
            .from('dispatch_sources')
            .insert({
              name: resolvedName,
              site_url: resolvedSiteUrl,
              feed_url: emailFeedUrl,
              alert_mode: input.alertMode,
              capture_method: 'email',
              source_type: input.sourceType ?? 'newsletter',
              inbound_sender_pattern: cleanedPattern,
              is_active: true,
            })
            .select('*')
            .single();

          if (error) {
            if (error.code === '23505') {
              return {
                ok: false,
                error: 'This newsletter is already in your VIP Sources.',
              };
            }
            return { ok: false, error: error.message };
          }

          const inserted = data as DispatchSource;
          setSources((prev) => [...prev, inserted]);
          return { ok: true, data: inserted };
        } catch (err) {
          return {
            ok: false,
            error:
              err instanceof Error
                ? err.message
                : 'Failed to add email newsletter source.',
          };
        }
      }

      let feedUrl: string | null = input.manualFeedUrl?.trim()
        ? normalizeHttpUrl(input.manualFeedUrl)
        : null;
      let discoveredType: DispatchSourceType | undefined;

      if (input.manualFeedUrl?.trim() && !feedUrl) {
        return {
          ok: false,
          error: 'The manual RSS/Atom feed URL is not a valid http(s) URL.',
        };
      }

      if (!feedUrl) {
        const discovered = await discoverFeedInBrowser(normalizedInputUrl);
        feedUrl = discovered.feedUrl;
        if (discovered.siteUrl) {
          resolvedSiteUrl = discovered.siteUrl;
        }
        if (!resolvedName && discovered.siteTitle) {
          resolvedName = discovered.siteTitle;
        }
        discoveredType = discovered.sourceType;
      }

      if (!feedUrl) {
        return {
          ok: false,
          error:
            'Could not auto-detect an RSS/Atom feed for that URL. Click "Specify feed URL manually" to enter a direct feed, or switch to "Inbound Email Newsletter" above.',
        };
      }

      if (!resolvedName) {
        resolvedName = extractHostnameLabel(resolvedSiteUrl);
      }

      const resolvedSourceType: DispatchSourceType =
        input.sourceType ??
        discoveredType ??
        inferSourceType(resolvedSiteUrl, feedUrl);

      try {
        const supabase = createClient();
        const { data, error } = await supabase
          .from('dispatch_sources')
          .insert({
            name: resolvedName,
            site_url: resolvedSiteUrl,
            feed_url: feedUrl,
            alert_mode: input.alertMode,
            source_type: resolvedSourceType,
            is_active: true,
          })
          .select('*')
          .single();

        if (error) {
          if (error.code === '23505') {
            return {
              ok: false,
              error: 'This writer or feed URL is already in your VIP Sources.',
            };
          }
          return { ok: false, error: error.message };
        }

        const inserted = data as DispatchSource;
        setSources((prev) => [...prev, inserted]);

        // Mark matching discovery candidate as subscribed if present
        const domain = extractHostnameLabel(resolvedSiteUrl).toLowerCase();
        await supabase
          .from('dispatch_candidates')
          .update({ status: 'subscribed' })
          .eq('domain', domain);

        setCandidates((prev) => prev.filter((c) => c.domain !== domain));

        return { ok: true, data: inserted };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to add source.',
        };
      }
    },
    []
  );

  const updateSourceType = useCallback(
    async (
      sourceId: string,
      sourceType: DispatchSourceType
    ): Promise<DispatchActionResult<DispatchSource>> => {
      const previous = sources.find((s) => s.id === sourceId);
      setSources((prev) =>
        prev.map((s) =>
          s.id === sourceId ? { ...s, source_type: sourceType } : s
        )
      );
      setPosts((prev) =>
        prev.map((p) => (p.sourceId === sourceId ? { ...p, sourceType } : p))
      );

      try {
        const supabase = createClient();
        const { data, error } = await supabase
          .from('dispatch_sources')
          .update({ source_type: sourceType })
          .eq('id', sourceId)
          .select('*')
          .single();

        if (error) {
          if (previous) {
            setSources((prev) =>
              prev.map((s) => (s.id === sourceId ? previous : s))
            );
            const prevType = previous.source_type ?? 'blog';
            setPosts((prev) =>
              prev.map((p) =>
                p.sourceId === sourceId ? { ...p, sourceType: prevType } : p
              )
            );
          }
          return { ok: false, error: error.message };
        }

        return { ok: true, data: data as DispatchSource };
      } catch (err) {
        if (previous) {
          setSources((prev) =>
            prev.map((s) => (s.id === sourceId ? previous : s))
          );
          const prevType = previous.source_type ?? 'blog';
          setPosts((prev) =>
            prev.map((p) =>
              p.sourceId === sourceId ? { ...p, sourceType: prevType } : p
            )
          );
        }
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Failed to update source type.',
        };
      }
    },
    [sources]
  );

  const updateSourceAlertMode = useCallback(
    async (
      sourceId: string,
      alertMode: DispatchAlertMode
    ): Promise<DispatchActionResult<DispatchSource>> => {
      const previous = sources.find((s) => s.id === sourceId);
      setSources((prev) =>
        prev.map((s) => (s.id === sourceId ? { ...s, alert_mode: alertMode } : s))
      );

      try {
        const supabase = createClient();
        const { data, error } = await supabase
          .from('dispatch_sources')
          .update({ alert_mode: alertMode })
          .eq('id', sourceId)
          .select('*')
          .single();

        if (error) {
          if (previous) {
            setSources((prev) =>
              prev.map((s) => (s.id === sourceId ? previous : s))
            );
          }
          return { ok: false, error: error.message };
        }

        return { ok: true, data: data as DispatchSource };
      } catch (err) {
        if (previous) {
          setSources((prev) =>
            prev.map((s) => (s.id === sourceId ? previous : s))
          );
        }
        return {
          ok: false,
          error:
            err instanceof Error ? err.message : 'Failed to update alert mode.',
        };
      }
    },
    [sources]
  );

  const toggleSourceActive = useCallback(
    async (
      sourceId: string,
      isActive: boolean
    ): Promise<DispatchActionResult<DispatchSource>> => {
      const previous = sources.find((s) => s.id === sourceId);
      setSources((prev) =>
        prev.map((s) => (s.id === sourceId ? { ...s, is_active: isActive } : s))
      );

      try {
        const supabase = createClient();
        const { data, error } = await supabase
          .from('dispatch_sources')
          .update({ is_active: isActive })
          .eq('id', sourceId)
          .select('*')
          .single();

        if (error) {
          if (previous) {
            setSources((prev) =>
              prev.map((s) => (s.id === sourceId ? previous : s))
            );
          }
          return { ok: false, error: error.message };
        }

        return { ok: true, data: data as DispatchSource };
      } catch (err) {
        if (previous) {
          setSources((prev) =>
            prev.map((s) => (s.id === sourceId ? previous : s))
          );
        }
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Failed to update source status.',
        };
      }
    },
    [sources]
  );

  const removeSource = useCallback(
    async (
      sourceId: string
    ): Promise<DispatchActionResult<{ id: string; name: string }>> => {
      const previousSource = sources.find((s) => s.id === sourceId);
      const previousPosts = posts;

      setSources((prev) => prev.filter((s) => s.id !== sourceId));
      setPosts((prev) => prev.filter((p) => p.sourceId !== sourceId));

      try {
        const supabase = createClient();
        const { error } = await supabase
          .from('dispatch_sources')
          .delete()
          .eq('id', sourceId);

        if (error) {
          if (previousSource) {
            setSources((prev) => [...prev, previousSource]);
            setPosts(previousPosts);
          }
          return { ok: false, error: error.message };
        }

        return {
          ok: true,
          data: { id: sourceId, name: previousSource?.name ?? 'Source' },
        };
      } catch (err) {
        if (previousSource) {
          setSources((prev) => [...prev, previousSource]);
          setPosts(previousPosts);
        }
        return {
          ok: false,
          error:
            err instanceof Error ? err.message : 'Failed to remove source.',
        };
      }
    },
    [sources, posts]
  );

  const promoteCandidate = useCallback(
    async (
      candidate: DispatchRadarCandidateItem,
      manualFeedUrl?: string
    ): Promise<
      DispatchActionResult<{ source: DispatchSource }> & {
        needsManualFeed?: boolean;
      }
    > => {
      const siteUrl = `https://${candidate.domain}/`;
      let feedUrl: string | null = manualFeedUrl?.trim()
        ? normalizeHttpUrl(manualFeedUrl)
        : null;
      let siteTitle: string | null = null;

      if (manualFeedUrl?.trim() && !feedUrl) {
        return {
          ok: false,
          error: 'Please enter a valid http(s) RSS/Atom feed URL.',
          needsManualFeed: true,
        };
      }

      if (!feedUrl) {
        const discovered = await discoverFeedInBrowser(siteUrl);
        feedUrl = discovered.feedUrl;
        siteTitle = discovered.siteTitle;
      }

      if (!feedUrl) {
        return {
          ok: false,
          error: `Could not auto-detect an RSS/Atom feed on ${candidate.domain}. Paste the direct feed URL below to complete promotion.`,
          needsManualFeed: true,
        };
      }

      const name = siteTitle || candidate.domain;

      try {
        const supabase = createClient();
        const { data: insertedSource, error: insertError } = await supabase
          .from('dispatch_sources')
          .insert({
            name,
            site_url: siteUrl,
            feed_url: feedUrl,
            alert_mode: 'daily_digest',
            is_active: true,
          })
          .select('*')
          .single();

        if (insertError) {
          return { ok: false, error: insertError.message };
        }

        const { error: updateErr } = await supabase
          .from('dispatch_candidates')
          .update({ status: 'subscribed' })
          .eq('id', candidate.id);

        if (updateErr) {
          return { ok: false, error: updateErr.message };
        }

        const source = insertedSource as DispatchSource;
        setSources((prev) => [...prev, source]);
        setCandidates((prev) => prev.filter((c) => c.id !== candidate.id));

        return { ok: true, data: { source } };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Failed to promote candidate.',
        };
      }
    },
    []
  );

  const dismissCandidate = useCallback(
    async (
      candidateId: string
    ): Promise<DispatchActionResult<{ id: string }>> => {
      try {
        const supabase = createClient();
        const { error } = await supabase
          .from('dispatch_candidates')
          .update({ status: 'dismissed' })
          .eq('id', candidateId);

        if (error) {
          return { ok: false, error: error.message };
        }

        setCandidates((prev) => prev.filter((c) => c.id !== candidateId));
        return { ok: true, data: { id: candidateId } };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Failed to dismiss candidate.',
        };
      }
    },
    []
  );

  const sendToStudioDraft = useCallback(
    async (
      post: DispatchReaderPost,
      options?: { selectedQuote?: string | null }
    ): Promise<
      DispatchActionResult<{ draftId: string; usedSelection: boolean }>
    > => {
      if (!userId) {
        return {
          ok: false,
          error: 'Sign in with your Studio credentials to create a draft.',
        };
      }
      const res = await createStudioDraftFromDispatchPost(post, userId, {
        selectedQuote: options?.selectedQuote,
      });
      if (!res.ok) {
        return { ok: false, error: res.error };
      }

      // V1.2: Automatically star the post in dispatch_posts when sent to Studio
      if (!post.isStarred) {
        setPosts((prev) =>
          prev.map((p) => (p.id === post.id ? { ...p, isStarred: true } : p))
        );
        try {
          const supabase = createClient();
          await supabase
            .from('dispatch_posts')
            .update({ is_starred: true })
            .eq('id', post.id);
        } catch {
          // Non-fatal if auto-star fails; draft was already created cleanly
        }
      }

      return {
        ok: true,
        data: { draftId: res.draftId, usedSelection: res.usedSelection },
      };
    },
    [userId]
  );

  const [syncing, setSyncing] = useState<boolean>(false);

  const syncFeedsNow = useCallback(
    async (options?: {
      scanBlogrolls?: boolean;
    }): Promise<
      DispatchActionResult<{
        sourcesProcessed: number;
        newPostsInserted: number;
        candidatesTouched: number;
        blogrollCandidatesAdded: number;
      }>
    > => {
      if (!userId) {
        return {
          ok: false,
          error: 'Sign in with your Studio credentials to sync feeds.',
        };
      }

      setSyncing(true);
      try {
        const supabase = createClient();
        const { data, error } = await supabase.functions.invoke(
          'dispatch-ingest',
          {
            body: options?.scanBlogrolls ? { scanBlogrolls: true } : {},
          }
        );

        if (error) {
          return {
            ok: false,
            error:
              error.message ||
              'Could not reach the dispatch-ingest Supabase Edge Function.',
          };
        }

        if (data && data.ok === false && data.error) {
          return { ok: false, error: String(data.error) };
        }

        await loadAll(true);

        return {
          ok: true,
          data: {
            sourcesProcessed: Number(data?.sourcesProcessed ?? 0),
            newPostsInserted: Number(data?.newPostsInserted ?? 0),
            candidatesTouched: Number(data?.candidatesTouched ?? 0),
            blogrollCandidatesAdded: Number(data?.blogrollCandidatesAdded ?? 0),
          },
        };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Failed invoking dispatch-ingest Edge Function.',
        };
      } finally {
        setSyncing(false);
      }
    },
    [userId, loadAll]
  );

  const [clipping, setClipping] = useState<boolean>(false);

  const clipArticle = useCallback(
    async (
      payload: ClipArticlePayload
    ): Promise<DispatchActionResult<ClipArticleResult>> => {
      if (!userId) {
        return {
          ok: false,
          error: 'Sign in with your Studio credentials to save clipped articles.',
        };
      }

      setClipping(true);
      try {
        const supabase = createClient();
        const { data, error } = await supabase.functions.invoke(
          'dispatch-clip',
          {
            body: payload,
          }
        );

        if (error) {
          return {
            ok: false,
            error:
              error.message ||
              'Could not reach the dispatch-clip Supabase Edge Function.',
          };
        }

        if (!data || data.ok === false) {
          return {
            ok: false,
            error: String(
              data?.error || 'Failed to save clipped article to Dispatch.'
            ),
          };
        }

        await loadAll(true);

        return {
          ok: true,
          data: {
            postId: String(data.postId),
            sourceId: String(data.sourceId ?? ''),
            sourceName: String(data.sourceName ?? 'Clipped Article'),
            title: String(data.title ?? payload.title ?? payload.url),
            url: String(data.url ?? payload.url),
            updatedExisting: Boolean(data.updatedExisting),
          },
        };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Failed invoking dispatch-clip Edge Function.',
        };
      } finally {
        setClipping(false);
      }
    },
    [userId, loadAll]
  );

  const [discoveringWildcards, setDiscoveringWildcards] =
    useState<boolean>(false);

  const extractFunctionInvokeError = async (
    error: { message?: string; context?: unknown } | null,
    directResponse: Response | undefined,
    stageLabel: string,
    fallbackMessage: string
  ): Promise<string> => {
    const resp =
      directResponse ??
      (error?.context &&
      typeof error.context === 'object' &&
      'status' in error.context
        ? (error.context as Response)
        : undefined);

    if (resp) {
      const status = typeof resp.status === 'number' ? resp.status : 0;
      try {
        const cloned =
          typeof resp.clone === 'function' ? resp.clone() : resp;
        const text = await cloned.text();
        if (text) {
          try {
            const parsed = JSON.parse(text) as {
              error?: string;
              message?: string;
              msg?: string;
            };
            const detail = parsed.error || parsed.message || parsed.msg;
            if (detail) {
              return `[${stageLabel}] HTTP ${status}: ${detail}`;
            }
          } catch {
            return `[${stageLabel}] HTTP ${status}: ${text.slice(0, 220)}`;
          }
        }
      } catch {
        // Fall through to status / error.message
      }
      if (status) {
        return `[${stageLabel}] HTTP ${status}: ${error?.message || fallbackMessage}`;
      }
    }
    return `[${stageLabel}] ${error?.message || fallbackMessage}`;
  };

  const runSemanticDiscovery = useCallback(async (): Promise<
    DispatchActionResult<SemanticDiscoverySummary>
  > => {
    if (!userId) {
      return {
        ok: false,
        error: 'Sign in with your Studio credentials to run semantic discovery.',
      };
    }

    setDiscoveringWildcards(true);
    try {
      const supabase = createClient();

      // Step 1: Embed up to 8 archive posts across two tiny 4-post micro-batches
      let totalPostsEmbedded = 0;
      for (let pass = 0; pass < 2; pass += 1) {
        const embedRes = await supabase.functions.invoke('dispatch-semantic', {
          body: { mode: 'embed', limit: 4 },
        });

        if (embedRes.error) {
          const detail = await extractFunctionInvokeError(
            embedRes.error,
            embedRes.response,
            'embed',
            'Could not reach dispatch-semantic.'
          );
          return { ok: false, error: detail };
        }

        if (
          embedRes.data &&
          embedRes.data.ok === false &&
          embedRes.data.error
        ) {
          return { ok: false, error: `[embed] ${String(embedRes.data.error)}` };
        }

        const embeddedThisPass = Number(embedRes.data?.postsEmbedded ?? 0);
        totalPostsEmbedded += embeddedThisPass;
        if (embeddedThisPass < 4) break;
      }

      // Step 2: Fetch up to 12 fresh indie directory candidates (zero AI calls)
      const fetchRes = await supabase.functions.invoke('dispatch-semantic', {
        body: { mode: 'fetch_candidates' },
      });

      if (fetchRes.error) {
        const detail = await extractFunctionInvokeError(
          fetchRes.error,
          fetchRes.response,
          'fetch_candidates',
          'Could not fetch indie directory feeds.'
        );
        return { ok: false, error: detail };
      }

      if (fetchRes.data && fetchRes.data.ok === false && fetchRes.data.error) {
        return {
          ok: false,
          error: `[fetch_candidates] ${String(fetchRes.data.error)}`,
        };
      }

      const directoriesScanned = Number(fetchRes.data?.directoriesScanned ?? 0);
      const candidatesList = Array.isArray(fetchRes.data?.candidates)
        ? (fetchRes.data.candidates as Array<Record<string, unknown>>)
        : [];

      // Step 3: Score candidates in tiny 4-item micro-batches (never hits CPU limit)
      let tasteProfileSize = 0;
      let tasteSourceMode = 'starred';
      let totalCandidatesScored = 0;
      let totalWildcardsUpserted = 0;
      let note: string | undefined;

      for (let i = 0; i < candidatesList.length; i += 4) {
        const chunk = candidatesList.slice(i, i + 4);
        const scoreRes = await supabase.functions.invoke('dispatch-semantic', {
          body: { mode: 'score_batch', candidates: chunk },
        });

        if (scoreRes.error) {
          const detail = await extractFunctionInvokeError(
            scoreRes.error,
            scoreRes.response,
            `score_batch_${i / 4 + 1}`,
            'Could not score wildcard batch.'
          );
          return { ok: false, error: detail };
        }

        if (
          scoreRes.data &&
          scoreRes.data.ok === false &&
          scoreRes.data.error
        ) {
          return {
            ok: false,
            error: `[score_batch] ${String(scoreRes.data.error)}`,
          };
        }

        tasteProfileSize = Number(
          scoreRes.data?.tasteProfileSize ?? tasteProfileSize
        );
        tasteSourceMode = String(
          scoreRes.data?.tasteSourceMode ?? tasteSourceMode
        );
        totalCandidatesScored += Number(scoreRes.data?.candidatesScored ?? 0);
        totalWildcardsUpserted += Number(scoreRes.data?.wildcardsUpserted ?? 0);

        if (typeof scoreRes.data?.note === 'string') {
          note = scoreRes.data.note;
          break;
        }
      }

      await loadAll(true);

      return {
        ok: true,
        data: {
          postsEmbedded: totalPostsEmbedded,
          tasteProfileSize,
          tasteSourceMode,
          directoriesScanned,
          candidatesScored: totalCandidatesScored,
          wildcardsUpserted: totalWildcardsUpserted,
          note,
        },
      };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Failed invoking dispatch-semantic Edge Function.',
      };
    } finally {
      setDiscoveringWildcards(false);
    }
  }, [userId, loadAll]);

  const promoteWildcard = useCallback(
    async (
      wildcard: DispatchWildcardItem,
      manualFeedUrl?: string
    ): Promise<
      DispatchActionResult<{ source: DispatchSource }> & {
        needsManualFeed?: boolean;
      }
    > => {
      const siteUrl = wildcard.siteUrl || `https://${wildcard.domain}/`;
      let feedUrl: string | null = manualFeedUrl?.trim()
        ? normalizeHttpUrl(manualFeedUrl)
        : null;
      let siteTitle: string | null = null;

      if (manualFeedUrl?.trim() && !feedUrl) {
        return {
          ok: false,
          error: 'Please enter a valid http(s) RSS/Atom feed URL.',
          needsManualFeed: true,
        };
      }

      if (!feedUrl) {
        const discovered = await discoverFeedInBrowser(siteUrl);
        feedUrl = discovered.feedUrl;
        siteTitle = discovered.siteTitle;
      }

      if (!feedUrl) {
        return {
          ok: false,
          error: `Could not auto-detect an RSS/Atom feed on ${wildcard.domain}. Paste the direct feed URL below to complete promotion.`,
          needsManualFeed: true,
        };
      }

      const name = siteTitle || wildcard.domain;

      try {
        const supabase = createClient();
        const { data: insertedSource, error: insertError } = await supabase
          .from('dispatch_sources')
          .insert({
            name,
            site_url: siteUrl,
            feed_url: feedUrl,
            alert_mode: 'daily_digest',
            source_type: inferSourceType(siteUrl, feedUrl),
            is_active: true,
          })
          .select('*')
          .single();

        if (insertError) {
          if (insertError.code === '23505') {
            return {
              ok: false,
              error: `${name} is already in your VIP Sources.`,
            };
          }
          return { ok: false, error: insertError.message };
        }

        await Promise.all([
          supabase
            .from('dispatch_wildcards')
            .update({ status: 'saved' })
            .eq('domain', wildcard.domain),
          supabase
            .from('dispatch_candidates')
            .update({ status: 'subscribed' })
            .eq('domain', wildcard.domain),
        ]);

        const source = insertedSource as DispatchSource;
        setSources((prev) => [...prev, source]);
        setWildcards((prev) => prev.filter((w) => w.domain !== wildcard.domain));
        setCandidates((prev) => prev.filter((c) => c.domain !== wildcard.domain));

        return { ok: true, data: { source } };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Failed to promote wildcard source.',
        };
      }
    },
    []
  );

  const dismissWildcard = useCallback(
    async (
      wildcardId: string
    ): Promise<DispatchActionResult<{ id: string }>> => {
      try {
        const supabase = createClient();
        const { error } = await supabase
          .from('dispatch_wildcards')
          .update({ status: 'dismissed' })
          .eq('id', wildcardId);

        if (error) {
          return { ok: false, error: error.message };
        }

        setWildcards((prev) => prev.filter((w) => w.id !== wildcardId));
        return { ok: true, data: { id: wildcardId } };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Failed to dismiss wildcard.',
        };
      }
    },
    []
  );

  const findSimilarPosts = useCallback(
    async (postId: string): Promise<DispatchSimilarPostItem[]> => {
      try {
        const supabase = createClient();
        const { data, error } = await supabase.rpc(
          'match_similar_dispatch_posts',
          {
            target_post_id: postId,
            match_count: 4,
          }
        );

        if (error || !Array.isArray(data)) {
          return [];
        }

        return data
          .map((row: Record<string, unknown>) => ({
            id: String(row.id ?? ''),
            sourceId: String(row.source_id ?? ''),
            sourceName: String(row.source_name ?? 'VIP Source'),
            title: String(row.title ?? 'Untitled Dispatch'),
            url: String(row.url ?? ''),
            author: typeof row.author === 'string' ? row.author : null,
            publishedAt: String(row.published_at ?? ''),
            summary: typeof row.summary === 'string' ? row.summary : null,
            similarity: Number(row.similarity ?? 0),
          }))
          .filter((item) => item.id && item.similarity >= 0.45);
      } catch {
        return [];
      }
    },
    []
  );

  return {
    sources,
    posts,
    candidates,
    wildcards,
    loading,
    refreshing,
    syncing,
    clipping,
    discoveringWildcards,
    loadError,
    refresh: () => loadAll(true),
    syncFeedsNow,
    clipArticle,
    runSemanticDiscovery,
    toggleStar,
    toggleRead,
    markManyRead,
    addSource,
    updateSourceAlertMode,
    updateSourceType,
    toggleSourceActive,
    removeSource,
    promoteCandidate,
    dismissCandidate,
    promoteWildcard,
    dismissWildcard,
    findSimilarPosts,
    sendToStudioDraft,
  };
}
