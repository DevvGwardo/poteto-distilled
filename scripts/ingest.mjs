// Step 2: distil the queue of pending posts into data/entries.json.
// A work queue with a budget, so any backend can chew through the backlog over
// several days without blowing limits. Rejected posts are never revisited.
import { readConfig, loadState, saveState, writeJSON, readJSON, getProvider, isProviderError, pool, log } from "./lib.mjs";
import { distillPost } from "./distill.mjs";
import { dedupe } from "./dedupe.mjs";

export function makeId(tweet, title, taken) {
  const stem = (title || "entry")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .split("-")
    .slice(0, 4)
    .join("-");
  let id = `${new Date(tweet.createdAt).toISOString().slice(0, 10)}-${stem}`;
  const base = id;
  let n = 2;
  while (taken.has(id)) id = `${base}-${n++}`;
  return id;
}

const BUDGET = { agy: 120, openrouter: 500, "openai-compatible": 500 };

export async function ingest({ limit, force = [], concurrency = 1 } = {}) {
  const cfg = readConfig();
  const state = loadState();
  const entries = dedupe(readJSON("data/entries.json", [])).entries;
  const taken = new Set(entries.map((e) => e.id));
  const provider = getProvider();
  if (!provider) throw new Error("no model provider — set OPENROUTER_API_KEY or DISTILL_BASE_URL, or put agy on PATH (see README)");

  const budget = limit || Number(process.env.INGEST_LIMIT || 0) || BUDGET[provider.name] || 200;
  const queue = force.length
    ? force.map((id) => [id, state.scanned[id]]).filter(([, v]) => v?.tweet)
    : Object.entries(state.scanned)
        .filter(([, v]) => v.status === "pending")
        .sort((a, b) => (BigInt(a[0]) < BigInt(b[0]) ? -1 : 1))
        .slice(0, budget);
  if (!queue.length) {
    log("nothing pending");
    return { added: 0, processed: 0, total: entries.length };
  }

  let added = 0,
    processed = 0,
    failed = 0,
    providerFailure = null;
  const recent = () => entries.slice(-24).map(({ title, summary }) => ({ title, summary }));
  log(`distilling ${queue.length} posts via ${provider.name} (concurrency ${concurrency})`);

  await pool(queue, concurrency, async ([id, rec]) => {
    if (providerFailure) return;
    const at = new Date().toISOString();
    try {
      const res = await distillPost(rec.tweet, recent());
      if (!res.relevant) {
        state.scanned[id].status = "rejected";
        state.processed[id] = { status: "rejected", at, reason: res.reason };
      } else {
        for (const e of res.entries) {
          const entry = {
            id: makeId(rec.tweet, e.title, taken),
            category: cfg.distill.masterCategories.includes(e.category) ? e.category : "other",
            title: e.title,
            summary: e.summary,
            insight: e.insight,
            verbatimPrompt: e.verbatimPrompt || null,
            expansion: e.verbatimPrompt ? null : e.expansion || null,
            tags: Array.isArray(e.tags) ? e.tags : [],
            sources: [
              {
                url: rec.tweet.url,
                author: rec.tweet.author,
                postedAt: rec.tweet.createdAt,
                text: rec.tweet.text,
                quoted: rec.tweet.quoted || null,
                likes: rec.tweet.metrics?.likes || 0,
                views: rec.tweet.metrics?.views || null,
                media: (rec.tweet.media || []).map((m) => ({ cached: m.cached, alt: m.alt, width: m.width, height: m.height })),
              },
            ],
            addedAt: at,
          };
          taken.add(entry.id);
          entries.push(entry);
          added++;
        }
        state.scanned[id].status = "distilled";
        state.processed[id] = { status: "distilled", at, entries: res.entries.length, reason: res.reason };
        processed++;
        log(`  ✓ ${id} → ${res.entries.length} entr${res.entries.length === 1 ? "y" : "ies"}`);
      }
    } catch (e) {
      failed++;
      const providerErr = isProviderError(e);
      if (providerErr) {
        providerFailure ||= e;
        state.scanned[id].status = "pending";
        log(`  ✗ ${id}: ${e.message.slice(0, 160)} (provider error — left pending, aborting batch)`);
      } else {
        state.scanned[id].retries = (state.scanned[id].retries || 0) + 1;
        if (state.scanned[id].retries > 3) {
          state.scanned[id].status = "rejected";
          state.processed[id] = { status: "rejected", at, reason: `error x${state.scanned[id].retries}: ${e.message}` };
        }
        log(`  ✗ ${id}: ${e.message.slice(0, 160)}`);
      }
    }
    saveState(state);
    writeJSON("data/entries.json", entries.sort((a, b) => (a.addedAt < b.addedAt ? -1 : 1)));
  });

  const pending = Object.values(state.scanned).filter((s) => s.status === "pending").length;
  log(`ingest done — ${added} entries added, ${processed} on topic, ${failed} failed, ${pending} still pending (${entries.length} total)`);
  return { added, processed, failed, pending, total: entries.length, providerError: providerFailure ? providerFailure.message : null };
}

if (process.argv[1]?.endsWith("ingest.mjs")) {
  const limit = process.env.INGEST_LIMIT ? Number(process.env.INGEST_LIMIT) : undefined;
  const force = (process.env.FORCE_IDS || "").split(",").map((s) => s.trim()).filter(Boolean);
  const concurrency = Number(process.env.INGEST_CONCURRENCY || (process.env.AGY_CONCURRENCY || 3));
  ingest({ limit, force, concurrency })
    .then((res) => {
      if (res.providerError && res.processed === 0 && res.added === 0) {
        console.error(`Aborted due to model provider error: ${res.providerError}`);
        process.exit(1);
      }
    })
    .catch((e) => {
      console.error(e.message);
      process.exit(1);
    });
}
