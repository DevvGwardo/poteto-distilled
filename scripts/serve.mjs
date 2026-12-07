// Preview the built site: serves dist/ over http (no dependencies).
// Usage: node scripts/serve.mjs [port]   (or PORT=8080 npm run serve)
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, sep } from "node:path";
import { log, path } from "./lib.mjs";

const PORT = Number(process.env.PORT || process.argv[2] || 4173);
const root = path("dist");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

if (!existsSync(root)) {
  log("dist/ is missing — run `node scripts/build.mjs` first");
  process.exit(1);
}

const server = createServer((req, res) => {
  const url = decodeURIComponent((req.url || "/").split("?")[0]);
  let file = join(root, url.replace(/^\/+/, "") || "index.html");
  if (!file.startsWith(root + sep) && file !== root) {
    res.writeHead(403).end("forbidden");
    return;
  }
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
  if (!existsSync(file)) {
    res.writeHead(404, { "content-type": "text/plain" }).end("not found");
    return;
  }
  res.writeHead(200, { "content-type": TYPES[extname(file).toLowerCase()] || "application/octet-stream" });
  res.end(readFileSync(file));
});

server.listen(PORT, () => log(`serving dist/ at http://localhost:${PORT}`));
