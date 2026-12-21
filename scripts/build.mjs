// Step 3: render the static site into dist/ (GitHub Pages), plus README.md,
// master-prompt.md, POTETO_SKILL.md and llms.txt. No runtime dependencies.
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync, rmSync, readdirSync } from "node:fs";
import { dirname } from "node:path";
import { readJSON, writeJSON, log, path, slugify, similarity, contentKey } from "./lib.mjs";
import { buildMaster, fmtK } from "./master.mjs";
import { renderPage } from "./render.mjs";
import { dedupe } from "./dedupe.mjs";

const esc = (s = "") => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function loadAll() {
  const cfg = readJSON("config.json", {});
  const state = readJSON("data/state/state.json", { processed: {}, scanned: {} });
  const entries = readJSON("data/entries.json", []);
  return { cfg, state, entries };
}

export function stats(state, entries) {
  const p = Object.values(state.processed);
  return {
    posts: Object.values(state.scanned).filter((s) => s.status !== "missing").length,
    distilled: p.filter((x) => x.status === "distilled").length,
    rejected: p.filter((x) => x.status === "rejected").length,
    pending: Object.values(state.scanned).filter((s) => s.status === "pending").length,
    entries: entries.length,
    withVerbatim: entries.filter((e) => e.verbatimPrompt).length,
    lastUpdated: [...entries.map((e) => e.addedAt), state.lastRun].filter(Boolean).sort().at(-1) || new Date().toISOString(),
  };
}

