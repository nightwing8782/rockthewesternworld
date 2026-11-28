# Personal Dispatch & Discovery Reader Roadmap (V1.1 – V2.0)

**Platform:** Rock The Western World  
**Document:** `DISPATCH_ROADMAP.md`  
**Status:** Active Feature Roadmap  
**Governing Architecture:** ADR-002 (Domain Separation) · ADR-004 (SiteGround Static Export Constraints)  
**Core Flywheel:** **Read (`/dispatch` & `/trophy-room`) → Reflect (`/journal` Ledger) → Write (`/journal` Studio) → Publish (`/`)**

---

## 1. V1.0 Baseline (Shipped — November 2026)

Personal Dispatch is live at `/dispatch/` as a private, distraction-free reading room integrated directly into Rock The Western World's Supabase backend and Art Deco editorial system:

* **Static-Export Native UI (ADR-004 Compliant):** Exported to `out/dispatch/index.html`, gated by Supabase Auth (`StudioAuthGate`) and Row Level Security across `dispatch_sources`, `dispatch_posts`, and `dispatch_candidates` (default-deny for `anon`).
* **Direct Studio Navigation:** Accessible via the **Dispatch** tab in `WorkspaceHeader` alongside **Passion Ledger** and **Editorial CMS** (disallowed in `robots.txt` and omitted from public navigation).
* **Automated Ingestion & Email Delivery:** Deno Edge Functions (`dispatch-ingest` and `dispatch-digest`) scheduled via Supabase `pg_cron` + `pg_net` with Vault-managed secrets (`15 * * * *` hourly ingest & instant VIP alerts; `0 12 * * *` daily digest via Resend).
* **Editorial Reading & Studio Bridge:** Four distraction-free views (**Dispatch Feed**, **Starred**, **VIP Sources**, **Discovery Radar**), sanitized full-article reader modal, on-demand **Sync Feeds Now** trigger, and one-click **Send to Studio Draft** seeding directly into `public.entries` (`/journal/?draft=<id>`).

### Observed V1.0 Gaps
1. **Excerpt-Only Feeds Starve Discovery Radar:** Feeds that publish short teasers in RSS XML (such as summary-only WordPress feeds) often omit body links, limiting both in-app reading depth and `dispatch_candidates` discovery counts.
2. **Flat Source Organization:** All VIP writers appear in a single list without mapping to Rock The Western World's three Editorial Desks (`The Commonwealth`, `The Gallery`, `The Logbook`).
3. **One-Post-at-a-Time Drafting:** There is no lightweight place to capture margin reactions while reading or to compile multiple starred dispatches into a single link-roundup essay.

---

## 2. Release Roadmap (V1.1 – V2.0)

### V1.1 — Full-Article Extraction & Discovery Radar Enrichment *(Quick Win)*
**Goal:** Make excerpt-only RSS feeds first-class citizens for both calm in-app reading and outbound blog discovery.

* **On-Demand Full-Text Edge Function (`dispatch-extract`):**
  * Add a **"Load Full Article"** button inside `ArticleReaderModal` that invokes a dedicated Supabase Edge Function (`@mozilla/readability` + `cheerio`) to fetch, clean, and cache the full article body into `dispatch_posts.content_html`.
  * Persist a `full_text_fetched_at` timestamp on `dispatch_posts` so each article is fetched at most once.
* **Automatic Teaser Fallback During Ingestion:**
  * In `dispatch-ingest`, when an RSS item's body is shorter than a configurable threshold (e.g., `< 400` characters) or contains zero outbound links, optionally fetch the canonical article URL once during ingestion to extract outbound links for `dispatch_candidates`.
* **Digest Control & Preview:**
  * Add a quiet **"Preview Next Digest"** / **"Mark Backfill Emailed"** utility action inside **VIP Sources** so newly added high-volume feeds do not flood the next morning's daily digest email.

---

### V1.2 — RTWW Editorial Desk Alignment & Reading Ergonomics
**Goal:** Align Personal Dispatch directly with Rock The Western World's editorial taxonomy and speed up daily reading without adding visual clutter.

* **Desk-Aware VIP Sources:**
  * Schema migration: add optional `desk` (`'commonwealth' | 'gallery' | 'logbook'`) and `default_category` columns to `dispatch_sources`.
  * Add quiet Desk filter tabs on **Dispatch Feed** and **Starred**.
  * Upgrade **Send to Studio Draft** so it automatically pre-fills the source's configured `desk` and `category` (for example, *GraphiContent* → `The Gallery / Off the Comic Rack`).
* **Quiet Archive Search:**
  * Client-side instant search (`/` shortcut) filtering **Dispatch Feed** and **Starred** by title, author, source, or excerpt.
* **Keyboard-First Reading Navigation:**
  * Unobtrusive keyboard controls on `/dispatch/`: `j` / `k` to step through dispatches, `Enter` to open the reader modal, `s` to toggle Star, `d` to Send to Studio Draft, and `Esc` to close.

---

### V1.3 — Margin Notes, Highlights & Passion Ledger Bridge
**Goal:** Turn the **Starred** tab from a static bookmark list into a working editorial commonplace book.

