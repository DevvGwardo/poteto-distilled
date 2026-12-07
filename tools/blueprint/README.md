# Blueprint harness

Drives the **deployed** site in real Chrome (Playwright, `channel: "chrome"`), writes raw evidence to
`blueprint-out/` (gitignored), and backs the report at `docs/blueprint/poteto-distilled-blueprint.html`.

```bash
npm install
APP_URL=https://devvgwardo.github.io/poteto-distilled/ node tools/blueprint/sweep.mjs
py -3 ~/.claude/skills/blueprint/scripts/visual_evidence.py blueprint-out/data/report-<run>.json
```

- `sweep.mjs` — one check per promise: no-JS content, one source link per prompt, `[distilled]` labelling,
  per-category chip counts, search and empty state, Explain open/close, Copy (card), Copy (master = whole
  doc), Download bytes vs Copy, outbound hosts, `rel=noopener`, no sideways scroll at 1024/768/390,
  ≥32px controls on a phone, reduced motion, console errors, external-JS budget. Also records a walkthrough.
- Outputs: `blueprint-out/ui/<run>/` (PNGs at 2×), `blueprint-out/webm/<run>/` (`.webm`), `blueprint-out/data/report-<run>.json`.
- `visual_evidence.py` builds the contact sheet and gallery in `blueprint-out/review/<run>/`.

**Known:** the sweep runs against the deployed URL, so it sees the *last deployed* build. Push and let the
`daily` workflow deploy before capturing, or run against a local `python -m http.server` in `dist/`.

**Open finding:** the Download link opens `master-prompt.md` inline because GitHub Pages sends
`text/markdown` with no `Content-Disposition` — recorded as blocked, not passed.
