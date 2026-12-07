// Import a full archive of the account's posts (X → Settings → Your account →
// Download an archive of your data gives tweets.js; third-party exporters give
// tweet.js or a JSON array). This is the one complete, login-free-once source of
// history: drop the file in data/ and run `node scripts/archive.mjs`.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { loadState, saveState, readConfig, readJSON, log, path, cleanTweetText } from "./lib.mjs";
import { shouldKeep, fetchRenderedText } from "./scan.mjs";
import { fetchTweet } from "./x.mjs";

const unescape = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

export function loadArchive(file) {
  let txt = readFileSync(file, "utf8").trim();
  if (txt.startsWith("window.YTD.tweets")) txt = txt.slice(txt.indexOf("=") + 1).replace(/;?\s*$/, "");
  const raw = JSON.parse(txt);
  const list = Array.isArray(raw) ? raw : raw.tweets || raw.tweet || [];
  return list
    .map((x) => x.tweet || x)
    .filter((t) => t && (t.id_str || t.id))
    .map((t) => {
      const urls = (t.entities?.urls || []).filter((u) => u.media_url_https || u.expanded_url?.includes("/photo/"));
      return {
        id: String(t.id_str || t.id),
        createdAt: t.created_at,
        text: cleanTweetText(unescape(t.full_text || t.text || "")),
        media: urls.map((u) => ({ type: "photo", url: `${u.media_url_https || ""}?format=jpg&name=large` })),
        replyingTo: t.in_reply_to_status_id_str || null,
        author: process.env.ARCHIVE_HANDLE || "@poteto",
      };
    });
}

async function main() {
  const files = existsSync(path("data")) ? readdirSync(path("data")).filter((f) => /^(tweets?\.js|.*archive.*\.json)$/i.test(f)) : [];
  if (!files.length) {
    log("no archive found — put tweets.js / tweet.js in data/ (see section 'Full history' in README)");
    process.exit(1);
  }
  const cfg = readConfig();
  const state = loadState();
  let added = 0;
  for (const f of files) {
    const posts = loadArchive(path("data", f));
    log(`${f}: ${posts.length} posts`);
    for (const p of posts) {
      if (state.scanned[p.id] || state.processed[p.id]) continue;
      if (!shouldKeep(p, { handle: cfg.target.handle, minChars: cfg.inclusion.minChars })) continue;
      const full = (await fetchTweet(p.id)) || p; // syndication may still have fresh media/quote data
      const rendered = (full.media || []).length ? await fetchRenderedText({ url: `https://x.com/${cfg.target.handle}/status/${p.id}` }) : null;
      state.scanned[p.id] = { status: "pending", at: new Date().toISOString(), tweet: { ...full, media: (full.media || []).map((m) => ({ ...m, cached: null })), rendered } };
      added++;
    }
  }
  saveState(state);
  log(`imported ${added} posts as pending`);
}

if (process.argv[1]?.endsWith("archive.mjs")) main();