* **Editor's Margin Notes & Pull-Quote Clipping:**
  * Schema migration: add `editor_note text` and `highlights jsonb not null default '[]'::jsonb` to `dispatch_posts`.
  * Inside `ArticleReaderModal`, add a collapsible **Margin Note** scratchpad and a one-click **"Clip Selection"** button when highlighting text in the article body.
* **Rich Studio Draft Seeding:**
  * When clicking **Send to Studio Draft**, carry over all clipped highlights as formatted TipTap blockquotes plus your `editor_note` as a starting commentary block.
* **Bridge to Passion Ledger (`/journal` Ledger Mode):**
  * Add a secondary **"Log to Today's Ledger"** button alongside **Send to Studio Draft** to append a concise citation and reflection straight into today's `working_thought` or `bright_spot` in the Daily Ledger.

---

### V1.4 — "Compile Link Roundup" Broadsheet Composer
**Goal:** Make multi-source curation (*"Dan Reads the News"*, *"Weekend Dispatches"*) effortless from end to end.

* **Multi-Select Roundup Mode (Starred Tab):**
  * Toggle selection checkboxes on **Starred** posts (with optional drag/button ordering) and click **"Compile Roundup Draft"**.
  * Generates a single TipTap-ready Studio draft in `public.entries` containing a clean Art Deco intro placeholder, each selected post's headline, author/source attribution link, clipped quote/summary, and your margin note, separated by ornamental `<hr />` dividers.
* **Clipping Lineage Tracking:**
  * Schema migration: add `used_in_entry_id uuid references public.entries(id) on delete set null` on `dispatch_posts` (mirroring RTWW's `used_in_essay_id` metadata) so you can see at a glance which starred clippings have already been cited in a draft or published broadsheet piece.

---

### V1.5 — Feed Portability, Conditional Sync & Health Telemetry
**Goal:** Keep the RSS pipeline fast, resilient, and completely portable as your VIP source list grows.

* **OPML Import & Export:**
  * Export your `dispatch_sources` list (including Desk groupings) to standard `.opml` XML anytime from **VIP Sources**.
  * Import `.opml` files with duplicate detection and batch insertion into `dispatch_sources`.
* **Conditional HTTP & Feed Health:**
  * Schema migration: add `etag`, `last_modified`, `last_error`, and `consecutive_failures` columns to `dispatch_sources`.
  * Send `If-None-Match` and `If-Modified-Since` headers in `dispatch-ingest` so unchanged feeds return `304 Not Modified`, dramatically reducing Edge Function execution time.
  * Surface a subtle amber warning indicator in **VIP Sources** if a feed fails 3+ consecutive times (e.g., broken URL or moved RSS path), plus a **Remove Source** action with confirmation.

---

### V2.0 — Unified Commonplace Engine & Curated Public Blogroll
**Goal:** Close the loop across all four Rock The Western World domains while maintaining strict domain separation and static-export performance.

* **Unified Commonplace Index:**
  * Surface highlights and margin notes from **Personal Dispatch** (`/dispatch/`), **The Trophy Room** (`/trophy-room/`), and **The Ledger** (`/journal/`) in one searchable private commonplace drawer inside the Editorial Studio sidebar while drafting essays.
* **Opt-In Public Blogroll (Static Build Hook):**
  * Add a `show_on_blogroll boolean not null default false` and `blogroll_blurb text` column to `dispatch_sources` (with a dedicated public read-only view exposing *only* `name`, `site_url`, `desk`, and `blogroll_blurb` where `show_on_blogroll = true`).
  * Render a clean Art Deco **"Recommended Reading / Blogroll"** section on the public broadsheet during `npm run build` — zero runtime server dependency, 100% ADR-004 static export compatible.
* **Desk-Grouped Discovery Radar:**
  * Group Discovery Radar candidates by the Editorial Desk of the VIP writers who cited them, and track cross-writer consensus (`unique_source_count` in addition to total `mention_count`) so blogs recommended by multiple independent VIP writers rise naturally to the top.

---

## 3. Architectural Guardrails & Non-Goals

Every milestone from V1.1 through V2.0 must uphold these non-negotiable constraints:

1. **Static Export First (ADR-004):** No Next.js `middleware.ts`, Server Actions, or runtime `/api/*` routes required on SiteGround. All privileged server work belongs in Supabase Edge Functions (`pg_cron` or authenticated JWT invocation) and Supabase RLS.
2. **Single-User Editorial Calm:** Never add unread-count badges, "mark all as read" guilt mechanics, algorithmic relevance scoring, or multi-tenant SaaS bloat.
3. **Zero Secret Exposure:** Keep all service-role keys, `CRON_SECRET`, and `RESEND_API_KEY` strictly inside Supabase Vault / Edge Function Secrets (never `NEXT_PUBLIC_*` or committed `.env` files).
4. **Sanitized Reading Surface:** All fetched RSS and extracted article HTML must pass through strict sanitization (`sanitizeHtml`) before rendering in the browser.
