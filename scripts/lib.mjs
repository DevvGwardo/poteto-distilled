// Shared utilities: config, files, text normalization, HTTP and the model providers.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const path = (...p) => join(ROOT, ...p);
export const log = (...a) => console.error(`[${new Date().toISOString().slice(11, 19)}]`, ...a);

export function readJSON(p, fallback) {
  try {
    return JSON.parse(readFileSync(typeof p === "string" && !/^[A-Za-z]:|^\//.test(p) ? path(p) : p, "utf8"));
  } catch {
    return fallback;
  }
}

export function writeJSON(p, v) {
  const abs = /^[A-Za-z]:|^\//.test(p) ? p : path(p);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, JSON.stringify(v, null, 2) + "\n");
}

export const exists = (...p) => existsSync(path(...p));
export const readConfig = () => readJSON("config.json", {});
export const loadState = () => readJSON("data/state/state.json", { processed: {}, scanned: {} });
export const saveState = (s) => {
  s.processed = sortKeys(s.processed);
  s.scanned = sortKeys(s.scanned);
  writeJSON("data/state/state.json", s);
};
const sortKeys = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => (BigInt(a[0]) < BigInt(b[0]) ? -1 : 1)));

// ---------- text ----------
// Decode a handful of HTML entities X uses in tweet text.
export function decodeEntities(s = "") {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&mdash;/g, "—")
    .replace(/&nbsp;/g, " ");
}

// Display text = raw text minus t.co links minus trailing media links.
export function cleanTweetText(raw = "") {
  return decodeEntities(raw)
    .replace(/https:\/\/t\.co\/\w+/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Two tweets are "the same claim" if they share most of their normalized words.
export function contentKey(text = "") {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2);
  const uniq = [...new Set(words)].sort();
  return uniq.join(" ");
}

export function similarity(a, b) {
  const A = new Set(a.split(" "));
  const B = new Set(b.split(" "));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / Math.min(A.size, B.size);
}

export function isReplyShape(text = "") {
  return /^@[A-Za-z0-9_]{1,15}\b/.test(text.trim());
}

export function slugify(s, max = 48) {
  return s
    .toLowerCase()
    .replace(/[‘’']/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/g, "");
}

// Extract markdown links and bare urls so the normalizer can tell generic links
// (legit, e.g. the source post) from invented ones.
export function urlsIn(s = "") {
  return [...s.matchAll(/\((https?:\/\/[^)\s]+)\)|(?<!\]\()(https?:\/\/[^\s)]+)/g)].map((m) => (m[1] || m[2]).replace(/[.,;]+$/, ""));
}

// ---------- http ----------
export async function fetchWithRetry(url, { tries = 3, timeoutMs = 25000, ...init } = {}) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        ...init,
        signal: ac.signal,
        headers: { "user-agent": "Mozilla/5.0 (compatible; poteto-distilled/1.0)", ...(init.headers || {}) },
      });
      if (res.status === 404) return res;
      if (res.status >= 500 || res.status === 429) throw new Error(`HTTP ${res.status}`);
      return res;
    } catch (e) {
      lastErr = e;
      await sleep(600 * (i + 1) + Math.random() * 400);
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      try {
        out[k] = await fn(items[k], k);
      } catch (e) {
        out[k] = { error: e.message };
      }
    }
  });
  await Promise.all(workers);
  return out;
}

// ---------- models ----------
// Providers return plain text. They must be selective: null when the item isn't
// prompt material, JSON when it is. We parse defensively.

function extractJSON(text) {
  if (!text) return null;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch {
    return null;
  }
}

export function parseOpenAICompatibleResponse(raw, { status = 200, contentType = "" } = {}) {
  let j;
  try {
    j = JSON.parse(raw);
  } catch {
    const snippet = String(raw || "").replace(/\s+/g, " ").trim().slice(0, 200);
    throw new Error(`model returned invalid JSON (HTTP ${status}${contentType ? `, ${contentType}` : ""}): ${snippet || "<empty>"}`);
  }
  const content = j?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new Error(`model returned empty completion (HTTP ${status})`);
  }
  return content;
}

export function isProviderError(err) {
  const msg = String(err?.message || err || "");
  return /limit|quota|exhaust|\b(401|403|404|429|5\d\d)\b|no model provider|missing DISTILL_MODEL|model returned (?:invalid JSON|non-JSON)|model returned empty completion|timed out|fetch failed|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|Unexpected token/i.test(msg);
}

