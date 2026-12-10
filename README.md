<div align="center">

<img src="assets/source/brand/og.png" alt="A woodcut potato with a topographic cut and a single green filament rising from it." width="720">

# poteto, distilled

**A living prompt library from @poteto's X. Every morning it re-reads her public posts, keeps the ones that teach something about prompting coding agents, and distils each into an atomic prompt — in her own words where she gave them, always linked back to the source.**

[**Open the site**](https://devvgwardo.github.io/poteto-distilled/) · [Master prompt](master-prompt.md) · [Skill](POTETO_SKILL.md)

</div>

| Public posts read | On topic | Entries | Verbatim prompts | Last update |
|---:|---:|---:|---:|---|
| 3,858 | 33 | 32 | 8 | 2026-12-07 |

## The whole library, as one prompt

`master-prompt.md` compresses every entry into principles, a session workflow and a cheat sheet. Paste it into any agent's system prompt:

```bash
curl -s https://raw.githubusercontent.com/DevvGwardo/poteto-distilled/main/master-prompt.md \
  | claude -p --append-system-prompt -
```

Or load it as a Claude Code / OpenCode skill by dropping `POTETO_SKILL.md` into your skills folder.

## Highlighted

> • be empirical
> • prove empirically
>
> — [Sprinkle 'Empirical(ly)' Into Your Prompts](https://x.com/poteto/status/2127183911050690606)

> • make this 100x faster
> • delete half the codebase without breaking anything
> • turn every bug we've ever fixed into a property test
> • find all implicit invariants, formally prove them or find counterexamples
>
> — [Write Slightly Delusional High-Ambition Prompts](https://x.com/poteto/status/2126754224843473374)

> use /create-formal-verification-skill to model these state machines, one skill per subsystem. and use /statechart to visualize my most important user flows
>
> — [Model Implicit State Machines Per Subsystem](https://x.com/poteto/status/2119521036660314339)

## How it stays current

`.github/workflows/daily.yml` runs at 13:17 UTC:

1. **Scan** — find every post of @poteto that is publicly reachable without logging in: the Wayback Machine's index of her post URLs, plus any ids you add to `data/watchlist.json`. Screenshots are downloaded and the text inside them is captured.
2. **Distil** — for each new post a model answers one question: *is this actually transferable prompting advice?* Announcements, replies, quips and metrics are rejected and never revisited. Kept posts become entries, duplicates are folded into the entry they repeat.
3. **Build** — regenerate this README, `master-prompt.md`, `POTETO_SKILL.md` and the site in `dist/`.

Status now: **33** posts on topic · **201** rejected · **1** queued.

## Full history

> **Straight answer:** this can't mirror the account's whole timeline automatically. X gives no free, login-free endpoint for that, and a public CI job can't carry a logged-in session. What it *can* do — find, distil and archive every post it encounters — it does, every day.

So history comes in through these doors:

- **Automatic:** every post the workflow sees becomes permanent (its text lives in `data/entries.json` even if the post is later deleted), and the Wayback index grows as people archive her posts.
- **Watchlist:** paste any post id into `data/watchlist.json` and the next run ingests it. `prompt` posts that aren't in the index get in this way and their threads get preserved.
- **Archive import:** drop an X data export (`tweets.js`) or a third-party exporter's `tweet.js` into `data/` and run `node scripts/archive.mjs`. That is the only exact, complete history.

## Point it at someone else

It's configuration, not code: change `target.handle` in `config.json`, adjust the curation prompt in `scripts/distill.mjs` if their domain differs, and rewrite `data/principles.json` as the library grows.

## Run it yourself

No dependencies, Node 20+.

```bash
node scripts/scan.mjs        # discover + download new posts  (~2 min, Wayback-bound)
node scripts/ingest.mjs      # distil the queue (budget: INGEST_LIMIT)
node scripts/build.mjs       # regenerate README, master prompt, site
npm test                     # unit tests
```

**Which model?** Any of:

| Backend | Set | Notes |
|---|---|---|
| GitHub Models | nothing — the workflow's own `GITHUB_TOKEN` with `models: read` | what CI falls back to when no key secret exists (free tier) |
| OpenRouter | `OPENROUTER_API_KEY`, optional `DISTILL_MODEL` | takes priority when set |
| Any OpenAI-compatible API | `DISTILL_BASE_URL`, `DISTILL_API_KEY`, `DISTILL_MODEL` | DeepSeek, Groq, vLLM, a local server… |
| `agy` CLI (Gemini) | `agy` on `PATH`, optional `AGY_MODEL` | great locally, **not usable in GitHub Actions** — it's a signed-in CLI |

Force one with `DISTILL_PROVIDER=openrouter|openai-compatible|agy`.

**The brand art** was generated with Nano Banana through `agy` (`node scripts/brand.mjs`); the icon, favicon and social card are dithered from it locally so they stay crisp at 32px.

## FAQ

**Is this @poteto's account?** No. It's an unofficial, automated reading of public posts, linked back to the originals at every step. Not affiliated with or endorsed by the author. If you're the author and want something changed or removed, open an issue.

**Why do some entries say "distilled"?** Because she gave the idea but not a literal prompt. Those carry a clearly-marked `[distilled]` expansion in her spirit — never presented as her words. Verbatim fields are checked against the post text; if the words aren't there, the field is dropped.

**Where are the images?** Downloaded to `assets/source/media`, credited to their source post.

**What data is public?** `dist/prompts.json` and `dist/llms.txt` are machine-readable; everything is server-rendered with no tracking.

## License

Code is MIT. Quoted prompts and post text belong to their author; they are reproduced for commentary and with attribution.
