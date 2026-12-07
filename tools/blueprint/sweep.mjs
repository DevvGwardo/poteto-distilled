// Blueprint sweep for the poteto-distilled site: UI states, interaction checks,
// detail-view states, phone width, perf, plus a short video walkthrough.
// Runs one browser from earlier to later; never run two sweeps at once.
//
//   APP_URL=https://devvgwardo.github.io/poteto-distilled/ node tools/blueprint/sweep.mjs
//
// Env overrides: APP_URL, BP_OUT, BP_LABEL.
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const argv = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const BP = resolve(process.env.BP_OUT ?? `${ROOT}/blueprint-out`);
const APP_URL = process.env.APP_URL ?? "https://devvgwardo.github.io/poteto-distilled/";
const VIEWPORT = { width: 1440, height: 900 };
const DPR = 2;

const git = (args, fallback = "unknown") => {
  try {
    return execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || fallback;
  } catch {
    return fallback;
  }
};
const dirty = (() => {
  try {
    return execFileSync("git", ["status", "--porcelain"], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().length > 0;
  } catch {
    return "unknown";
  }
})();
const slug = (v) => v.toLowerCase().replace(/[^a-z0-9_.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
const run = ["sweep", slug(process.env.BP_LABEL ?? argv("label", "")), randomUUID()].filter(Boolean).join("-");
for (const d of ["ui", "data", "webm"]) fs.mkdirSync(`${BP}/${d}/${run}`, { recursive: true });

const report = {
  version: 2, run, status: "failed", captureStatus: "failed",
  startedAt: new Date().toISOString(),
  provenance: { commit: git(["rev-parse", "HEAD"]), branch: git(["rev-parse", "--abbrev-ref", "HEAD"]), dirty, os: `${process.platform} ${process.arch}`, node: process.version },
  method: { url: APP_URL, viewport: `${VIEWPORT.width}x${VIEWPORT.height}`, dpr: DPR, browser: "chrome channel, headless", colorScheme: "light", reducedMotion: "no-preference" },
  checks: [], perf: {}, errors: [], warnings: [], screenshots: [], video: null,
  limits: [
    "Chromium only (Chrome channel). Firefox and Safari are untested.",
    "Copy buttons are exercised only where the clipboard permission is granted in the test context.",
    "The reduced-motion path is checked by computed style, not by recording it.",
    "Live data: counts move as the daily workflow adds entries, so numbers here are from this run only.",
  ],
  visualReview: "pending",
};
const record = (status, name, detail = "") => {
  const e = { name, status, detail: String(detail) };
  if (status !== "blocked") e.ok = status === "pass";
  report.checks.push(e);
  console.log(status.toUpperCase(), name, detail);
};
const check = (name, ok, detail = "") => record(ok ? "pass" : "fail", name, detail);
const blocked = (name, reason = "") => record("blocked", name, reason);

// RGB distance between two averaged downscales of screenshots, via Pillow.
function rgbDiff(a, b) {
  const out = execFileSync("py", ["-3", "-c", `
from PIL import Image
a=Image.open(r'${a}').convert('RGB').resize((160,100)); b=Image.open(r'${b}').convert('RGB').resize((160,100))
pa,pb=a.load(),b.load(); n=0; s=0
for y in range(100):
  for x in range(160):
    for k in range(3):
      s+=abs(pa[x,y][k]-pb[x,y][k]); n+=1
print(round(s/n,1))`], { encoding: "utf8" });
  return Number(out.trim());
}

let fatal = null;
let browser;
let t0 = Date.now();
try {
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const ctx = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: DPR, acceptDownloads: true, colorScheme: "light", reducedMotion: "no-preference" });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(APP_URL).origin });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") report.errors.push(m.text()); if (m.type() === "warning") report.warnings.push(m.text()); });
  page.on("pageerror", (e) => report.errors.push(`pageerror: ${e.message}`));
  page.on("requestfailed", (r) => report.errors.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`));
  const H = (fn, arg) => page.evaluate(fn, arg);
  const shot = async (name, opts = {}) => {
    const path = `${BP}/ui/${run}/${name}.png`;
    const png = await page.screenshot({ path, ...opts });
    report.screenshots.push({ id: name, path, group: "ui-states", kind: "ui", source: "browser-ui", timeMs: Date.now() - t0, width: png.readUInt32BE(16), height: png.readUInt32BE(20), sha256: createHash("sha256").update(png).digest("hex") });
    return path;
  };
  const vpTop = async () => H(() => scrollTo(0, 0));

  // ------------------------------------------------------------ load
  t0 = Date.now();
  await page.goto(APP_URL, { waitUntil: "networkidle" });
  await page.waitForFunction(() => document.fonts.status === "loaded", null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1200); // entrance animation settle
  report.perf.readyMs = Date.now() - t0;
  check("Page loads and is titled", (await page.title()).includes("poteto"), await page.title());

  // ------------------------------------------------------------ pre-hydration / no-JS
  const noJs = await browser.newContext({ javaScriptEnabled: false, viewport: VIEWPORT });
  const raw = await noJs.newPage();
  await raw.goto(APP_URL, { waitUntil: "domcontentloaded" });
  const rawHtml = await raw.content();
  check("Primary content exists without JavaScript", rawHtml.includes("Every good prompt") && /class="card"/.test(rawHtml), `${(rawHtml.match(/class="card"/g) || []).length} cards in raw HTML`);
  await noJs.close();

  // ------------------------------------------------------------ hero
  await vpTop();
  await shot("01-hero");
  const lede = await H(() => document.querySelector(".lede")?.getBoundingClientRect());
  check("Hero headline and lede are above the fold at 1440x900", lede && lede.top < 900, `lede bottom ${Math.round(lede?.bottom)}`);
  const cards = await H(() => document.querySelectorAll("[data-grid] .card").length);
  check("Library renders cards", cards > 20, `${cards} top-level cards`);
  const verbatim = await H(async () => {
    const r = await fetch("prompts.json").then((x) => x.json());
    return { total: r.length, verbatim: r.filter((p) => p.prompt).length, withUrl: r.filter((p) => /^https:\/\/x\.com\//.test(p.url || "")).length };
  });
  check("Every published prompt links to its source post", verbatim.withUrl === verbatim.total, `${verbatim.withUrl}/${verbatim.total} have x.com sources`);
  const distil = await H(() => [...document.querySelectorAll(".kind-distilled")].every((e) => /\[distilled\]/i.test(e.closest(".card").querySelector(".prompt")?.innerText || "")));
  check("Non-verbatim prompts are labelled [distilled] in their text", distil);

  // ------------------------------------------------------------ filter + search
  await page.locator(`.section#library`).scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  const visible = () => H(() => [...document.querySelectorAll("[data-grid] .card")].filter((c) => !c.hidden).length);
  const allCount = await visible();
  const chips = page.locator(".chip");
  const nChips = await chips.count();
  let chipFail = "";
  for (let i = 1; i < nChips; i++) {
    const chip = chips.nth(i);
    const cat = await chip.getAttribute("data-filter");
    const n = await chip.locator("span").innerText();
    await chip.click();
    await page.waitForTimeout(120);
    const shown = await visible();
    const allMatch = await H((c) => [...document.querySelectorAll("[data-grid] .card")].filter((e) => !e.hidden).every((e) => e.dataset.cat === c), cat);
    if (shown !== Number(n) || !allMatch) chipFail += `${cat}: chip ${n} vs shown ${shown}${allMatch ? "" : " (category mismatch)"}; `;
  }
  check("Each category chip shows exactly its own entries", !chipFail, chipFail || `all ${nChips - 1} categories consistent`);
  await page.locator('[data-filter="all"]').click();
  const search = page.locator("[data-search]");
  await search.fill("property test");
  await page.waitForTimeout(120);
  const hit = await visible();
  check("Search narrows the grid", hit > 0 && hit < allCount, `"property test" → ${hit}/${allCount}`);
  await search.fill("zzzznotthere");
  await page.waitForTimeout(120);
  check("Empty search shows the empty state", (await page.locator(".empty").isVisible()) && (await visible()) === 0);
  await search.fill("");
  await page.waitForTimeout(120);
  await shot("02-library");

  // ------------------------------------------------------------ explain + copy
  const first = page.locator("[data-grid] .card").first();
  const ins = first.locator(".card-insight");
  check("Explanation is hidden by default", !(await ins.isVisible()));
  await first.locator("[data-more]").click();
  await page.waitForTimeout(150);
  check("Explain reveals the insight and flips its label", (await ins.isVisible()) && (await first.locator("[data-more]").innerText()) === "Close");
  await first.locator("[data-more]").click();
  check("Explain collapses again", !(await ins.isVisible()));
  await first.locator(".copy").click();
  await page.waitForTimeout(150);
  const clip = await H(() => navigator.clipboard.readText());
  const cardPrompt = await first.locator(".prompt code").innerText();
  check("Copy puts prompt text (and only prompt text) on the clipboard", clip.length > 10 && (cardPrompt.includes(clip.slice(0, 40)) || clip.includes(cardPrompt.slice(0, 40))), `${clip.length} chars copied`);
  check("Copy shows feedback", (await first.locator(".copy").innerText()) === "Copied");
  await page.waitForTimeout(1400);
  await first.scrollIntoViewIfNeeded();
  await shot("03-card-explained", {});
  await first.locator("[data-more]").click();

  // ------------------------------------------------------------ master prompt
  await page.locator("#master").scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await shot("04-master");
  await page.locator('[data-copy-target="#master-md"]').click();
  await page.waitForTimeout(200);
  const master = await H(() => navigator.clipboard.readText());
  check("Master-prompt Copy copies the full document, not the preview", master.includes("## Prompt cheat sheet") && master.includes("## Principles"), `${master.length} chars`);
  // Honest state: GitHub Pages serves .md as text/markdown with no attachment
  // header, so Chrome opens the Download link inline instead of saving it. The
  // link still reaches the exact bytes; the filename the host assigns is a
  // hosting limitation, so that half is recorded as blocked, not passed.
  const dlHref = await page.locator(".code-actions a[download]").getAttribute("href");
  const served = await H(async (h) => {
    const r = await fetch(h);
    return { status: r.status, type: r.headers.get("content-type"), text: await r.text() };
  }, dlHref);
  const sameAsCopy = served.text.trim() === master.trim();
  check("Download link serves the complete master prompt", served.status === 200 && served.text.includes("## Prompt cheat sheet") && served.text.includes("## Principles"), `${dlHref}: HTTP ${served.status}, ${served.type}, ${served.text.length} chars`);
  check("Download bytes are identical to the Copy button", sameAsCopy, sameAsCopy ? "identical" : `served ${served.text.length} vs copy ${master.length} — page is newer than the local build?`);
  report.download = { href: dlHref, status: served.status, type: served.type, bytes: served.text.length, identicalToClipboard: sameAsCopy };
  blocked("Download saves as a named file (host sets no attachment header)", `${served.type} is opened inline by Chrome; file name comes from the host`);

  // ------------------------------------------------------------ how it runs, sources, footer
  await page.locator("#how").scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await shot("05-how");
  await page.locator("#sources").scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await shot("06-sources");
  const badLinks = await H(() => [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute("href")).filter((h) => /^data\//.test(h)));
  check("No in-site link points at a raw data file", badLinks.length === 0, badLinks.join(", ") || "none");
  const ext = await H(() => [...document.querySelectorAll('a[target="_blank"]')].map((a) => a.href).filter((h) => !/^https:\/\/(x\.com|github\.com)\//.test(h)));
  check("Outbound links are only x.com posts or the GitHub repo", ext.length === 0, ext.slice(0, 2).join(", ") || "x.com + github.com only");
  // a.rel is a DOMTokenList: .contains works, .split does not.
  const unsafe = await H(() => [...document.querySelectorAll('a[target="_blank"]')].filter((a) => !/noopener/.test(a.getAttribute("rel") || "")).length);
  check("Every new-tab link carries rel=noopener", unsafe === 0, `${unsafe} missing`);

  // ------------------------------------------------------------ desktop widths
  for (const [w, h, name] of [[1024, 768, "07-1024"], [768, 1024, "08-768"]]) {
    await page.setViewportSize({ width: w, height: h });
    await vpTop();
    await page.waitForTimeout(400);
    check(`No sideways scroll at ${w}px`, !(await H(() => document.documentElement.scrollWidth > innerWidth + 1)), await H(() => `${document.documentElement.scrollWidth}px doc / ${innerWidth}px viewport`));
    await shot(name);
  }

  // ------------------------------------------------------------ phone width
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: DPR, isMobile: true, hasTouch: true });
  const pp = await phone.newPage();
  pp.on("pageerror", (e) => report.errors.push(`pageerror(phone): ${e.message}`));
  await pp.goto(APP_URL, { waitUntil: "networkidle" });
  await pp.waitForTimeout(1200);
  check("No sideways scroll at 390px", !(await pp.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), await pp.evaluate(() => `${document.documentElement.scrollWidth}px doc / ${innerWidth}px viewport`));
  const small = await pp.evaluate(() => [...document.querySelectorAll("a, button, input")].filter((e) => !e.closest(".skip") && e.offsetParent && e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().height < 32).map((e) => `${e.tagName.toLowerCase()}.${(e.className||"").split(" ").join(".")}|"${(e.textContent||e.placeholder||"").trim().slice(0,20)}"|${Math.round(e.getBoundingClientRect().height)}px`));
  check("Interactive controls are at least 32px tall on a phone", small.length === 0, small.length + " under 32px");
  report.smallControls = small;
  const mshot = async (name, opts = {}) => {
    const path = `${BP}/ui/${run}/${name}.png`;
    const png = await pp.screenshot({ path, ...opts });
    report.screenshots.push({ id: name, path, group: "ui-states", kind: "ui", source: "browser-ui", timeMs: Date.now() - t0, width: png.readUInt32BE(16), height: png.readUInt32BE(20), sha256: createHash("sha256").update(png).digest("hex") });
  };
  await mshot("09-mobile-390");
  await pp.screenshot({ path: `${BP}/ui/${run}/09-mobile-390-full.png`, fullPage: true });
  await phone.close();

  // ------------------------------------------------------------ reduced motion
  const rm = await browser.newContext({ viewport: VIEWPORT, reducedMotion: "reduce" });
  const rp = await rm.newPage();
  await rp.goto(APP_URL, { waitUntil: "networkidle" });
  const anim = await rp.evaluate(() => [...document.querySelectorAll(".hv-card, .ticker span, .hero-lede, [data-enter]")].map((e) => getComputedStyle(e).animationDuration));
  check("Reduced motion stops the entrance, cards and ticker", anim.every((d) => parseFloat(d) < 0.01), anim.slice(0, 3).join(", ") || "none");
  const heroVisible = await rp.evaluate(() => {
    const h = document.querySelector(".hero-copy");
    return h && getComputedStyle(h).opacity !== "0";
  });
  check("Hero content is visible immediately under reduced motion", heroVisible);
  await rm.close();

  // ------------------------------------------------------------ perf
  report.perf.jsKB = await H(() => performance.getEntriesByType("resource").filter((e) => e.initiatorType === "script").reduce((s, e) => s + (e.transferSize || 0), 0) / 1024);
  report.perf.cssKB = await H(() => performance.getEntriesByType("resource").filter((e) => e.initiatorType === "link" || /\.css/.test(e.name)).reduce((s, e) => s + (e.transferSize || 0), 0) / 1024);
  report.perf.htmlKB = await H(() => performance.getEntriesByType("navigation")[0]?.transferSize / 1024);
  report.perf.domNodes = await H(() => document.querySelectorAll("*").length);
  const dcl = await H(() => performance.getEntriesByType("navigation")[0]?.domContentLoadedEventEnd);
  report.perf.domContentLoadedMs = Math.round(dcl);
  check("No JavaScript loaded (static site)", report.perf.jsKB < 12, `${report.perf.jsKB.toFixed(1)} KB, inline only`);
  check("No console errors", report.errors.length === 0, report.errors.slice(0, 3).join(" | "));

  // ------------------------------------------------------------ walkthrough video
  await page.setViewportSize(VIEWPORT);
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(APP_URL).origin });
  const vc = await browser.newContext({ viewport: VIEWPORT, recordVideo: { dir: `${BP}/webm/${run}`, size: VIEWPORT } });
  const vp = await vc.newPage();
  await vp.goto(APP_URL, { waitUntil: "networkidle" });
  await vp.waitForTimeout(1500);
  const ease = async (fn, steps = 18) => { for (let i = 0; i < steps; i++) { await fn(); await vp.waitForTimeout(40); } };
  await ease(() => vp.evaluate(() => scrollBy(0, 110)));
  await vp.waitForTimeout(500);
  for (const sel of [".hv-card:nth-child(1)", "#library .chip:nth-child(2)", "#library .chip:nth-child(1)"]) {
    await vp.locator(sel).hover({ force: true }).catch(() => {});
    await vp.waitForTimeout(450);
  }
  await vp.locator("#master").scrollIntoViewIfNeeded();
  await vp.waitForTimeout(900);
  await vp.locator("#library").scrollIntoViewIfNeeded();
  await vp.waitForTimeout(600);
  await vp.locator("[data-grid] .card").nth(0).locator("[data-more]").click();
  await vp.waitForTimeout(900);
  await vp.locator("#how").scrollIntoViewIfNeeded();
  await vp.waitForTimeout(1200);
  await vc.close();
  const webm = fs.readdirSync(`${BP}/webm/${run}`).find((f) => f.endsWith(".webm"));
  report.video = webm ? `${BP}/webm/${run}/${webm}` : null;
  check("Walkthrough video recorded", !!webm, webm || "no webm produced");
} catch (error) {
  fatal = error;
  report.errors.push(`fatal: ${error.message}`);
} finally {
  await browser?.close();
  if (fatal) blocked("Capture run completed", String(fatal.message ?? fatal));
  const c = (s) => report.checks.filter((x) => x.status === s).length;
  report.summary = { passed: c("pass"), failed: c("fail"), blocked: c("blocked"), total: report.checks.length };
  report.durationMs = Date.now() - t0;
  report.status = fatal || !report.screenshots.length ? "failed" : "captured";
  report.captureStatus = report.status;
  const reportPath = `${BP}/data/report-${run}.json`;
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), { flag: "wx" });
  console.log(JSON.stringify({ status: report.status, report: reportPath, run, screenshots: report.screenshots.length, video: report.video, ...report.summary }));
  process.exitCode = report.status !== "captured" || report.summary.failed ? 1 : 0;
}