async function callOpenAICompatible({ baseURL, apiKey, model, system, user, maxTokens = 4000, temperature = 0.2 }) {
  if (!model) throw new Error("missing DISTILL_MODEL for openai-compatible provider");
  const res = await fetchWithRetry(`${baseURL.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      temperature,
      max_tokens: maxTokens,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
    timeoutMs: 180000,
  });
  const raw = await res.text();
  if (!res.ok) throw new Error(`model HTTP ${res.status}: ${raw.slice(0, 300)}`);
  return parseOpenAICompatibleResponse(raw, {
    status: res.status,
    contentType: res.headers?.get?.("content-type") || "",
  });
}

function run(cmd, args, { input, timeoutMs = 240000 } = {}) {
  return new Promise((resolve, reject) => {
    // Only batch files need a shell on Windows; a real .exe resolves through PATH.
    const shell = process.platform === "win32" && /\.(cmd|bat)$/i.test(cmd);
    const p = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"], shell, env: process.env });
    let out = "",
      err = "";
    const timer = setTimeout(() => {
      p.kill();
      reject(new Error(`${cmd} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    p.on("close", (code) => {
      clearTimeout(timer);
      // CLI tools routinely log to stderr; trust output/stdout or a result event
      // over the exit code (Windows shells can report odd codes here).
      if (!out.trim()) return reject(new Error(`${cmd} exited ${code} with no output: ${err.slice(-400)}`));
      resolve(out);
    });
    if (input) p.stdin.on("error", () => {}), p.stdin.write(input);
    p.stdin.end();
  });
}

// agy (Google "Agent Y") print mode with stream-json in/out, so the big prompt
// travels over stdin instead of the command line.
async function callAgy({ model, system, user }) {
  const message = { event: "user", message: { role: "user", content: [{ type: "text", text: `${system}\n\n---\n\n${user}` }] } };
  const out = await run(
    "agy",
    ["--input-format", "stream-json", "--output-format", "stream-json", "--model", model, "--disable-slash-commands", "--dangerously-skip-permissions"],
    { input: JSON.stringify(message) + "\n", timeoutMs: 120000 },
  );
  for (const line of out.trim().split("\n")) {
    let j;
    try {
      j = JSON.parse(line);
    } catch {
      continue;
    }
    if (j.event === "result") {
      if (j.result?.status !== "SUCCESS") throw new Error(`agy ${j.result?.status}: ${j.result?.error || ""}`);
      return j.result.response || "";
    }
  }
  throw new Error("agy produced no result event");
}

function pickProvider(env = process.env) {
  const forced = (env.DISTILL_PROVIDER || "").toLowerCase();
  const candidates = [
    {
      name: "openrouter",
      ready: !!env.OPENROUTER_API_KEY,
      call: (a) =>
        callOpenAICompatible({
          baseURL: "https://openrouter.ai/api/v1",
          apiKey: env.OPENROUTER_API_KEY,
          model: env.DISTILL_MODEL || "deepseek/deepseek-chat",
          ...a,
        }),
    },
    {
      name: "openai-compatible",
      ready: !!env.DISTILL_BASE_URL,
      call: (a) =>
        callOpenAICompatible({
          baseURL: env.DISTILL_BASE_URL,
          apiKey: env.DISTILL_API_KEY || "none",
          model: env.DISTILL_MODEL,
          ...a,
        }),
    },
    { name: "agy", ready: !!env.AGY_BIN || isOnPath("agy"), call: (a) => callAgy({ model: env.AGY_MODEL || "gemini-4-neon-low", ...a }) },
  ];
  if (forced) {
    const c = candidates.find((x) => x.name === forced);
    if (!c) throw new Error(`unknown DISTILL_PROVIDER ${forced}`);
    return c.ready ? c : null;
  }
  return candidates.find((c) => c.ready) || null;
}

function isOnPath(bin) {
  try {
    const paths = (process.env.PATH || "").split(process.platform === "win32" ? ";" : ":");
    const exts = process.platform === "win32" ? [".exe", ".cmd", ".bat", ""] : [""];
    return paths.some((p) => existsSync(join(p, bin)) || exts.some((e) => existsSync(join(p, bin + e))));
  } catch {
    return false;
  }
}

let provider;
export function getProvider() {
  if (provider !== undefined) return provider;
  provider = pickProvider();
  return provider;
}

export const PROVIDERS = { extractJSON };

// Ask the model for JSON; retry once if it comes back unparseable.
export async function modelJSON(system, user, { tries = 2 } = {}) {
  const p = getProvider();
  if (!p) throw new Error("no model provider configured (OPENROUTER_API_KEY, DISTILL_BASE_URL, or agy on PATH)");
  let lastText = "";
  for (let i = 0; i < tries; i++) {
    lastText = await p.call({ system, user });
    const j = extractJSON(lastText);
    if (j) return j;
    log(`  ${p.name}: unparseable response, retrying`);
  }
  throw new Error(`model returned non-JSON: ${lastText.slice(0, 200)}`);
}

export { tmpdir };
