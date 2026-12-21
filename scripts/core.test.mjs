import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanTweetText, contentKey, similarity, isReplyShape, parseOpenAICompatibleResponse, isProviderError } from "./lib.mjs";
import { findVerbatim, normalizeCategory } from "./distill.mjs";
import { shouldKeep } from "./scan.mjs";
import { normalizeTweet } from "./x.mjs";
import { dedupe } from "./dedupe.mjs";
import { buildMaster } from "./master.mjs";

test("cleanTweetText strips t.co links and decodes entities", () => {
  assert.equal(cleanTweetText("a &amp; b https://t.co/xYz1"), "a & b");
  assert.equal(cleanTweetText("less &lt; more\n\n\n\nend"), "less < more\n\nend");
});

test("reply shape and keep rules", () => {
  assert.ok(isReplyShape("@someone thanks!"));
  const tweet = (over = {}) => ({ author: "@poteto", text: "ask for deletion not addition, every time you prompt", isRetweet: false, ...over });
  assert.ok(shouldKeep(tweet(), { handle: "poteto", minChars: 20 }));
  assert.ok(!shouldKeep(tweet({ author: "@other" }), { handle: "poteto", minChars: 20 }));
  assert.ok(!shouldKeep(tweet({ text: "@x hi" }), { handle: "poteto", minChars: 5 }), "reply");
  assert.ok(!shouldKeep(tweet({ text: "short" }), { handle: "poteto", minChars: 20 }));
  assert.ok(!shouldKeep(tweet({ isRetweet: true }), { handle: "poteto", minChars: 20 }));
});

test("verbatim is only accepted when the words are really in the post", () => {
  const post = "your prompts should feel a little delusional\n• make this 100x faster";
  assert.equal(findVerbatim("make this 100x faster", post), "make this 100x faster");
  assert.equal(findVerbatim("refactor the module using dependency injection", post), null);
  assert.equal(findVerbatim("", post), null);
});

test("categories normalise to the fixed vocabulary", () => {
  assert.equal(normalizeCategory("Verification & Testing"), "verification");
  assert.equal(normalizeCategory("multi-agent"), "delegation");
  assert.equal(normalizeCategory("phrasing"), "phrasing");
  assert.equal(normalizeCategory("Something Else"), "other");
});

test("syndication JSON normalises to the tweet shape", () => {
  const t = normalizeTweet({
    __typename: "Tweet",
    id_str: "123",
    text: "hello https://t.co/abc",
    created_at: "2026-11-01T00:00:00.000Z",
    user: { screen_name: "poteto", name: "lauren" },
    favorite_count: 5,
    mediaDetails: [{ type: "photo", media_url_https: "https://pbs.twimg.com/media/X.jpg", original_info: { width: 10, height: 20 } }],
    quoted_tweet: { text: "quoted", user: { screen_name: "q" } },
  });
  assert.equal(t.url, "https://x.com/poteto/status/123");
  assert.equal(t.text, "hello");
  assert.equal(t.media[0].url, "https://pbs.twimg.com/media/X?format=jpg&name=large");
  assert.deepEqual(t.quoted, { text: "quoted", author: "@q" });
});

test("dedupe folds identical advice, keeps distinct entries", () => {
  const e = (id, prompt, views, url, day) => ({
    id,
    verbatimPrompt: prompt,
    expansion: null,
    insight: "same words here about prompting",
    title: id,
    summary: "s",
    category: "phrasing",
    sources: [{ url, postedAt: day, views }],
  });
  const { entries, dropped } = dedupe([e("a", "make this 100x faster now", 10, "u1", "2026-01-01"), e("b", "make this 100x faster now", 900, "u2", "2026-01-02"), e("c", "delete half the codebase", 5, "u3", "2026-01-03")]);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].id, "b", "highest reach survives");
  assert.equal(dropped.length, 1);
});

