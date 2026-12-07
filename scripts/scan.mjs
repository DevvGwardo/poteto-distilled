// Step 1 of the daily pipeline: discover which posts exist, download the ones
// worth keeping, and cache their media locally so the site never hotlinks X.
//
// Discovery sources, in order of trust:
//   1. data/watchlist.json       — post ids a human (or an agent) added
//   2. Wayback CDX              — every post of the account anyone has archived
//   3. data/state/scans.json    — profile snapshots (kept for audit)
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { readConfig, loadState, saveState, writeJSON, readJSON, fetchWithRetry, cleanTweetText, isReplyShape, log, path } from "./lib.mjs";
import { fetchTweet, scanWayback, probeProfileHead, snowflakeDate } from "./x.mjs";

const TRACKING = /^(https?:\/\/(?:www\.)?(?:amzn\.to|amazon\.[a-z.]+|x\.com\/i\/communities|t\.co)\/?|[A-Z0-9]{20,})$/i;

export function shouldKeep(tweet, { handle, minChars = 60 } = {}) {
  const text = tweet.text || "";
  if (!text) return false;
  if (tweet.isRetweet) return false;
  if ((tweet.author || "").toLowerCase() !== `@${handle.toLowerCase()}`) return false;
  if (isReplyShape(text)) return false;
  if (text.length < minChars) return false;
  if (TRACKING.test(text)) return false;
  return true;
}

export function mediaKindUrl(m) {
  const u = m.url || "";
  const isVideo = m.type === "video" || m.type === "animated_gif" || /mp4|m3u8/.test(u);
  return { kind: isVideo ? "video" : "photo", url: u };
}

// Long-form prompt posts ship as screenshots. The X page render exposes the
// text inside each image (title + headings + body + code) which is where the
// actual prompts live.
export async function fetchRenderedText(tweet) {
  try {
    const res = await fetchWithRetry(`https://r.jina.ai/${tweet.url}`, { timeoutMs: 60000 });
    if (res.status !== 200) return null;
    const md = await res.text();
    const start = md.indexOf("## Conversation");
    const end = md.indexOf("## Log in or sign up", start);
    const body = start >= 0 ? md.slice(start, end > start ? end : undefined) : "";
    if (!body) return null;
    // Drop chrome: avatar/image markdown, nav links, the "View media" links.
    const lines = body
      .split("\n")
      .map((l) =>
        l
          .replace(/\[!\[Image[^\]]*\]\([^)]*\)\]\([^)]*\)/g, "")
          .replace(/!\[Image[^\]]*\]\([^)]*\)/g, "")
          .replace(/\[View media\]\([^)]*\)/g, "")
          .replace(/\[([^\]]*)\]\(https:\/\/x\.com\/[^)]*\)/g, "$1")
          .replace(/\[\]\([^)]*\)/g, "")
          .trimEnd(),
      )
      .filter((l) => l.trim());
    return { text: lines.join("\n").slice(0, 12000), fetchedAt: new Date().toISOString() };
  } catch {
    return null;
  }
}

async function download(url, destAbs) {
  if (existsSync(destAbs)) return true;
  try {
    const res = await fetchWithRetry(url, { timeoutMs: 45000 });
    if (res.status !== 200) return false;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 200) return false;
    writeFileSync(destAbs, buf);
    return true;
  } catch {
    return false;
  }
}

export async function cacheMedia(tweet) {
  const dir = path("assets/source/media");
  mkdirSync(dir, { recursive: true });
  const saved = [];
  for (let i = 0; i < tweet.media.length; i++) {
    const m = tweet.media[i];
    const { kind, url } = mediaKindUrl(m);
    if (!url || kind === "video") {
      saved.push({ ...m, kind, cached: null }); // no poster downloader: keep remote ref
      continue;
    }
    const name = `${tweet.id}-${i + 1}.jpg`;
    const ok = await download(url, path("assets/source/media", name));
    saved.push({ ...m, kind, cached: ok ? `assets/source/media/${name}` : null });
  }
  return saved;
}

async function main() {
  const cfg = readConfig();
  const handle = cfg.target.handle;
  const state = loadState();
  const watch = readJSON("data/watchlist.json", []);

  const candidates = new Set(watch.map(String));

  // Wayback index → all archived posts of the account.
  const archive = await scanWayback(handle);
  for (const id of archive) candidates.add(id);
  log(`candidates: ${candidates.size} (${watch.length} watchlist, ${archive.length} wayback)`);

  const head = await probeProfileHead(handle);
  writeJSON("data/state/scans.json", { updatedAt: new Date().toISOString(), profileHead: head });

  // Only fetch posts that are new, or that already have media we still need.
  const toFetch = [...candidates].filter((id) => {
    const rec = state.processed[id];
    if (rec && rec.status === "distilled") return false;
    const s = state.scanned[id];
    if (s && (s.mediaPending || s.renderedPending)) return true;
    if (rec && rec.status === "rejected") return false;
    return !s;
  });
  log(`fetching ${toFetch.length} posts`);

  let kept = 0,
    rejected = 0,
    pending = 0;
  const queue = [...toFetch];
  const CONCURRENCY = 8;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (queue.length) {
        const id = queue.shift();
        const prev = state.scanned[id];
        if (prev && !prev.mediaPending && !prev.renderedPending) continue;
        const t = await fetchTweet(id);
        if (!t) {
          if (!prev) state.scanned[id] = { status: "missing", at: new Date().toISOString() };
          continue;
        }
        const keep = shouldKeep(t, { handle, minChars: cfg.inclusion.minChars });
        if (!keep) {
          if (!prev) {
            state.scanned[id] = { status: "rejected", at: new Date().toISOString(), why: rejectReason(t, handle, cfg.inclusion.minChars) };
            rejected++;
          }
          continue;
        }
        const media = await cacheMedia(t);
        const rendered = media.some((m) => m.kind === "photo") ? await fetchRenderedText(t) : null;
        const contentHash = createHash("sha1").update(t.text).digest("hex").slice(0, 12);
        state.scanned[id] = {
          status: "pending",
          at: prev?.at || new Date().toISOString(),
          tweet: { ...t, media, rendered },
          contentHash,
          mediaPending: media.some((m) => m.cached === null && m.kind === "photo"),
          renderedPending: media.some((m) => m.kind === "photo") && !rendered,
        };
        kept++;
        if (kept % 25 === 0) log(`  ${kept} kept so far`);
      }
    }),
  );
  pending = Object.values(state.scanned).filter((s) => s.status === "pending").length;
  saveState(state);
  writeJSON("data/state/scans.json", {
    updatedAt: new Date().toISOString(),
    profileHead: head,
    counts: { candidates: candidates.size, kept, rejected, pending },
  });
  log(`done — pending for distillation: ${pending}`);
}

function rejectReason(t, handle, minChars) {
  if (t.isRetweet) return "retweet";
  if ((t.author || "").toLowerCase() !== `@${handle.toLowerCase()}`) return "not-author";
  if (t.text.length < minChars) return "short";
  if (isReplyShape(t.text)) return "reply-shaped";
  if (TRACKING.test(t.text)) return "tracking-only";
  return "unknown";
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, "/")}` || process.argv[1]?.endsWith("scan.mjs")) main();
