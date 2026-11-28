/**
 * Database schema & domain types for the namespaced Personal Dispatch &
 * Discovery Reader tables inside Rock The Western World's Supabase instance.
 * Mirrors `supabase/migrations/20261126_dispatch_reader.sql`.
 */

export type DispatchAlertMode = 'instant' | 'daily_digest';

export type DispatchCaptureMethod = 'rss' | 'email' | 'clip';

export type DispatchSourceType = 'blog' | 'newsletter' | 'social';

export type DispatchDiscoveryStatus = 'pending' | 'subscribed' | 'dismissed';

export type DispatchWildcardStatus = 'pending' | 'saved' | 'dismissed';

export type DispatchJson =
  | string
  | number
  | boolean
  | null
  | { [key: string]: DispatchJson | undefined }
  | DispatchJson[];

export interface DispatchOutboundLink {
  url: string;
  domain: string;
  anchor_text?: string | null;
  context?: string | null;
  slug_title?: string | null;
}

/**
 * Row model for `public.dispatch_sources` (VIP writers & RSS/Email/Clipped/Social sources).
 */
export interface DispatchSource {
  id: string;
  name: string;
  site_url: string;
  feed_url: string;
  alert_mode: DispatchAlertMode;
  capture_method?: DispatchCaptureMethod;
  source_type?: DispatchSourceType;
  inbound_sender_pattern?: string | null;
  is_active: boolean;
  last_fetched_at: string | null;
  blogroll_scanned_at: string | null;
  created_at: string;
}

export interface DispatchSourceInsert {
  id?: string;
  name: string;
  site_url: string;
  feed_url: string;
  alert_mode?: DispatchAlertMode;
  capture_method?: DispatchCaptureMethod;
  source_type?: DispatchSourceType;
  inbound_sender_pattern?: string | null;
  is_active?: boolean;
  last_fetched_at?: string | null;
  blogroll_scanned_at?: string | null;
  created_at?: string;
}

export interface DispatchSourceUpdate {
  id?: string;
  name?: string;
  site_url?: string;
  feed_url?: string;
  alert_mode?: DispatchAlertMode;
  capture_method?: DispatchCaptureMethod;
  source_type?: DispatchSourceType;
  inbound_sender_pattern?: string | null;
  is_active?: boolean;
  last_fetched_at?: string | null;
  blogroll_scanned_at?: string | null;
  created_at?: string;
}

/**
 * Row model for `public.dispatch_posts` (ingested articles).
 */
export interface DispatchPost {
  id: string;
  source_id: string;
  guid: string;
  title: string;
  url: string;
  author: string | null;
  published_at: string;
  summary: string | null;
  content_html: string | null;
  outbound_links: DispatchOutboundLink[];
  is_emailed: boolean;
  is_starred: boolean;
  is_read?: boolean;
  created_at: string;
}

export interface DispatchPostInsert {
  id?: string;
  source_id: string;
  guid: string;
  title: string;
  url: string;
  author?: string | null;
  published_at?: string;
  summary?: string | null;
  content_html?: string | null;
  outbound_links?: DispatchOutboundLink[];
  is_emailed?: boolean;
  is_starred?: boolean;
  is_read?: boolean;
  created_at?: string;
}

export interface DispatchPostUpdate {
  id?: string;
  source_id?: string;
  guid?: string;
  title?: string;
  url?: string;
  author?: string | null;
  published_at?: string;
  summary?: string | null;
  content_html?: string | null;
  outbound_links?: DispatchOutboundLink[];
  is_emailed?: boolean;
  is_starred?: boolean;
  is_read?: boolean;
  created_at?: string;
}

/**
 * Row model for `public.dispatch_candidates` (Discovery Radar domains).
 */
export interface DispatchCandidate {
  id: string;
  domain: string;
  sample_post_url: string;
  sample_title: string | null;
  found_via_source_id: string | null;
  mention_count: number;
  status: DispatchDiscoveryStatus;
  last_seen_at: string;
  created_at: string;
}

export interface DispatchCandidateInsert {
  id?: string;
  domain: string;
  sample_post_url: string;
  sample_title?: string | null;
  found_via_source_id?: string | null;
  mention_count?: number;
  status?: DispatchDiscoveryStatus;
  last_seen_at?: string;
  created_at?: string;
}

export interface DispatchCandidateUpdate {
  id?: string;
  domain?: string;
  sample_post_url?: string;
  sample_title?: string | null;
  found_via_source_id?: string | null;
  mention_count?: number;
  status?: DispatchDiscoveryStatus;
  last_seen_at?: string;
  created_at?: string;
}

/**
 * Row model for `public.dispatch_wildcards` (V2.0 Semantic Wildcard Reads).
 */
export interface DispatchWildcard {
  id: string;
  url: string;
  domain: string;
  site_url: string;
  title: string;
  author: string | null;
  summary: string | null;
  published_at: string;
  directory_name: string;
  similarity_score: number;
  matched_post_id: string | null;
  matched_post_title: string | null;
  matched_source_name: string | null;
  status: DispatchWildcardStatus;
  discovered_at: string;
  created_at: string;
}

