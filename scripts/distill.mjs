// The "engram": ask a model, once per new post, to decide whether the post
// contains transferable generic-agent-style prompting advice, and if so turn it
// into one or more atomic prompt entries with a faithful, verbatim prompt.
import { modelJSON } from "./lib.mjs";

const SYSTEM = `You are the curator of a public prompt library called "poteto, distilled".
You receive public posts from @poteto (lauren, who builds Grok Bot / Grok Build at SpaceX AI).
Your job: distil only the posts that contain advice a developer could reuse when prompting coding or productivity AGENTS (Claude Code, Codex, Grok Bot, OpenCode, Cursor-style tools).

RELEVANCE — an entry must be justified by the post itself:
- RELEVANT: a concrete prompting technique, prompt phrasing, workflow loop, verification habit, delegation pattern, or definition of a named concept the author uses when prompting agents.
- NOT RELEVANT: product announcements, metrics, personal replies, hype, event promos, memes, or generic opinions with nothing a prompter could copy. When in doubt, abstain.
- Never turn an announcement or opinion into a "prompt" by inventing one. The idea and (where possible) the prompt must appear in the post.

FAITHFULNESS:
- Ground every entry in this post (body, quoted post, or media alt text). Use at most one small piece of knowledge the post clearly presumes and label it a "[distilled]" expansion.
- verbatimPrompt: use the author's words verbatim when the post gives one. If the post gives none, leave it null and set prompted=false.
- expansion: only when verbatimPrompt is null, propose ONE prompt in the author's spirit, prefixed "[distilled] ". It must not claim the author wrote it.

OUTPUT — strict JSON:
{"relevant": true|false,
 "reason": "<one short sentence>",
 "entries": [{
   "category": "phrasing"|"spec"|"exploration"|"verification"|"delegation"|"workflow"|"other",
   "title": "<3-7 words, specific>",
   "summary": "<one sentence a reader skims>",
   "insight": "<2-4 sentences that teach the idea: why it moves the needle, and when to use it>",
   "verbatimPrompt": "<the author's words, or null>",
   "expansion": "<[distilled] prompt, or null>",
   "prompted": true|false,
   "tags": ["<2-5 lowercase kebab tags>"]
 }]}
If not relevant: {"relevant": false, "reason": "...", "entries": []}`;

export async function distillPost(tweet, previous = []) {
  const mediaNotes = (tweet.media || [])
    .map((m, i) => (m.alt ? `media ${i + 1} alt text: ${m.alt}` : ""))
    .filter(Boolean)
    .join("\n");
  const user = [
    `Handle: ${tweet.author}`,
    `Posted: ${tweet.createdAt}`,
    `Post URL: ${tweet.url}`,
    "",
    "POST:",
    tweet.text,
    tweet.quoted ? `\nQUOTED POST (${tweet.quoted.author || "unknown"}):\n${tweet.quoted.text}` : "",
    mediaNotes ? `\n${mediaNotes}` : "",
    tweet.rendered?.text ? `\nTEXT RENDERED FROM THE POST'S SCREENSHOT(S):\n${tweet.rendered.text}` : "",
    previous.length
      ? `\nALREADY IN THE LIBRARY (do not duplicate these claims):\n` + previous.map((p) => `- ${p.title}: ${p.summary}`).join("\n")
      : "",
    "",
    'Return the JSON object only.',
  ]
    .filter(Boolean)
    .join("\n");
  const out = await modelJSON(SYSTEM, user);
  if (!out.relevant || !Array.isArray(out.entries)) return { relevant: false, reason: out.reason || "abstained", entries: [] };
  const verbatimSource = [tweet.text, tweet.quoted?.text, tweet.rendered?.text, mediaNotes].filter(Boolean).join("\n");
  const entries = out.entries
    .filter((e) => e && e.title && e.insight && (e.verbatimPrompt || e.expansion))
    .map((e) => {
      const verbatimPrompt = findVerbatim(e.verbatimPrompt, verbatimSource);
      return {
        ...e,
        category: normalizeCategory(e.category),
        verbatimPrompt,
        prompted: !!verbatimPrompt,
        tags: Array.isArray(e.tags) ? e.tags : [],
      };
    });
  if (!entries.length) return { relevant: false, reason: "relevant but no prompt-bearing entry", entries: [] };
  return { relevant: true, reason: out.reason || "", entries };
}

const CATS = ["phrasing", "spec", "exploration", "verification", "delegation", "workflow", "other"];
const CAT_ALIASES = [
  [/verif|test|debug|eval|proof/i, "verification"],
  [/delegat|multi|sub-?agent|model|parallel|orchestrat|routing/i, "delegation"],
  [/explor|understand|read|context|comprehension|learn/i, "exploration"],
  [/spec|plan|architect|design|structure|requirement/i, "spec"],
  [/workflow|loop|process|habit|routine|automat/i, "workflow"],
  [/phras|word|prompt|wording|tone/i, "phrasing"],
];
export const normalizeCategory = (c = "") =>
  CATS.includes(String(c).toLowerCase()) ? String(c).toLowerCase() : CAT_ALIASES.find(([re]) => re.test(c))?.[1] || "other";

// Keep the author's words only if they really appear in the post — otherwise
// treat the field as empty rather than mislabel a model invention as verbatim.
export function findVerbatim(candidate, source) {
  if (!candidate) return null;
  const norm = (s) => s.toLowerCase().replace(/[“”"'’`*_#•\-–—]/g, " ").replace(/\s+/g, " ").trim();
  const c = norm(candidate);
  const src = norm(source);
  if (c.length < 8) return null;
  if (src.includes(c)) return candidate.trim();
  // Allow a quote whose words are >80% a contiguous run of the source words.
  const words = c.split(" ");
  const srcWords = new Set(src.split(" "));
  const hit = words.filter((w) => srcWords.has(w)).length / words.length;
  return hit >= 0.8 ? candidate.trim() : null;
}
