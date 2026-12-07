// Renders the single-page library. Everything is server-rendered into one
// index.html for GitHub Pages; small inline JS adds filtering, copy and the
// growing hero cards.
import { readFileSync, existsSync } from "node:fs";
import { path } from "./lib.mjs";
import { fmtK } from "./master.mjs";

const esc = (s = "") =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const asset = (p) => (p ? esc(p.replace(/^assets\/source\//, "assets/")) : "");
// Attributes get newlines folded to spaces: a raw \n inside an attribute value
// silently breaks the element in the HTML parser.
const escAttr = (s = "") => esc(String(s).replace(/\s+/g, " ").trim());
const dateLong = (iso) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

function assetExists(p) {
  if (!p) return false;
  return existsSync(path(p)) || existsSync(path(p.replace("assets/source/", "assets/")));
}

export function renderPage({ cfg, entries, master, stats, principles }) {
  const e = entries;
  const byCat = countBy(e, (x) => x.category);
  const cats = Object.keys(byCat).sort((a, b) => byCat[b] - byCat[a]);
  const picks = (n) => e.filter((x) => x.verbatimPrompt).slice(0, n);

  return `<!doctype html>
<html lang="en" data-type="software">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>poteto, distilled — a living prompt library from poteto's X</title>
<meta name="description" content="A self-updating distillation of ${esc(cfg.target.display)}'s AI-coding prompts: ${stats.entries} sourced prompts, a master prompt, and a skill. Rebuilt every day.">
<meta property="og:title" content="poteto, distilled">
<meta property="og:description" content="${stats.entries} sourced AI-coding prompts from ${esc(cfg.target.display)}, distilled daily into one master prompt.">
<meta property="og:image" content="assets/brand/og.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#FAF8F3">
<link rel="icon" href="assets/brand/favicon.png" type="image/png">
<style>${css()}</style>
</head>
<body>
${nav(cfg, stats)}
<main>
${hero(e, stats, cfg)}
${ticker(principles)}
${masterSection(master, principles)}
${library(e, cats, byCat)}
${methodSection(e, principles)}
${sourcesSection(e, cfg)}
</main>
${footer(cfg, stats, e)}
<script>${js()}</script>
</body>
</html>`;
}

const countBy = (arr, fn) => arr.reduce((m, x) => ((m[fn(x)] = (m[fn(x)] || 0) + 1), m), {});

// ---------------------------------------------------------------- sections

function nav(cfg, s) {
  return `<header class="nav" data-enter>
  <div class="wrap nav-in">
    <a class="brand brand-link" href="#top" aria-label="${esc(cfg.brand.name)} home" style="min-height:44px">
      <img src="assets/brand/mark.png" width="28" height="28" alt="">
      <span>${esc(cfg.brand.name)}</span>
      <span class="badge">live</span>
    </a>
    <nav class="nav-links" aria-label="Sections">
      <a href="#master">Master prompt</a>
      <a href="#library">Library<sup>${s.entries}</sup></a>
      <a href="#how">How it works</a>
    </nav>
    <a class="btn btn-ghost" href="https://github.com/DevvGwardo/poteto-distilled" data-gh>GitHub ↗</a>
  </div>
</header>`;
}

function hero(entries, s, cfg) {
  // Three cards entering from the right, like a hand dealt.
  const picks = entries.filter((x) => x.verbatimPrompt).slice(0, 3);
  const cards = (picks.length ? picks : entries.slice(0, 3))
    .map(
      (x, i) => `<article class="hv-card" style="--i:${i}">
      <div class="hv-k">${esc(x.category)}</div>
      <div class="hv-t">${esc(x.title)}</div>
      <p class="hv-p">${esc((x.verbatimPrompt || x.expansion || x.summary).slice(0, 150))}</p>
      <footer>${esc(x.sources[0].author)} · ${esc(dateLong(x.sources[0].postedAt))}</footer>
    </article>`,
    )
    .join("");
  return `<section class="hero" id="top" data-enter>
  <div class="wrap hero-grid">
    <div class="hero-copy">
      <p class="eyebrow"><span class="dot"></span>Updated daily · ${esc(dateLong(s.lastUpdated))}</p>
      <h1>Every good prompt<br>${esc(cfg.target.display)} has<br>posted, <em>distilled.</em></h1>
      <p class="lede">A bot reads ${esc(cfg.target.display)}'s public posts each morning, keeps the ones that teach something about prompting coding agents, and turns each into an atomic prompt — in her own words where she gave them, always linked to the source.</p>
      <div class="hero-actions">
        <a class="btn btn-solid" href="#library">Read the library</a>
        <a class="btn btn-arrow" href="#master">Get the master prompt →</a>
      </div>
      <dl class="hero-facts">
        <div><dt>${s.entries}</dt><dd>sourced prompts</dd></div>
        <div><dt>${s.posts.toLocaleString("en-US")}</dt><dd>posts read</dd></div>
        <div><dt>1</dt><dd>master prompt</dd></div>
      </dl>
    </div>
    <div class="hero-stack" aria-hidden="true">${cards}</div>
  </div>
  <div class="wrap stats" data-enter>
    ${stat(s.posts, "public posts read", "")}
    ${stat(s.distilled, "kept for transferable advice", "")}
    ${stat(s.withVerbatim, "verbatim prompts", "")}
    ${stat(s.entries, "entries in the library", "accent")}
  </div>
</section>`;
}

const stat = (n, label, cls) => `<div class="stat ${cls}"><strong data-count="${n}">${n}</strong><span>${label}</span></div>`;

function ticker(principles) {
  const lines = (principles.principles || []).map((p) => p.title);
  if (!lines.length) return "";
  const row = `<span>${lines.map((l) => `${esc(l)} <i>✳</i>`).join(" ")}</span>`;
  return `<div class="ticker" aria-hidden="true">${row}${row}</div>`;
}

function masterSection(master, principles) {
  const cheat = master.cheatSheet
    .slice(0, 6)
    .map((c) => `<li><code>${esc(c.prompt.replace(/\s+/g, " ").trim())}</code></li>`)
    .join("");
  const pList = (principles.principles || [])
    .map((p) => `<li><strong>${esc(p.title)}.</strong> ${esc(p.text)}</li>`)
    .join("");
  return `<section class="section" id="master" data-enter>
  <div class="wrap">
    <div class="sec-head">
      <p class="eyebrow">The engram</p>
      <h2>The whole library, as one prompt.</h2>
      <p class="sec-lede">Compressed daily into principles, a session workflow and a cheat sheet. Paste it into any agent's system prompt, or drop <code>POTETO_SKILL.md</code> into Claude Code.</p>
    </div>
    <div class="master">
      <ul class="principles">${pList}</ul>
      <div class="code-frame" role="region" aria-label="Master prompt">
        <div class="code-bar"><span class="lights"><i></i><i></i><i></i></span><span class="path">master-prompt.md</span>
          <span class="code-actions">
            <a href="master-prompt.md" download>Download</a>
            <button class="copy" data-copy-target="#master-md">Copy</button>
          </span>
        </div>
        <pre id="master-md" tabindex="0"><code data-md="${escAttr(master.markdown)}">${esc(master.preview || "")}</code></pre>
      </div>
    </div>
    <aside class="cheat c-wide">
      <div class="cheat-head">
        <h3>Prompt cheat sheet · strongest verbatim lines</h3>
        <a class="btn btn-arrow" href="#library">All ${master.counts.entries} entries →</a>
      </div>
      <ol>${cheat}</ol>
    </aside>
  </div>
</section>`;
}

function library(entries, cats, byCat) {
  const filters = [`<button class="chip on" data-filter="all">All <span>${entries.length}</span></button>`]
    .concat(cats.map((c) => `<button class="chip" data-filter="${esc(c)}">${esc(c)} <span>${byCat[c]}</span></button>`))
    .join("");
  const cards = entries.map(cardGrid).join("\n");
  return `<section class="section" id="library" data-enter>
  <div class="wrap">
    <div class="sec-head">
      <p class="eyebrow">The library</p>
      <h2>${entries.length} prompts, each one sourced.</h2>
      <p class="sec-lede">Sorted by when she said it. Filter to a category, search for a word, copy what you need.</p>
    </div>
    <div class="lib-bar">
      <div class="chips" role="group" aria-label="Filter by category">${filters}</div>
      <label class="search"><span class="sr">Search the library</span><input type="search" placeholder="Search prompts, e.g. “property test”" data-search></label>
    </div>
    <div class="grid" data-grid>${cards}</div>
    <p class="empty" hidden>Nothing matches — try a broader search.</p>
  </div>
</section>`;
}

function cardGrid(x) {
  const s = x.sources[0];
  const prompt = x.verbatimPrompt || x.expansion || "";
  const kind = x.verbatimPrompt ? "verbatim" : "distilled";
  const hay = [x.title, x.summary, x.category, ...(x.tags || []), prompt].join(" ").toLowerCase().replace(/\s+/g, " ");
  const meta = [s.author, dateLong(s.postedAt), s.views ? fmtK(s.views) + " views" : ""].filter(Boolean).join(" · ");
  return `<article class="card" data-cat="${esc(x.category)}" data-text="${escAttr(hay)}">
  <header class="card-head">
    <span class="tag">${esc(x.category)}</span>
    <span class="kind kind-${kind}">${kind}</span>
  </header>
  <h3>${esc(x.title)}</h3>
  <p class="card-sum">${esc(x.summary)}</p>
  <blockquote class="prompt"><code>${esc(shorten(prompt, 320))}</code></blockquote>
  <footer class="card-foot">
    <a class="src" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer" style="min-height:32px;display:inline-flex;align-items:center">${esc(meta)} ↗</a>
    <button class="copy" data-copy="${escAttr(prompt)}">Copy</button>
    <button class="more" aria-expanded="false" data-more>Explain</button>
  </footer>
  <div class="card-insight" hidden>
    <p>${esc(x.insight)}</p>
    ${x.tags?.length ? `<ul class="taglist">${x.tags.map((t) => `<li>#${esc(t)}</li>`).join("")}</ul>` : ""}
  </div>
</article>`;
}

function methodSection(entries, principles) {
  const loop = principles.loop || [];
  const steps = loop
    .map(
      (l, i) => `<li>
      <span class="step-n">${String(i + 1).padStart(2, "0")}</span>
      <div><h3>${esc(l.title)}</h3><p>${esc(l.text)}</p>${l.source ? `<a href="${esc(l.source)}" target="_blank" rel="noopener">source ↗</a>` : ""}</div>
    </li>`,
    )
    .join("");
  return `<section class="section" id="how" data-enter>
  <div class="wrap">
    <div class="sec-head">
      <p class="eyebrow">How it runs</p>
      <h2>The loop, in four steps.</h2>
      <p class="sec-lede">The same daily pipeline, each step with its source post.</p>
    </div>
    <ol class="loop">${steps}</ol>
  </div>
</section>`;
}

function sourcesSection(entries, cfg) {
  const recent = entries.slice(0, 6);
  const rows = recent
    .map((x) => {
      const s = x.sources[0];
      return `<tr>
      <td class="src-date">${esc(dateLong(s.postedAt))}</td>
      <td class="src-text">${esc(shorten(s.text.replace(/\s+/g, " "), 140))}</td>
      <td class="src-out">${x.entriesCount ? "" : ""}<a href="#library">${esc(x.title)} ↓</a></td>
      <td><a href="${esc(s.url)}" target="_blank" rel="noopener">X ↗</a></td>
    </tr>`;
    })
    .join("");
  return `<section class="section section-sources" id="sources" data-enter>
  <div class="wrap">
    <div class="sec-head">
      <p class="eyebrow">Provenance</p>
      <h2>Latest posts → latest entries.</h2>
      <p class="sec-lede">The last few posts it read and what came out. Everything stays linked to the original.</p>
    </div>
    <table class="sources"><thead><tr><th>Posted</th><th>Post</th><th>Entry</th><th></th></tr></thead><tbody>${rows}</tbody></table>
  </div>
</section>`;
}

function footer(cfg, s, entries) {
  return `<footer class="footer">
  <div class="wrap footer-grid">
    <div>
      <div class="brand"><img src="assets/brand/mark.png" width="24" height="24" alt=""><span>${esc(cfg.brand.name)}</span></div>
      <p class="muted">An unofficial, automated reading of ${esc(cfg.target.display)}'s public posts on X. Not affiliated with or endorsed by the author. Quoted text is hers; the links point home.</p>
    </div>
    <ul class="footer-links">
      <li><a href="master-prompt.md">Master prompt</a></li>
      <li><a href="POTETO_SKILL.md">Skill (Claude Code)</a></li>
      <li><a href="prompts.json">prompts.json</a></li>
      <li><a href="llms.txt">llms.txt</a></li>
      <li><a href="https://github.com/DevvGwardo/poteto-distilled" data-gh>GitHub</a></li>
    </ul>
  </div>
  <div class="wrap footer-line muted">
    <span>Rebuilt ${esc(new Date(s.lastUpdated).toUTCString())}</span>
    <span>${s.posts} posts read · ${s.distilled} on topic · ${s.entries} entries</span>
    <span>MIT code · text © its author</span>
  </div>
</footer>`;
}

const shorten = (s = "", n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

// ---------------------------------------------------------------- styles

function css() {
  return readFileSync(path("assets/source/site.css"), "utf8");
}

function js() {
  return readFileSync(path("assets/source/site.js"), "utf8");
}
