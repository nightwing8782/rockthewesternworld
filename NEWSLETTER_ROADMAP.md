# The Dispatch Newsletter — Architecture & V2.0 Roadmap

**Publication:** Rock The Western World (`https://rockthewesternworld.com`)  
**Flagship Column:** *The Room Where It Happens* (The Logbook)  
**Architecture:** Static Next.js export (ADR-004 on SiteGround) + Supabase Auth/RLS + Supabase Edge Functions + Resend  
**Last Updated:** December 2026

---

## 1. Shipped Baseline (V1.0 & V1.1 — December 2026)

* **Production Email Engine (Supabase Edge Functions + Resend):**
  * `supabase/functions/newsletter-subscribe` — Public signup with honeypot + timing anti-spam, idempotent upsert/reactivation, per-reader `unsubscribe_token`, and automated Welcome Letter (*"Start Here · Issue #1: Never Good Enough"*).
  * `supabase/functions/newsletter-unsubscribe` — One-click unsubscribe supporting both browser links (`/unsubscribe/?token=...`) and RFC 8058 `List-Unsubscribe-Post: List-Unsubscribe=One-Click` headers, plus one-click resubscribe undo.
  * `supabase/functions/newsletter-broadcast` — Authenticated Studio-only endpoint for live sender health checks, `[TEST]` sends, Resend Batch API full-text broadcasts, subscriber management, and CSV export.
  * Verified custom sending domain (`rockthewesternworld.com` via DKIM + SPF CNAMEs) with `NEWSLETTER_FROM_EMAIL` and `Reply-To` configured in Supabase Edge Function Secrets.
* **Database Tables (`supabase/migrations/20261226_newsletter_engine.sql`):**
  * `public.subscribers` (`id`, `email`, `status`, `unsubscribe_token`, `source`, `subscribed_at`, `unsubscribed_at`, `welcome_sent_at`)
  * `public.newsletter_broadcasts` (broadcast audit ledger + double-send guardrail)
  * `public.newsletter_broadcast_deliveries` (per-recipient Resend delivery log)
* **Editorial Studio (`/journal`):**
  * Issue numbering (`ISSUE NO. #`), **The Room Where It Happens** beat under **The Logbook**, full-text vs. excerpt delivery toggle, optional *"A Note from the Desk"* email-only preamble, desktop/mobile live preview, subscriber directory, broadcast history, and Resend domain health tab.
* **Public Newsletter Experience:**
  * Newsletter-first Broadsheet homepage with hero signup banner, **The Room Where It Happens** spotlight, `ISSUE NO.` badges, and portrait artwork gallery framing.
  * Dedicated pages: `/subscribe/` (bio/LinkedIn landing page), `/about/`, `/archive/` (searchable chronological index), `/unsubscribe/`, and end-of-article subscribe CTAs.

---

## 2. V2.0 — Paid Subscriptions & Reader Membership

**Recommended launch timing:** After **6–10 published issues** and **~250–500 engaged free subscribers**, once publishing cadence and reader demand are established.

### 2.1 Recommended Business & Access Model
* **Hybrid Free Flagship + Paid Membership (\$5–\$8/month or \$50–\$70/year):**
  * Keep flagship essays (*The Room Where It Happens*, major reflections on work, AI, and education) **free** so they spread organically via LinkedIn, forwards, and search to grow the top of funnel.
  * Reserve **Paid Membership** for depth, patronage, and archival value:
    1. **Member-Only Monthly Dispatches:** Candid behind-the-scenes notes, deeper *"What I'm Reading & Learning"* roundups (pulled from `/dispatch` starred reads and Trophy Room logs), or open Q&A threads.
    2. **Rolling Archive Paywall (Optional):** Issues older than 60 days become member-only on the web.
    3. **Direct Patron Support:** Keeping Rock The Western World independent and ad-free.
* **Unit Economics Advantage:** Using Stripe directly on your own stack keeps **~97%** of subscription revenue (~2.9% + \$0.30 Stripe fee) with **zero 10% Substack platform tax** and 100% ownership of your subscriber list.

### 2.2 Database Evolution (Non-Breaking Migration)
Extend `public.subscribers` with billing & membership state:

```sql
alter table public.subscribers
  add column if not exists tier text not null default 'free'
    check (tier in ('free', 'paid', 'founding')),
  add column if not exists stripe_customer_id text unique,
  add column if not exists stripe_subscription_id text unique,
  add column if not exists subscription_status text
    check (subscription_status in ('active', 'trialing', 'past_due', 'canceled', 'incomplete')),
  add column if not exists current_period_end timestamptz;
```

Add `access_level` metadata on `public.entries` (`'public' | 'members_only' | 'preview_paywall'`).