export interface DispatchWildcardInsert {
  id?: string;
  url: string;
  domain: string;
  site_url: string;
  title: string;
  author?: string | null;
  summary?: string | null;
  published_at?: string;
  directory_name: string;
  similarity_score?: number;
  matched_post_id?: string | null;
  matched_post_title?: string | null;
  matched_source_name?: string | null;
  status?: DispatchWildcardStatus;
  discovered_at?: string;
  created_at?: string;
}

export interface DispatchWildcardUpdate {
  id?: string;
  url?: string;
  domain?: string;
  site_url?: string;
  title?: string;
  author?: string | null;
  summary?: string | null;
  published_at?: string;
  directory_name?: string;
  similarity_score?: number;
  matched_post_id?: string | null;
  matched_post_title?: string | null;
  matched_source_name?: string | null;
  status?: DispatchWildcardStatus;
  discovered_at?: string;
  created_at?: string;
}

/**
 * UI view models for the Art Deco Dispatch Reader components.
 */
export interface DispatchReaderPost {
  id: string;
  sourceId: string;
  sourceName: string;
  sourceSiteUrl: string;
  sourceType: DispatchSourceType;
  title: string;
  url: string;
  author: string | null;
  publishedAt: string;
  summary: string | null;
  sanitizedHtml: string | null;
  outboundLinks: DispatchOutboundLink[];
  isStarred: boolean;
  isRead: boolean;
}

export interface DispatchRadarCandidateItem {
  id: string;
  domain: string;
  samplePostUrl: string;
  sampleTitle: string | null;
  mentionCount: number;
  lastSeenAt: string;
  foundViaSourceName: string | null;
  foundViaSourceUrl: string | null;
}

export interface DispatchWildcardItem {
  id: string;
  url: string;
  domain: string;
  siteUrl: string;
  title: string;
  author: string | null;
  summary: string | null;
  publishedAt: string;
  directoryName: string;
  similarityScore: number;
  matchedPostId: string | null;
  matchedPostTitle: string | null;
  matchedSourceName: string | null;
  discoveredAt: string;
}

export interface DispatchSimilarPostItem {
  id: string;
  sourceId: string;
  sourceName: string;
  title: string;
  url: string;
  author: string | null;
  publishedAt: string;
  summary: string | null;
  similarity: number;
}

export interface SemanticDiscoverySummary {
  postsEmbedded: number;
  tasteProfileSize: number;
  tasteSourceMode: string;
  directoriesScanned: number;
  candidatesScored: number;
  wildcardsUpserted: number;
  note?: string;
}

type TableRecord<T> = { [K in keyof T]: T[K] };

/**
 * Typed Supabase schema for service-role CLI/cron clients targeting the
 * namespaced `dispatch_*` tables.
 */
export interface DispatchDatabase {
  public: {
    Tables: {
      dispatch_sources: {
        Row: TableRecord<DispatchSource>;
        Insert: TableRecord<DispatchSourceInsert>;
        Update: TableRecord<DispatchSourceUpdate>;
        Relationships: [];
      };
      dispatch_posts: {
        Row: TableRecord<DispatchPost>;
        Insert: TableRecord<DispatchPostInsert>;
        Update: TableRecord<DispatchPostUpdate>;
        Relationships: [
          {
            foreignKeyName: 'dispatch_posts_source_id_fkey';
            columns: ['source_id'];
            isOneToOne: false;
            referencedRelation: 'dispatch_sources';
            referencedColumns: ['id'];
          },
        ];
      };
      dispatch_candidates: {
        Row: TableRecord<DispatchCandidate>;
        Insert: TableRecord<DispatchCandidateInsert>;
        Update: TableRecord<DispatchCandidateUpdate>;
        Relationships: [
          {
            foreignKeyName: 'dispatch_candidates_found_via_source_id_fkey';
            columns: ['found_via_source_id'];
            isOneToOne: false;
            referencedRelation: 'dispatch_sources';
            referencedColumns: ['id'];
          },
        ];
      };
      dispatch_wildcards: {
        Row: TableRecord<DispatchWildcard>;
        Insert: TableRecord<DispatchWildcardInsert>;
        Update: TableRecord<DispatchWildcardUpdate>;
        Relationships: [
          {
            foreignKeyName: 'dispatch_wildcards_matched_post_id_fkey';
            columns: ['matched_post_id'];
            isOneToOne: false;
            referencedRelation: 'dispatch_posts';
            referencedColumns: ['id'];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      match_similar_dispatch_posts: {
        Args: {
          target_post_id: string;
          match_count?: number;
        };
        Returns: Array<{
          id: string;
          source_id: string;
          source_name: string;
          title: string;
          url: string;
          author: string | null;
          published_at: string;
          summary: string | null;
          similarity: number;
        }>;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
}
