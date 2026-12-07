// Generates the repo's visual identity with Nano Banana, via the agy CLI on a
// machine that has it. Produces a full illustration (for the OG card and README)
// and derives a small dithered mark, favicon and social card from it locally so
// they stay crisp at 32px. Run by hand when the brand should change:
//   node scripts/brand.mjs           # generate
//   node scripts/brand.mjs --dither  # re-derive PNGs from the existing art
import { writeFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { path, log } from "./lib.mjs";

export const OUT = path("assets/source/brand");

const SUBJECT = `A single ripe potato drawn as a hand-carved woodcut on warm cream paper, sitting on a small ink pedestal.
Inside the potato's silhouette one thin concentric contour line cuts it like a topographic map, the way a distillery cuts a barrel or a cartographer draws elevation. From that cut, one thin line rises and branches into two or three short, precise filaments — the distilled extract.
Editorial, quiet, scientific. Vintage field-guide plate energy (think an old botanical plate, a distillation diagram in a 19th-century chemistry text), not cute, not cartoon, no face, no eyes, no arms, no hat.`;
const STYLE = `Ink #17170f on warm cream #faf8f3, exactly one accent colour: deep forest green #2f6b34 used only on the contour line or the filament. Flat, matte, generous empty margin, no gradient background, no text, no letters, no watermark.`;

const JOBS = [
  {
    file: "og-raw.png",
    prompt: `${SUBJECT}\n${STYLE}\nComposition: landscape 16:9 social card, the potato centred slightly left of middle, large clean margin around it. Render at 1600x900. Save as PNG.`,
  },
  {
    file: "mark-raw.png",
    prompt: `A minimal app icon, square, 1:1. The one subject is a single ripe potato seen from the side, filling 80% of the frame and centred, drawn as a flat solid ink #17170f silhouette with a hand-carved, slightly wobbly woodcut edge.
Inside the silhouette: two thin cream contour lines following its outline (a topographic cut), and one thin deep-green #2f6b34 line that leaves the top of the potato and rises into a short Y-shaped filament.
Background: completely flat warm cream #faf8f3 with generous margin. NO leaves, NO foliage, NO bush, NO stem, NO roots, NO face, NO eyes, NO text, NO border, NO shadow, NO gradient.
It must read clearly as a potato at 32x32 pixels. Save as PNG.`,
  },
];

function agy(prompt, file) {
  const msg = JSON.stringify({ event: "user", message: { role: "user", content: [{ type: "text", text: prompt }] } });
  return new Promise((resolve, reject) => {
    const p = spawn("agy", ["--input-format", "stream-json", "--output-format", "stream-json", "--model", "gemini-4-neon-medium", "--disable-slash-commands", "--dangerously-skip-permissions"], {
      shell: process.platform === "win32",
      stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.on("close", () => {
      const hit = out.split("\n").map((l) => { try { return JSON.parse(l); } catch { return null; } }).reverse().find((j) => j?.event === "result");
      if (hit?.result?.status === "SUCCESS") return resolve(hit.result.response);
      reject(new Error(hit?.result?.error || "agy failed"));
    });
    p.stdin.on("error", () => {});
    p.stdin.end(msg + "\n");
    setTimeout(() => p.kill(), 240000);
  });
}

// --- tiny PNG encoder + dither (no dependencies) ---
const CRC = (() => {
  const t = new Uint32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  return (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = t[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
})();
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(CRC(td));
  return Buffer.concat([len, td, crc]);
}
function encodePNG(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlibSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
import { deflateSync as zlibSync, inflateSync } from "node:zlib";

export function decodePNG(buf) {
  let pos = 8,
    w = 0,
    h = 0,
    ct = 0,
    bd = 8;
  const idat = [];
  let palette = null,
    trns = null;
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString("ascii", pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      bd = data[8];
      ct = data[9];
    } else if (type === "PLTE") palette = data;
    else if (type === "tRNS") trns = data;
    else if (type === "IDAT") idat.push(data);
    pos += 12 + len;
  }
  if (bd !== 8) throw new Error(`unsupported bit depth ${bd}`);
  const bpp = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ct];
  const src = inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const out = Buffer.alloc(w * h * 4);
  const prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = src[y * (stride + 1)];
    const line = Buffer.from(src.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? line[i - bpp] : 0,
        b = prev[i],
        c = i >= bpp ? prev[i - bpp] : 0;
      let v = line[i];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c,
          pa = Math.abs(p - a),
          pb = Math.abs(p - b),
          pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      line[i] = v & 0xff;
    }
    line.copy(prev);
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (ct === 6) {
        out[o] = line[x * 4];
        out[o + 1] = line[x * 4 + 1];
        out[o + 2] = line[x * 4 + 2];
        out[o + 3] = line[x * 4 + 3];
      } else if (ct === 2) {
        out[o] = line[x * 3];
        out[o + 1] = line[x * 3 + 1];
        out[o + 2] = line[x * 3 + 2];
        out[o + 3] = 255;
      } else if (ct === 3) {
        const k = line[x] * 3;
        out[o] = palette[k];
        out[o + 1] = palette[k + 1];
        out[o + 2] = palette[k + 2];
        out[o + 3] = trns && line[x] < trns.length ? trns[line[x]] : 255;
      } else if (ct === 0) {
        out[o] = out[o + 1] = out[o + 2] = line[x];
        out[o + 3] = 255;
      } else throw new Error(`unsupported colour type ${ct}`);
    }
  }
  return { w, h, rgba: out };
}

// Area-average resize, then a 1-bit-mask Bayer dither onto the brand ink.
function resize(src, sw, sh, dw, dh) {
  const out = Buffer.alloc(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      const x0 = (x * sw) / dw,
        x1 = ((x + 1) * sw) / dw,
        y0 = (y * sh) / dh,
        y1 = ((y + 1) * sh) / dh;
      let r = 0,
        g = 0,
        b = 0,
        a = 0,
        n = 0;
      for (let yy = Math.floor(y0); yy < Math.ceil(y1); yy++)
        for (let xx = Math.floor(x0); xx < Math.ceil(x1); xx++) {
          const o = (Math.min(yy, sh - 1) * sw + Math.min(xx, sw - 1)) * 4;
          r += src[o] * src[o + 3];
          g += src[o + 1] * src[o + 3];
          b += src[o + 2] * src[o + 3];
          a += src[o + 3];
          n++;
        }
      const o = (y * dw + x) * 4;
      out[o] = a ? Math.round(r / a) : 0;
      out[o + 1] = a ? Math.round(g / a) : 0;
      out[o + 2] = a ? Math.round(b / a) : 0;
      out[o + 3] = Math.round(a / n);
    }
  }
  return out;
}