### 2.3 Backend Edge Functions (ADR-004 Static-Export Compatible)
1. **`supabase/functions/stripe-checkout`**
   * Accepts `{ email, plan: 'monthly' | 'annual' | 'founding' }` and creates a hosted **Stripe Checkout Session** (cards, Apple Pay, Link, tax/receipts handled by Stripe — zero PCI scope).
   * Also supports an authenticated `{ action: 'portal' }` mode that redirects existing paid members to the **Stripe Customer Portal** for self-serve card updates, receipts, and cancellations.
2. **`supabase/functions/stripe-webhook`**
   * Verifies `Stripe-Signature` using `STRIPE_WEBHOOK_SECRET`.
   * Listens for:
     * `checkout.session.completed` → upserts subscriber as `status = 'active'`, `tier = 'paid'` (or `'founding'`), stores `stripe_customer_id` & `stripe_subscription_id`, and triggers a Paid Member Welcome email.
     * `customer.subscription.updated` → syncs `subscription_status`, `tier`, and `current_period_end`.
     * `customer.subscription.deleted` → downgrades `tier` back to `'free'` (keeping them on the free list unless they also unsubscribed).

### 2.4 Studio & Email Broadcast Upgrades (`newsletter-broadcast`)
* **Audience Selector in `DispatchModal.tsx`:**
  * `All Active Subscribers`
  * `Paid Members Only` (`tier in ('paid', 'founding')`)
  * `Free Subscribers Only` (`tier = 'free'`) — useful for occasional upgrade invitations.
* **Paywall Cutoff Marker in TipTap:**
  * Insert a `<!-- paywall -->` divider block inside an essay.
  * When broadcasting a `preview_paywall` issue, `newsletter-broadcast` automatically sends the **full essay** to `paid`/`founding` subscribers and the **pre-cutoff excerpt + "Become a Paid Member to keep reading →"** CTA to `free` subscribers.

### 2.5 Web Paywall Unlock (Static Export Friendly)
* For `members_only` or `preview_paywall` articles:
  * Static HTML renders the public headline, deck, hero artwork, and pre-paywall opening paragraphs (preserving SEO & social cards).
  * Below the cutoff, a clean Art Deco **Member Gate** prompts readers to either **Upgrade via Stripe Checkout** or **Sign in with a 1-click Magic Link** (Supabase Auth OTP).
  * Once authenticated, a client query (or `newsletter-member-content` Edge Function checking `subscribers.tier = 'paid'`) fetches and renders the full `body_html` cleanly without needing a Node server on SiteGround.

---

## 3. Optional V1.5 / V2.1 Enhancements (Backlog)
* **Flywheel Bridge — "What I'm Reading" Roundup Builder:** Multi-select starred posts from `/dispatch` and recent Trophy Room books to insert a formatted *"Notes & Links"* section directly into an issue draft.
* **Topic / Column Preferences:** Let subscribers choose *All Dispatches* vs. *The Room Where It Happens Only* on a `/preferences/?token=...` page.
* **Scheduled Sends + Auto-Rebuild:** Schedule a future `send_at` timestamp via `pg_cron` and trigger GitHub Actions `repository_dispatch: [publish-dispatch]` right before delivery so the static web edition is always freshly baked when emails land.
* **Double Opt-In Toggle:** Optional email confirmation step if automated signup spam ever increases.
* **Unified Analytics & SEO Hub (`AnalyticsModal.tsx`):** Keep Umami embedded in the Studio's Readership & Analytics modal and add quick-launch links in the header to Google Search Console, GA4, and Bing Webmaster Tools—plus an optional second tab embedding a free **Google Looker Studio** report that combines GA4 + Search Console search queries, impressions, and CTR in one view.
* **LinkedIn Companion Studio (`SocialPublishingStudio.tsx`):** Add a dedicated LinkedIn post builder alongside Bluesky/X with 3 auto-seeded angles (*Story Hook*, *Mid-Week Pull-Quote*, *Discussion Question*), a live `...see more` fold preview, hook/word-count/zero-link quality checks, and separate 1-click Copy buttons for **Main Post** and **First Comment** (canonical URL + `/subscribe`).
* **Lightweight Supabase Moderated Comment Box (`CommentsSection.tsx`):** Native, login-free reader comments (Name + optional email + comment with honeypot anti-spam) stored in a `public.article_comments` table (`status: 'pending' | 'approved' | 'rejected'`), with 1-click approve/delete moderation inside the Studio so readers don't need a GitHub account to join the discussion.
* **Wikimedia & Flickr URL Auto-Resolver:** Upgrade `src/lib/media/urlImporter.ts` to accept `commons.wikimedia.org/wiki/File:...` and `flickr.com/photos/...` page URLs directly and auto-populate direct image URL, artist, and license metadata.
