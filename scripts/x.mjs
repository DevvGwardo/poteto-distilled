// Reading public X data without logging in:
//  - syndication.tweet-result  : full JSON for one public post (text, media, quote, reply)
//  - Wayback CDX               : which of the account's posts anyone has ever archived
//  - r.jina.ai                 : renders the public profile (login wall, but its <title> is sanitized)
import { fetchWithRetry, decodeEntities, cleanTweetText, log } from "./lib.mjs";

const SYNDICATION = (id) => `https://cdn.syndication.twimg.com/tweet-result?id=${id}&lang=en&token=a`;

export async function fetchTweet(id) {
  const res = await fetchWithRetry(SYNDICATION(id));
  if (res.status !== 200) return null;
  let j;
  try {
    j = await res.json();
  } catch {
    return null;
  }
  if (!j || !j.id_str || j.__typename !== "Tweet") return null;
  return normalizeTweet(j);
}

export function normalizeTweet(j) {
  const user = j.user || {};
  const media = (j.mediaDetails || []).map((m) => {
    const url = (m.media_url_https || "").replace(/\.jpg$/, "");
    return {
      type: m.type || "photo",
      url: url.includes("?") ? url : `${url}?format=jpg&name=large`,
      width: m.original_info?.width,
      height: m.original_info?.height,
      alt: m.ext_alt_text || "",
    };
  });
  // Long posts arrive truncated; the card or note carries the rest.
  const noteText = j.note_tweet?.note_tweet_results?.result?.text;
  const raw = noteText || j.full_text || j.text || "";
  const quoted = j.quoted_tweet
    ? {
        text: cleanTweetText(j.quoted_tweet.text || ""),
        author: j.quoted_tweet.user?.screen_name ? `@${j.quoted_tweet.user.screen_name}` : null,
      }
    : null;
  const inReplyTo = typeof j.in_reply_to_status_id_str === "string" ? j.in_reply_to_status_id_str : null;
  return {
    id: String(j.id_str),
    url: `https://x.com/${user.screen_name || "i"}/status/${j.id_str}`,
    author: user.screen_name ? `@${user.screen_name}` : null,
    authorName: user.name || null,
    authorAvatar: user.profile_image_url_https || null,
    createdAt: j.created_at,
    text: cleanTweetText(raw),
    rawText: raw,
    media,
    quoted,
    replyingTo: inReplyTo,
    isRetweet: !!j.retweeted_tweet || (user.screen_name || "").toLowerCase() === "retweet" || false,
    metrics: { likes: j.favorite_count ?? 0, views: j.views_count ?? null },
  };
}

// Wayback CDX lists every x.com user's post anyone has archived — a free,
// key-less "index of this account's post URLs". Not complete, but it is the only
// login-free enumeration that exists.
export async function scanWayback(handle, { cap = 30000 } = {}) {
  const ids = new Set();
  for (const host of ["x.com", "twitter.com"]) {
    const path = `${host}/${handle}/status/*`;
    const q = `http://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(path)}&output=txt&fl=original&collapse=urlkey&limit=${cap}&from=20250101`;
    try {
      const res = await fetchWithRetry(q, { timeoutMs: 90000 });
      if (res.status !== 200) {
        log(`wayback ${host}: HTTP ${res.status}`);
        continue;
      }
      const txt = await res.text();
      for (const m of txt.matchAll(/\/status\/(\d{5,25})/g)) ids.add(m[1]);
      log(`wayback ${host}: ${ids.size} unique ids so far`);
    } catch (e) {
      log(`wayback ${host} failed: ${e.message}`);
    }
  }
  return [...ids].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
}

// The public profile page is login-walled, but the <title> is generated
// server-side from the most recent post: `lauren (@poteto) on X`.
export async function probeProfileHead(handle) {
  try {
    const res = await fetchWithRetry(`https://r.jina.ai/https://x.com/${handle}`, { timeoutMs: 60000 });
    if (res.status !== 200) return null;
    const txt = await res.text();
    const title = txt.match(/^Title:\s*(.+)$/m)?.[1]?.trim() || "";
    return { title, fetchedAt: new Date().toISOString() };
  } catch (e) {
    return { error: e.message };
  }
}

export const snowflakeDate = (id) => new Date(Number((BigInt(id) >> 22n) + 1288834974657n));
export const snowflakeApprox = (date) => ((BigInt(new Date(date).getTime()) - 1288834974657n) << 22n).toString();