export function buildSite({ outDir = "dist" } = {}) {
  const { cfg, state, entries } = loadAll();
  const principles = readJSON("data/principles.json", { principles: [], closing: "" });
  const updatedAt = new Date().toISOString();

  // Media cleanup: keep only files still referenced.
  const mediaDir = path("assets/source/media");
  const pendingMedia = Object.values(state.scanned || {})
    .filter((s) => s.status === "pending")
    .flatMap((s) => (s.tweet?.media || []).map((m) => m.cached).filter(Boolean));
  const keep = new Set(
    [
      ...entries.flatMap((e) => e.sources.flatMap((s) => (s.media || []).map((m) => m.cached).filter(Boolean))),
      ...pendingMedia,
    ].map((p) => p.split("/").pop()),
  );
  if (existsSync(mediaDir)) {
    for (const f of readdirSync(mediaDir)) if (!keep.has(f)) rmSync(path("assets/source/media", f), { force: true });
  }

  // Collapse recurring advice before anything downstream sees it.
  const { entries: unique, dropped } = dedupe(entries);
  if (dropped.length) log(`dedupe: folded ${dropped.length} variant(s) into existing entries`);
  entries.length = 0;
  entries.push(...unique.sort((a, b) => (a.sources[0].postedAt < b.sources[0].postedAt ? 1 : -1)));
  writeJSON("data/entries.json", entries);
  const master = buildMaster(entries, { principles, target: cfg.target, updatedAt });
  master.preview = master.markdown
    .split("\n")
    .slice(0, 40)
    .map((l) => l.replace(/^#{1,6}\s*/, "").replace(/^[-*]\s+/, "• ").replace(/^>\s?/, ""))
    .join("\n")
    .trimEnd();
  master.principlesHTML = "";
  writeJSON("data/master-prompt.json", master);
  writeFileSync(path("master-prompt.md"), master.markdown);
  writeFileSync(path("POTETO_SKILL.md"), skillDoc(master, entries, cfg));

  const s = stats(state, entries);
  const out = path(outDir);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  copyDir(path("assets/source"), path(outDir, "assets"));
  writeFileSync(path(outDir, "index.html"), renderPage({ cfg, entries, master, stats: s, principles }));
  writeFileSync(path(outDir, "robots.txt"), "User-agent: *\nAllow: /\n");
  writeFileSync(path(outDir, "llms.txt"), llms(entries, master, cfg));
  writeFileSync(path(outDir, ".nojekyll"), "");
  writeFileSync(path(outDir, "prompts.json"), JSON.stringify(entries.map(toPublic), null, 1));
  writeFileSync(path(outDir, "master-prompt.md"), master.markdown);
  writeFileSync(path(outDir, "POTETO_SKILL.md"), skillDoc(master, entries, cfg));
  writeReadme(master, entries, s, cfg);
  log(`built ${outDir}: ${entries.length} entries, ${s.posts} posts (${s.pending} pending)`);
  return { entries, master, stats: s };
}

export const toPublic = (e) => ({
  id: e.id,
  title: e.title,
  category: e.category,
  summary: e.summary,
  insight: e.insight,
  prompt: e.verbatimPrompt || null,
  expansion: e.expansion || null,
  tags: e.tags,
  url: e.sources[0]?.url,
  postedAt: e.sources[0]?.postedAt,
  views: e.sources[0]?.views || null,
});

function copyDir(from, to) {
  if (!existsSync(from)) return;
  mkdirSync(to, { recursive: true });
  for (const f of readdirSync(from, { withFileTypes: true })) {
    if (f.name.startsWith(".")) continue;
    const a = `${from}/${f.name}`,
      b = `${to}/${f.name}`;
    if (f.isDirectory()) copyDir(a, b);
    else copyFileSync(a, b);
  }
}

function skillDoc(master, entries, cfg) {
  const lines = [];
  lines.push("---");
  lines.push(`name: ${slugify(cfg.target.handle)}-distilled`);
  lines.push(`description: Distilled prompting system of ${cfg.target.display} — ${entries.length} sourced AI-coding prompts, rebuilt daily from public posts. Use when prompting or planning with coding agents.`);
  lines.push("---");
  lines.push("");
  lines.push("<!-- Generated by poteto-distilled. Edit the site, not this file. -->");
  lines.push("");
  lines.push(master.markdown);
  lines.push("");
  lines.push("## Library index");
  lines.push("");
  for (const e of [...entries].sort((a, b) => (a.category < b.category ? -1 : 1))) {
    lines.push(`### ${e.title} · \`${e.category}\`${e.verbatimPrompt ? "" : " · (distilled, not verbatim)"}`);
    lines.push(e.insight);
    if (e.verbatimPrompt) lines.push("", "```", e.verbatimPrompt, "```");
    else if (e.expansion) lines.push("", `> ${e.expansion}`);
    lines.push("", `Source: ${e.sources[0].url}`, "");
  }
  return lines.join("\n");
}

function llms(entries, master, cfg) {
  const lines = [`# ${cfg.brand.name}`, "", `> ${cfg.brand.tagline}. ${entries.length} entries, each sourced to a public post by ${cfg.target.display}.`, ""];
  lines.push("## Master prompt", "", master.markdown, "");
  lines.push("## Entries", "");
  for (const e of entries) lines.push(`- [${e.title}](${e.sources[0].url}): ${e.summary}${e.verbatimPrompt ? ` Prompt: ${e.verbatimPrompt.replace(/\s+/g, " ")}` : ""}`);
  return lines.join("\n");
}

const REPO = "DevvGwardo/poteto-distilled";
const quote = (p) => p.split("\n").map((l) => `> ${l}`).join("\n");
const H = (cfg) => cfg.target.handle;

function writeReadme(master, entries, s, cfg) {
  const top = master.featured.slice(0, 3);
  const md = `<div align="center">

<img src="assets/source/brand/og.png" alt="A woodcut potato with a topographic cut and a single green filament rising from it." width="720">

# ${cfg.brand.name}

**A living prompt library from ${cfg.target.display}'s X. Every morning it re-reads her public posts, keeps the ones that teach something about prompting coding agents, and distils each into an atomic prompt — in her own words where she gave them, always linked back to the source.**

[**Open the site**](https://${REPO.split("/")[0].toLowerCase()}.github.io/${REPO.split("/")[1]}/) · [Master prompt](master-prompt.md) · [Skill](POTETO_SKILL.md)

</div>

| Public posts read | On topic | Entries | Verbatim prompts | Last update |
|---:|---:|---:|---:|---|
| ${s.posts.toLocaleString("en-US")} | ${s.distilled} | ${s.entries} | ${s.withVerbatim} | ${s.lastUpdated.slice(0, 10)} |

## The whole library, as one prompt

\`master-prompt.md\` compresses every entry into principles, a session workflow and a cheat sheet. Paste it into any agent's system prompt:

\`\`\`bash
curl -s https://raw.githubusercontent.com/${REPO}/main/master-prompt.md \\
  | claude -p --append-system-prompt -
\`\`\`

Or load it as a Claude Code / OpenCode skill by dropping \`POTETO_SKILL.md\` into your skills folder.

## Highlighted

${top.map((t) => `${quote(t.prompt)}\n>\n> — [${t.title}](${t.url})`).join("\n\n")}

## How it stays current

\`.github/workflows/daily.yml\` runs at 13:17 UTC:

1. **Scan** — find every post of ${cfg.target.display} that is publicly reachable without logging in: the Wayback Machine's index of her post URLs, plus any ids you add to \`data/watchlist.json\`. Screenshots are downloaded and the text inside them is captured.
2. **Distil** — for each new post a model answers one question: *is this actually transferable prompting advice?* Announcements, replies, quips and metrics are rejected and never revisited. Kept posts become entries, duplicates are folded into the entry they repeat.
3. **Build** — regenerate this README, \`master-prompt.md\`, \`POTETO_SKILL.md\` and the site in \`dist/\`.

Status now: **${s.distilled}** posts on topic · **${s.rejected}** rejected · **${s.pending}** queued.

## Full history

> **Straight answer:** this can't mirror the account's whole timeline automatically. X gives no free, login-free endpoint for that, and a public CI job can't carry a logged-in session. What it *can* do — find, distil and archive every post it encounters — it does, every day.

So history comes in through these doors:

- **Automatic:** every post the workflow sees becomes permanent (its text lives in \`data/entries.json\` even if the post is later deleted), and the Wayback index grows as people archive her posts.
- **Watchlist:** paste any post id into \`data/watchlist.json\` and the next run ingests it. \`prompt\` posts that aren't in the index get in this way and their threads get preserved.
- **Archive import:** drop an X data export (\`tweets.js\`) or a third-party exporter's \`tweet.js\` into \`data/\` and run \`node scripts/archive.mjs\`. That is the only exact, complete history.

## Point it at someone else

It's configuration, not code: change \`target.handle\` in \`config.json\`, adjust the curation prompt in \`scripts/distill.mjs\` if their domain differs, and rewrite \`data/principles.json\` as the library grows.

## Run it yourself

No dependencies, Node 20+.

\`\`\`bash
node scripts/scan.mjs        # discover + download new posts  (~2 min, Wayback-bound)
node scripts/ingest.mjs      # distil the queue (budget: INGEST_LIMIT)
node scripts/build.mjs       # regenerate README, master prompt, site
npm test                     # unit tests
\`\`\`

**Which model?** Any of:

| Backend | Set | Notes |
|---|---|---|
| OpenRouter | \`OPENROUTER_API_KEY\`, optional \`DISTILL_MODEL\` | what CI uses by default |
| Any OpenAI-compatible API | \`DISTILL_BASE_URL\`, \`DISTILL_API_KEY\`, \`DISTILL_MODEL\` | DeepSeek, Groq, vLLM, a local server… |
| \`agy\` CLI (Gemini) | \`agy\` on \`PATH\`, optional \`AGY_MODEL\` | great locally, **not usable in GitHub Actions** — it's a signed-in CLI |

Force one with \`DISTILL_PROVIDER=openrouter|openai-compatible|agy\`.

**The brand art** was generated with Nano Banana through \`agy\` (\`node scripts/brand.mjs\`); the icon, favicon and social card are dithered from it locally so they stay crisp at 32px.

## FAQ

**Is this ${cfg.target.display}'s account?** No. It's an unofficial, automated reading of public posts, linked back to the originals at every step. Not affiliated with or endorsed by the author. If you're the author and want something changed or removed, open an issue.

**Why do some entries say "distilled"?** Because she gave the idea but not a literal prompt. Those carry a clearly-marked \`[distilled]\` expansion in her spirit — never presented as her words. Verbatim fields are checked against the post text; if the words aren't there, the field is dropped.

**Where are the images?** Downloaded to \`assets/source/media\`, credited to their source post.

**What data is public?** \`dist/prompts.json\` and \`dist/llms.txt\` are machine-readable; everything is server-rendered with no tracking.

## License

Code is MIT. Quoted prompts and post text belong to their author; they are reproduced for commentary and with attribution.
`;
  writeFileSync(path("README.md"), md);
}

if (process.argv[1]?.endsWith("build.mjs")) {
  buildSite();
}