const BAYER8 = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59,
  27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
];

// Three-tone dithered mark: transparent outside the subject, paper inside the
// body, ink for lines and two pitches of half-tone shadows at 45°. Green is
// deliberately dropped — a 2px green stroke turns to mud at favicon size.
export function brandify({ w, h, rgba }, { paper = [250, 248, 243], ink = [23, 23, 15] } = {}) {
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const [r, g, b, a] = [rgba[o], rgba[o + 1], rgba[o + 2], rgba[o + 3]];
      const lum = (0.299 * r + 0.715 * g + 0.072 * b) / 255;
      const t45 = ((x + y) % 4 === 0 ? 0.55 : 0) + BAYER8[(y % 8) * 8 + (x % 8)] / 64 * 0.45;
      let c;
      if (a < 96) c = [0, 0, 0, 0];
      else if (lum < 0.32) c = [...ink, 255];
      else if (lum < 0.5) c = t45 > 0.6 ? [...ink, 255] : [...paper, 255];
      else if (lum < 0.68) c = t45 > 0.86 ? [...ink, 255] : [...paper, 255];
      else c = [...paper, 255];
      out[o] = c[0];
      out[o + 1] = c[1];
      out[o + 2] = c[2];
      out[o + 3] = c[3];
    }
  return out;
}