test("master prompt builds with principles and cheat sheet", () => {
  const entries = [
    { id: "x", title: "T", summary: "S", insight: "I", category: "phrasing", verbatimPrompt: "do the thing", tags: [], sources: [{ url: "https://x.com/poteto/status/1", postedAt: "2026-01-01T00:00:00Z", views: 3 }] },
  ];
  const m = buildMaster(entries, { principles: { principles: [{ title: "P", text: "t", entries: ["x"] }] }, target: { handle: "poteto", display: "@poteto", url: "https://x.com/poteto" }, updatedAt: "2026-02-02" });
  assert.match(m.markdown, /## Principles/);
  assert.match(m.markdown, /do the thing/);
  assert.match(m.markdown, /2026-01-01 and 2026-01-01/);
  assert.equal(m.counts.entries, 1);
});

test("similarity is symmetric and bounded", () => {
  const a = contentKey("make this 100x faster"),
    b = contentKey("make this much faster now");
  assert.ok(similarity(a, b) > 0.4 && similarity(a, b) <= 1);
  assert.equal(similarity(a, a), 1);
});

test("parseOpenAICompatibleResponse handles valid JSON and plain-text OK responses", () => {
  const ok = JSON.stringify({ choices: [{ message: { content: '{"relevant":false}' } }] });
  assert.equal(parseOpenAICompatibleResponse(ok, { status: 200, contentType: "application/json" }), '{"relevant":false}');
  assert.throws(
    () => parseOpenAICompatibleResponse("OK\r\n", { status: 200, contentType: "text/plain" }),
    /model returned invalid JSON \(HTTP 200, text\/plain\): OK/,
  );
  assert.throws(
    () => parseOpenAICompatibleResponse(JSON.stringify({ choices: [] }), { status: 200 }),
    /model returned empty completion/,
  );
});

test("isProviderError classifies endpoint and invalid-JSON failures as provider errors", () => {
  assert.ok(isProviderError(new Error('model returned invalid JSON (HTTP 200, text/plain): OK')));
  assert.ok(isProviderError(new Error('error x4: Unexpected token \'O\', "OK\r\n" is not valid JSON')));
  assert.ok(isProviderError(new Error("model HTTP 401: Unauthorized")));
  assert.ok(isProviderError(new Error("model HTTP 429: Rate limit exceeded")));
  assert.ok(isProviderError(new Error("missing DISTILL_MODEL for openai-compatible provider")));
  assert.ok(isProviderError(new Error("fetch failed")));
  assert.ok(!isProviderError(new Error("entry missing required title field")));
});

test("master prompt formats views from sources[0] and handles empty entries", () => {
  const entries = [
    {
      id: "v1",
      title: "Viewed",
      summary: "S",
      insight: "I",
      category: "phrasing",
      verbatimPrompt: "be empirical every time",
      tags: [],
      sources: [{ url: "https://x.com/poteto/status/1", postedAt: "2026-01-01T00:00:00Z", views: 42500 }],
    },
  ];
  const m = buildMaster(entries, { principles: { principles: [] }, target: { handle: "poteto", display: "@poteto", url: "https://x.com/poteto" }, updatedAt: "2026-02-02" });
  assert.match(m.markdown, /42\.5k views/);

  const empty = buildMaster([], { principles: { principles: [] }, target: { handle: "poteto", display: "@poteto", url: "https://x.com/poteto" }, updatedAt: "2026-02-02" });
  assert.equal(empty.counts.entries, 0);
  assert.match(empty.markdown, /0 entries drawn from posts, rebuilt daily/);
});

test("dedupe merges near-duplicate sources without duplicating identical URLs", () => {
  const base = {
    verbatimPrompt: null,
    expansion: "[distilled] ask for deletion first",
    summary: "Ask for deletion before adding new code",
    category: "workflow",
  };
  const { entries, dropped } = dedupe([
    { ...base, id: "a", title: "Delete first", insight: "Always ask the agent to delete dead code and verify tests pass before shipping changes.", sources: [{ url: "https://x.com/p/1", postedAt: "2026-01-01", views: 10000 }, { url: "https://x.com/p/2", postedAt: "2026-01-02", views: 50 }] },
    { ...base, id: "b", title: "Prune before building", insight: "Always ask the agent to delete unused files, remove legacy helpers, and simplify module layout.", sources: [{ url: "https://x.com/p/2", postedAt: "2026-01-02", views: 50 }, { url: "https://x.com/p/3", postedAt: "2026-01-03", views: 20 }] },
  ]);
  assert.equal(entries.length, 1);
  assert.equal(dropped.length, 1);
  assert.deepEqual(entries[0].sources.map((s) => s.url), ["https://x.com/p/1", "https://x.com/p/2", "https://x.com/p/3"]);
});
