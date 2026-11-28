/**
 * V1.4 Paid Subscription Capture Pipelines — Browser Clipper & Inbound Email constants.
 *
 * The Article Clipper bookmarklet runs 100% inline (zero external script loads,
 * zero cross-origin `fetch()` calls) so strict Content Security Policies on
 * NYT, The New Yorker, The Atlantic, Vanity Fair, WIRED, Harper's, and NYRB
 * cannot block it. It hands the extracted unlocked DOM directly to
 * `/dispatch/?clip=1` over `window.postMessage`, which persists it via the
 * user's authenticated Supabase session (`dispatch-clip` Edge Function).
 */

export interface ClipArticlePayload {
  url: string;
  title?: string | null;
  author?: string | null;
  siteName?: string | null;
  publishedAt?: string | null;
  summary?: string | null;
  contentHtml?: string | null;
  autoStar?: boolean;
}

export interface ClipArticleResult {
  postId: string;
  sourceId: string;
  sourceName: string;
  title: string;
  url: string;
  updatedExisting: boolean;
}

export const CLIP_RECEIVER_ORIGIN = 'https://rockthewesternworld.com';
export const CLIP_RECEIVER_URL = `${CLIP_RECEIVER_ORIGIN}/dispatch/?clip=1`;
export const RESEND_INBOUND_WEBHOOK_URL =
  'https://atbkwrwghrnsicwlrsfu.supabase.co/functions/v1/dispatch-email-ingest';

export const CLIP_READY_MESSAGE = 'RTWW_CLIP_READY';
export const CLIP_ACK_MESSAGE = 'RTWW_CLIP_ACK';
export const CLIP_PAYLOAD_MESSAGE_TYPE = 'RTWW_CLIP_PAYLOAD';

/**
 * Type guard validating incoming `window.postMessage` events from the Article
 * Clipper bookmarklet running on a logged-in publication tab.
 */
export function extractClipPayloadFromMessage(
  data: unknown
): ClipArticlePayload | null {
  if (!data || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  if (record.type !== CLIP_PAYLOAD_MESSAGE_TYPE) return null;
  const payload = record.payload;
  if (!payload || typeof payload !== 'object') return null;
  const p = payload as Record<string, unknown>;
  if (typeof p.url !== 'string' || !p.url.trim()) return null;

  return {
    url: p.url.trim(),
    title: typeof p.title === 'string' ? p.title : null,
    author: typeof p.author === 'string' ? p.author : null,
    siteName: typeof p.siteName === 'string' ? p.siteName : null,
    publishedAt: typeof p.publishedAt === 'string' ? p.publishedAt : null,
    summary: typeof p.summary === 'string' ? p.summary : null,
    contentHtml: typeof p.contentHtml === 'string' ? p.contentHtml : null,
    autoStar: p.autoStar !== false,
  };
}

/**
 * Single-line, CSP-proof Article Clipper bookmarklet.
 * Extracts unlocked full-text article HTML and editorial metadata from the
 * active page and streams it to `/dispatch/?clip=1` via `window.postMessage`.
 */
export const CLIP_BOOKMARKLET_CODE =
  "javascript:(function(){try{var d=document,m=function(s){var e=d.querySelector(s);return e?(e.getAttribute('content')||e.getAttribute('datetime')||e.textContent||'').trim():'';};var canEl=d.querySelector('link[rel=\"canonical\"]');var canHref=canEl&&canEl.href&&canEl.href.indexOf(location.origin)===0?canEl.href:location.href;var title=m('meta[property=\"og:title\"]')||m('h1')||d.title||canHref;var author=(m('meta[name=\"author\"]')||m('meta[name=\"byl\"]')||m('[rel=\"author\"]')||m('[itemprop=\"author\"]')).replace(/^By\\s+/i,'');var siteName=m('meta[property=\"og:site_name\"]')||location.hostname.replace(/^www\\./,'');var publishedAt=m('meta[property=\"article:published_time\"]')||m('time[datetime]')||'';var summary=m('meta[property=\"og:description\"]')||m('meta[name=\"description\"]')||'';var best=null,bestScore=0,cands=d.querySelectorAll('article,[itemprop=\"articleBody\"],main,[role=\"main\"],.article-body,.story-body,.post-content,.entry-content');for(var i=0;i<cands.length;i++){var ps=cands[i].querySelectorAll('p'),sc=0;for(var j=0;j<ps.length;j++){sc+=(ps[j].innerText||'').trim().length;}if(sc>bestScore){bestScore=sc;best=cands[i];}}var clone=(best||d.body).cloneNode(true);var bad=clone.querySelectorAll('script,style,noscript,nav,footer,aside,form,button,svg,iframe,[role=\"complementary\"],[aria-hidden=\"true\"]');for(var k=0;k<bad.length;k++){bad[k].remove();}var html=(clone.innerHTML||'').slice(0,180000);var payload={url:canHref,title:title,author:author||null,siteName:siteName||null,publishedAt:publishedAt||null,summary:summary||null,contentHtml:html,autoStar:true};var target='" +
  CLIP_RECEIVER_ORIGIN +
  "';var w=window.open('" +
  CLIP_RECEIVER_URL +
  "','rtww_dispatch_clip');if(!w){alert('Please allow pop-ups for this site so the Dispatch Clipper can open.');return;}var ack=false;function send(){if(!w||w.closed||ack)return;try{w.postMessage({type:'" +
  CLIP_PAYLOAD_MESSAGE_TYPE +
  "',payload:payload},target);}catch(e){}}function onMsg(ev){if(ev.origin!==target)return;if(ev.data==='" +
  CLIP_READY_MESSAGE +
  "'){send();}else if(ev.data==='" +
  CLIP_ACK_MESSAGE +
  "'){ack=true;window.removeEventListener('message',onMsg);}}window.addEventListener('message',onMsg);setTimeout(send,1200);setTimeout(send,3000);}catch(err){alert('Dispatch Clipper error: '+(err&&err.message?err.message:err));}})();";