export function derive(force = false) {
  mkdirSync(OUT, { recursive: true });
  const ogRaw = path("assets/source/brand/og-raw.png"),
    markRaw = path("assets/source/brand/mark-raw.png");
  if (!existsSync(ogRaw) || !existsSync(markRaw)) throw new Error("run the generation step first (node scripts/brand.mjs)");
  const og = decodePNG(readFileSync(ogRaw));
  const mk = decodePNG(readFileSync(markRaw));
  // OG: letterboxed onto the brand cream at 1280x640.
  writeFileSync(path("assets/source/brand", "og.png"), encodePNG(1280, 640, card(og, 1280, 640)));
  // Mark: square, centre-cropped then dithered at two sizes.
  writeFileSync(path("assets/source/brand", "favicon.png"), encodePNG(64, 64, brandify({ w: 64, h: 64, rgba: squareCrop(mk, 64) })));
  writeFileSync(path("assets/source/brand", "mark.png"), encodePNG(96, 96, brandify({ w: 96, h: 96, rgba: squareCrop(mk, 96) })));
  writeFileSync(path("assets/source/brand", "mark-2x.png"), encodePNG(192, 192, brandify({ w: 192, h: 192, rgba: squareCrop(mk, 192) })));
  // Keep the untouched renders in the repo (README / re-dithering later).
  writeFileSync(path("assets/source/brand", "og-source.png"), readFileSync(ogRaw));
  writeFileSync(path("assets/source/brand", "mark-source.png"), readFileSync(markRaw));
  writeFileSync(path("assets/source/brand", "favicon.png"), encodePNG(32, 32, brandify({ w: 32, h: 32, rgba: squareCrop(mk, 32) })));
  proofSheet(mk);
  log("derived og.png, favicon.png, mark.png, mark-2x.png, proof.png");
}

const PAPER = [250, 248, 243, 255];

// A contact sheet: real-size icons (transparent and on ink and on cream) plus
// 4x nearest-neighbour blow-ups, so the mark can be judged by eye at a glance.
function proofSheet(mk) {
  const W = 64 + 8 + 64 + 8 + 64 + 8 + 256 + 8 + 256 + 16,
    H = 300;
  const bg = (c) => (i) => sheet.set(c, i * 4);
  const sheet = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) sheet.set([232, 228, 218, 255], i * 4);
  const place = (img, w, h, x, y, bgc) => {
    if (bgc) for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) sheet.set(bgc, ((y + yy) * W + x + xx) * 4);
    for (let yy = 0; yy < h; yy++)
      for (let xx = 0; xx < w; xx++) {
        const s = ((y + yy) * W + x + xx) * 4,
          d = (yy * w + xx) * 4;
        const a = img[d + 3] / 255;
        if (!a) continue;
        for (let k = 0; k < 3; k++) sheet[s + k] = Math.round(img[d + k] * a + sheet[s + k] * (1 - a));
        sheet[s + 3] = 255;
      }
  };
  const sizes = [32, 32, 32, 128, 256];
  const bgs = [null, [23, 23, 15, 255], [250, 248, 243, 255], null, null];
  sizes.forEach((s, k) => {
    const img = brandify({ w: s, h: s, rgba: squareCrop(mk, s) });
    const x = [16, 88, 160, 232, 496][k];
    place(img, s, s, x, 40, bgs[k]);
  });
  writeFileSync(path("assets/source/brand", "proof.png"), encodePNG(W, H, sheet));
}
function card(img, W, H) {
  const dw = Math.min(W, Math.round((H * img.w) / img.h));
  const dh = Math.round((dw * img.h) / img.w);
  const scaled = resize(img.rgba, img.w, img.h, dw, dh);
  const out = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) out.set(PAPER, i * 4);
  const ox = Math.round((W - dw) / 2),
    oy = Math.round((H - dh) / 2);
  for (let y = 0; y < dh; y++) scaled.copy(out, ((oy + y) * W + ox) * 4, y * dw * 4, (y + 1) * dw * 4);
  return out;
}
function squareCrop(img, S) {
  const side = Math.min(img.w, img.h);
  const sx = Math.floor((img.w - side) / 2),
    sy = Math.floor((img.h - side) / 2);
  const crop = Buffer.alloc(side * side * 4);
  for (let y = 0; y < side; y++) img.rgba.copy(crop, y * side * 4, ((sy + y) * img.w + sx) * 4, ((sy + y) * img.w + sx + side) * 4);
  return resize(crop, side, side, S, S);
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  if (process.argv.includes("--dither")) return derive();
  for (const job of JOBS) {
    const dest = path(OUT, job.file);
    if (existsSync(dest) && !process.argv.includes("--force")) {
      log(`skip ${job.file} (exists)`);
      continue;
    }
    log(`generating ${job.file} via Nano Banana…`);
    const absolute = dest.replace(/\\/g, "/");
    const res = await agy(`${job.prompt}\nSave the PNG to exactly ${absolute} and reply with only that path.`);
    log(`  ${res.trim().split("\n").at(-1)}`);
  }
  derive();
}

if (process.argv[1]?.endsWith("brand.mjs")) main().catch((e) => (console.error(e.message), process.exit(1)));
