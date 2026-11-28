# Personal Dispatch — Post-Launch Roadmap

**Live route:** `https://rockthewesternworld.com/dispatch/`  
**Architecture:** Static Next.js export (ADR-004) + Supabase Auth/RLS + Supabase Edge Functions (`pg_cron` + Resend)  
**Database Namespace:** `dispatch_sources`, `dispatch_posts`, `dispatch_candidates` (with Studio Draft bridge to `public.entries`)

---

## V1.0 Baseline (Shipped — November 2026)

* Password/Studio-Auth protected `/dispatch/` static export with Art Deco four-tab reader UI (**Dispatch Feed**, **Starred**, **VIP Sources**, **Discovery Radar**) and direct **Dispatch** tab in `WorkspaceHeader`.
* Supabase Edge Functions (`supabase/functions/dispatch-ingest` and `supabase/functions/dispatch-digest`) scheduled via `pg_cron` + `pg_net` + Supabase Vault (`15 * * * *` hourly ingest & instant VIP alerts; `0 12 * * *` daily Resend digest).
* Initial **Send to Studio Draft** action on post cards and inside `ArticleReaderModal` (pre-populates a `draft` in `public.entries` with post summary and attribution and links into `/journal/?draft=<id>`).

---

## Planned Enhancements (V1.1 – V2.0)

### V1.1 — Homepage Blogroll Crawler *(Shipped)*
* Extend `supabase/functions/_shared/feed-parser.ts` (invoked by `supabase/functions/dispatch-ingest/index.ts`) to scan VIP writers' homepage sidebars, links pages, and blogrolls on initial add or periodic sync.
* Populate `dispatch_candidates` (Discovery Radar) immediately even when individual essays do not link out.

### V1.2 — "Send to Studio Draft" Commentary Bridge *(Shipped)*
* *(Base button + `public.entries` draft creation + `/journal/?draft=<id>` deep link shipped in V1.0.)*
* Upgrade **Send to Studio Draft** on every post card and inside `ArticleReaderModal` to:
  * Capture highlighted passages (`window.getSelection()`) as a formatted blockquote (falling back to the post summary when no text is selected).
  * Pre-populate a link-blogging draft in the Studio Portal with clean attribution back to the original post and author (with true dofollow editorial backlinks).
  * Automatically star the post (`is_starred = true`) in `dispatch_posts` and redirect immediately into `/journal/?draft=<id>`.

### V1.3 — iPad Safari Quick-Add Shortcut / Bookmarklet *(Shipped)*
* Support a `?addUrl=` query parameter on `/dispatch/` paired with a lightweight Safari bookmarklet / iOS Shortcut and server-side `{ discoverUrl }` RSS auto-discovery in `dispatch-ingest`.
* Allow one-tap subscribing to indie blogs or Substacks while browsing on iPad or desktop (auto-opening the **VIP Sources** tab and pre-filling/discovering the feed URL).

### V1.4 — Paid Subscription Capture Pipelines *(Shipped)*
* **Inbound Email Webhook (`supabase/functions/dispatch-email-ingest`):** Route forwarded full-text issues from allowlisted paid newsletters (*Puck*, *Platformer*, *Off Message*, *Law Dork*, *Lenny's Newsletter*, *Foreign Policy Briefs*, Patreon creators) via Resend Inbound (`email.received` + Svix signature verification) straight into `dispatch_posts`.
* **Authenticated Browser Clipper (`supabase/functions/dispatch-clip`):** Use a CSP-proof inline bookmarklet + `/dispatch/?clip=1` `postMessage` receiver to capture unlocked full-text articles from logged-in magazine and newspaper sessions (*The New York Times*, *The Atlantic*, *Vanity Fair*, *The New Yorker*, *WIRED*, *Harper's*, *The Paris Review*, *NYRB*, *National Geographic*, *Foreign Policy*, *Medium*, etc.).

### V1.5 — Social VIP Aggregator (Bluesky, Threads & X) *(Shipped)*
* Add a `source_type` field (`'blog' | 'newsletter' | 'social'`) to `dispatch_sources` so short-form updates can be filtered separately from long-form essays (`All Types | Essays | Social`).
* Native Bluesky `/rss` auto-discovery, `@`-reply filtering on Bluesky and Threads/X RSS bridges, clean short editorial title generation, and a dedicated **"Social Dispatches"** section at the bottom of the morning digest.

### V2.0 — Semantic "More Like This" Discovery *(Shipped)*
* Store 384-dimensional `pgvector` embeddings (`Supabase.ai.Session('gte-small')`, zero external API keys) on `dispatch_posts` with an HNSW cosine index and `match_similar_dispatch_posts` RPC for in-archive **"More Like This"** recommendations inside `ArticleReaderModal`.
* Weekly Sunday `pg_cron` sweep + on-demand **"Find Wildcard Reads"** (`supabase/functions/dispatch-semantic`) scoring candidate essays from curated indie RSS directories (*Bear Blog Discover*, *ooh.directory*, *Aeon*, *Longreads*, *The Marginalian*, *The Comics Journal*, *The Public Domain Review*) into `dispatch_wildcards` on Discovery Radar.

---

## Optional Future Backlog (Secondary Ideas)
* **Editorial Desk Tagging & Filtering:** Map `dispatch_sources` to RTWW's three Editorial Desks (`commonwealth`, `gallery`, `logbook`) for wire filtering and auto-categorized Studio drafts.
* **Compile Link Roundup Draft:** Multi-select **Starred** posts to generate a single *"Dan Reads the News"* roundup draft in `/journal/`.
* **OPML Import / Export & Conditional HTTP Sync:** Bulk `.opml` import/export and `ETag` / `Last-Modified` conditional GET headers in `dispatch-ingest`.
* **Passion Ledger Bridge:** Secondary **"Log to Today's Ledger"** action alongside **Send to Studio Draft**.

---

## Architectural Guardrails
1. **Static Export First (ADR-004):** No Next.js `middleware.ts`, Server Actions, or runtime `/api/*` routes on SiteGround; all server ingestion, webhooks, and email pipelines run in Supabase Edge Functions.
2. **Single-User Editorial Calm:** Zero unread-count badges, zero algorithmic feed ranking, and strict high-contrast Art Deco typography.
3. **Security & Privacy:** Keep all secrets in Supabase Vault / Edge Function Secrets, enforce Supabase RLS on all `dispatch_*` tables, and sanitize all ingested HTML before rendering.
