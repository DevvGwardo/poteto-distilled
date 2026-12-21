// The same advice recurs across posts (threads, re-posts, follow-ups). Entries
// are ranked, then either dropped (full duplicates), kept as "near" variants
// with a link to their twin (ranked off the main view), or kept normally.
import { contentKey, similarity } from "./lib.mjs";

const interact = (e) => e.sources.reduce((n, s) => n + (s.likes || 0) + (s.views || 0) * 0.02, 0);
const rank = (e) => (e.verbatimPrompt ? 1e9 : 0) + interact(e) + e.insight.length;

export function dedupe(entries) {
  const sorted = [...entries].sort((a, b) => rank(b) - rank(a));
  const kept = [];
  const dropped = [];
  const perPost = new Map();
  for (const e of sorted) {
    const post = e.sources[0]?.url;
    const n = perPost.get(post) || 0;
    if (n >= 2) {
      dropped.push({ id: e.id, into: "per-post cap" });
      continue;
    }
    const key = contentKey(`${e.title} ${e.summary} ${e.insight}`) + (e.verbatimPrompt ? " " + contentKey(e.verbatimPrompt) : "");
    let best = null;
    for (const k of kept) {
      const sim = Math.max(similarity(key, k._key), e.verbatimPrompt && k.verbatimPrompt ? similarity(contentKey(e.verbatimPrompt), contentKey(k.verbatimPrompt)) : 0);
      if (k._key === key) {
        best = { sim: 1, entry: k };
        break;
      }
      if (sim > (best?.sim || 0)) best = { sim, entry: k };
    }
    if (best && best.sim >= 0.82) {
      dropped.push({ id: e.id, into: best.entry.id });
      continue;
    }
    const near = best && best.sim >= 0.6 ? best.entry.id : null;
    if (near) {
      // Same idea restated: fold unique extra sources in and drop the variant.
      dropped.push({ id: e.id, into: near, merged: true });
      const target = kept.find((k) => k.id === near);
      const seen = new Set(target.sources.map((s) => s.url).filter(Boolean));
      const merged = [...target.sources];
      for (const s of e.sources) {
        if (!s.url || !seen.has(s.url)) {
          if (s.url) seen.add(s.url);
          merged.push(s);
        }
      }
      target.sources = merged.slice(0, 4);
      continue;
    }
    e._key = key;
    perPost.set(post, n + 1);
    kept.push(e);
  }
  return { entries: kept.map(({ _key, ...rest }) => rest), dropped };
}
