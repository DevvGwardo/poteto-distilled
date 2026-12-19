// Builds data/master-prompt.json — the "engram": a model-agnostic system prompt
// that compresses the whole library into principles, a worked workflow, and a
// curated list of the strongest verbatim prompts. Pure function of entries, so
// it is deterministic and cheap; the prose principles live in data/principles.json.
import { readJSON } from "./lib.mjs";

const N = (list, n, key) => [...list].sort((a, b) => (b[key] || 0) - (a[key] || 0)).slice(0, n);

export function buildMaster(entries, { principles, target, updatedAt }) {
  const withVerbatim = entries.filter((e) => e.verbatimPrompt);
  const usedIds = new Set();
  const pick = (pool, n) => {
    const out = [];
    for (const e of pool) if (!usedIds.has(e.id) && out.length < n) (out.push(e), usedIds.add(e.id));
    return out;
  };
  // Round-robin across categories so the cheat sheet is broad, not just phrasings.
  const byCat = {};
  for (const e of withVerbatim) (byCat[e.category] ||= []).push(e);
  const roundRobin = () => {
    const pool = [];
    const cats = Object.keys(byCat).sort((a, b) => byCat[b].length - byCat[a].length);
    let i = 0;
    while (cats.some((c) => byCat[c].length)) {
      const c = cats[i++ % cats.length];
      if (byCat[c].length) pool.push(byCat[c].shift());
    }
    return pool;
  };
  const promptList = pick(roundRobin(), 14);
  // Highlights are their own list (newest verbatim first; view counts aren't
  // always exposed), not drawn from the cheat sheet's pool.
  const top = [...withVerbatim].sort((a, b) => (a.sources[0].postedAt < b.sources[0].postedAt ? 1 : -1)).slice(0, 6);

  // Methodology = entries that describe a loop or process, newest first, minus quotes.
  const method = pick(
    entries.filter((e) => e.category === "workflow").sort((a, b) => (a.sources[0].postedAt < b.sources[0].postedAt ? 1 : -1)),
    8,
  );

  const categories = [...new Set(entries.map((e) => e.category))];
  const body = [];
  body.push(`# ${target.display}: master prompt`);
  body.push("");
  const dates = entries.map((e) => e.sources?.[0]?.postedAt).filter(Boolean).sort();
  const range = dates.length ? ` between ${dates[0].slice(0, 10)} and ${dates.at(-1).slice(0, 10)}` : "";
  body.push(`> The distilled prompting system of ${target.display} (${target.url}) — ${entries.length} entries drawn from posts${range}, rebuilt daily.`);
  body.push("> Paste this as a system prompt, or as the top of a fresh agent session. Every line below is sourced; the source for each entry is linked in the library.");
  body.push("");
  body.push("## Principles");
  body.push("");
  for (const p of principles.principles) {
    const cites = p.entries
      .map((id) => entries.find((e) => e.id === id))
      .filter(Boolean)
      .map((e) => e.sources[0].url);
    body.push(`- **${p.title}.** ${p.text}${cites.length ? ` _(${[...new Set(cites)].slice(0, 2).join(", ")})_` : ""}`);
  }
  if (method.length) {
    body.push("");
    body.push("## How to run a session");
    body.push("");
    method.forEach((e, i) => body.push(`${i + 1}. **${e.title}.** ${e.summary}`));
  }
  body.push("");
  body.push("## Prompt cheat sheet");
  body.push("");
  for (const e of promptList) body.push(`- \`${oneLine(e.verbatimPrompt)}\` — ${e.title}`);
  if (top.length) {
    body.push("");
    body.push("## Highest-reach prompts");
    body.push("");
    for (const e of top) body.push(`- \`${oneLine(e.verbatimPrompt)}\` _(${fmtViews(e)}, ${e.sources[0].postedAt.slice(0, 10)})_`);
  }
  body.push("");
  body.push("---");
  body.push("");
  body.push(principles.closing || "");
  const text = body.join("\n").trim() + "\n";

  return {
    updatedAt,
    version: principles.version || 1,
    target,
    counts: { entries: entries.length, withVerbatim: withVerbatim.length, categories: categories.length },
    featured: top.map(brief),
    cheatSheet: promptList.map(brief),
    markdown: text,
  };
}

const oneLine = (s) => s.replace(/\s+/g, " ").replace(/`/g, "'").trim();
const fmtViews = (e) => { const v = e.views ?? e.sources?.[0]?.views; return v ? `${fmtK(v)} views` : dateShort(e.sources?.[0]?.postedAt); };
const dateShort = (iso) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "public post");
export const fmtK = (n) => {
  if (!n && n !== 0) return "";
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, "") + "k";
  return String(n);
};
const brief = (e) => ({ id: e.id, title: e.title, prompt: e.verbatimPrompt, url: e.sources[0].url });

export function regenerate(entries, root) {
  const principles = readJSON("data/principles.json", { principles: [], closing: "" });
  const config = readJSON("config.json", {});
  const updatedAt = new Date().toISOString();
  const master = buildMaster(entries, { principles, target: config.target, updatedAt });
  return master;
}
