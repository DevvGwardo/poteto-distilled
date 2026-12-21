# @poteto: master prompt

> The distilled prompting system of @poteto (https://x.com/poteto) — 37 entries drawn from posts between 2026-05-07 and 2026-12-16, rebuilt daily.
> Paste this as a system prompt, or as the top of a fresh agent session. Every line below is sourced; the source for each entry is linked in the library.

## Principles

- **Ask for the outcome, not the steps.** The strongest prompts state a result and let the agent find the path. Name the target — fast, simple, correct — and let it choose the means. _(https://x.com/poteto/status/2054428503299514677)_
- **Give the agent a way to check its own work.** An agent that can run the thing, read the result and try again converges; one that can only guess drifts. Wire in tests, a browser it can drive, or an eval it can call. _(https://x.com/poteto/status/2054428503299514677)_
- **Match the model to the job.** Planning, prose and evaluation reward one model; tight optimisation loops reward another. Route subagents by task type instead of using one model for everything. _(https://x.com/poteto/status/2052436584931451009)_
- **Make constraints explicit and verifiable.** Requirements the agent cannot check are wishes. Phrase constraints as things a test, a compiler or a reviewer could confirm.
- **Ask for deletion, not addition.** "Delete half the codebase without breaking anything" forces simplification that "refactor this" does not. Prefer prompts that shrink the surface area.

## How to run a session

1. **Convert Scheduled Routines to Event-Based Triggers.** Ask your agent to migrate scheduled routines to event-based ones so it only wakes when something actually happens.
2. **Put Multiple Bots in Shared Slack.** Add your bots to a shared Slack channel so they can collaborate with each other and with you like teammates.
3. **Strengthen Types and Boundaries for Agents.** Improve codebase architecture, types, invariants, and module boundaries so coding agents imitate strong patterns and produce more trustworthy work.
4. **Ban and Delete Code Comments.** Ban and remove most or all code comments—especially ones explaining temporary workarounds—because coding agents imitate existing patterns and will propagate those workarounds across the codebase.
5. **Use Agents for the First Mile.** Connect your agent to your apps and services so it can gather context and help decide what work you should be doing.
6. **Group Agent Chats Under a Coordinator.** Drag related agent chats into a Cursor Project so a single coordinator agent can supervise them all while keeping your sidebar clean.
7. **Avoid High-Frequency Scheduled Agent Routines.** Run scheduled agent routines hourly or a few times a day instead of every few minutes to prevent burning through your token budget.
8. **Eliminate Agent Corrections Permanently.** Whenever you manually correct a coding agent, eliminate that class of mistake permanently—first via architecture or data structures, then via CI lint rules or tests.

## Prompt cheat sheet

- `we need to go way faster. way, way, way, way, way, way faster. impress me. i believe in u big dawg` — Push Aggressively For Speed
- `mass swarm 10,000 headless bots to grief the map until they clip through walls, dupe loot, or crash the server.` — Adversarial Headless Swarm Stress Test
- `spawn a fuckton of agents to megacook 5 different versions of the game in parallel. keep the best and delete the others` — Spawn Parallel Variants And Keep The Best
- `hey @bot read this whole quoted thread and suggest ideas for how you can help me with my work and my life` — Mine Community Threads for Agent Ideas
- `hi @bot look out for interesting things people are doing with Grok Bot on X and slack me a daily digest at 9am. if there’s anything relevant, pick the coolest ideas and suggest how I can use it to improve my workflow` — Schedule Daily Workflow Improvement Digests
- `• be empirical • prove empirically` — Sprinkle 'Empirical(ly)' Into Your Prompts
- `use /create-formal-verification-skill to model these state machines, one skill per subsystem. and use /statechart to visualize my most important user flows` — Model Implicit State Machines Per Subsystem
- `make me an engineer bot that uses cloud agents and pstack for coding work. it should make a project to group together related tasks` — Bootstrap an Engineer Bot via Meta-Prompt
- `• make this 100x faster • delete half the codebase without breaking anything • turn every bug we've ever fixed into a property test • find all implicit invariants, formally prove them or find counterexamples` — Write Slightly Delusional High-Ambition Prompts
- `/bro catch me up on everything since my last message, and if there are any action items for me give me enough context (exec summary) to make a call` — Ask for Decision-Ready Catch-Up Summaries
- `restate in your own words what you think my goals are and what the problem i'm trying to solve is` — Have the Agent Restate Your Goals

## Highest-reach prompts

- `spawn a fuckton of agents to megacook 5 different versions of the game in parallel. keep the best and delete the others` _(Dec 12, 2026, 2026-12-12)_
- `mass swarm 10,000 headless bots to grief the map until they clip through walls, dupe loot, or crash the server.` _(Dec 12, 2026, 2026-12-12)_
- `we need to go way faster. way, way, way, way, way, way faster. impress me. i believe in u big dawg` _(Dec 9, 2026, 2026-12-09)_
- `• be empirical • prove empirically` _(Nov 29, 2026, 2026-11-29)_
- `• make this 100x faster • delete half the codebase without breaking anything • turn every bug we've ever fixed into a property test • find all implicit invariants, formally prove them or find counterexamples` _(Nov 28, 2026, 2026-11-28)_
- `use /create-formal-verification-skill to model these state machines, one skill per subsystem. and use /statechart to visualize my most important user flows` _(Nov 8, 2026, 2026-11-08)_

---

Use it as a starting system prompt, then delete what doesn't match your work. A prompt library is most useful as a taste to argue with, not a script to follow.
