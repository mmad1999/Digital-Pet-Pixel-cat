// Build firmware/pixel_cat/sprites.h from the PNG art in web/sprites/.
// One shared 256 colour palette for all pictures (index 0 = transparent).
// Plain node, no packages. Run:  node tools/make_firmware_art.mjs
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

// ---------- PNG read ----------
function decodePNG(file) {
  const buf = fs.readFileSync(file);
  let pos = 8, w = 0, h = 0, bitDepth = 0, colorType = 0, interlace = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString("ascii", pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bitDepth = data[8]; colorType = data[9]; interlace = data[12]; }
    else if (type === "IDAT") idat.push(data);
    pos += 12 + len;
  }
  if (bitDepth !== 8 || interlace !== 0) throw new Error("unsupported PNG " + file);
  const ch = colorType === 6 ? 4 : colorType === 2 ? 3 : 0;
  if (!ch) throw new Error("unsupported color type " + colorType + " in " + file);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * ch;
  const out = new Uint8ClampedArray(w * h * 4);
  let prev = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const ft = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride);
    const cur = new Uint8Array(stride);
    for (let i = 0; i < stride; i++) {
      const a = i >= ch ? cur[i - ch] : 0, b = prev[i], c = i >= ch ? prev[i - ch] : 0;
      let v = line[i];
      if (ft === 1) v = (v + a) & 255;
      else if (ft === 2) v = (v + b) & 255;
      else if (ft === 3) v = (v + ((a + b) >> 1)) & 255;
      else if (ft === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255; }
      cur[i] = v;
    }
    for (let x = 0; x < w; x++) {
      out[(y * w + x) * 4] = cur[x * ch];
      out[(y * w + x) * 4 + 1] = cur[x * ch + 1];
      out[(y * w + x) * 4 + 2] = cur[x * ch + 2];
      out[(y * w + x) * 4 + 3] = ch === 4 ? cur[x * ch + 3] : 255;
    }
    prev = cur;
  }
  return { w, h, data: out };
}

// ---------- what to pack (same order as sprites.h enums) ----------
const ROOT = path.resolve(".");
const STILLS = ["sit", "blink", "happy", "look_up", "stretch", "sleepy", "wet", "snowpile"];
const ANIMS = [
  ["wake", 5], ["sleep_down", 5], ["clean_snow", 6], ["clean_wet", 7], ["walk", 6],
  ["sit_happy", 4], ["sit_look", 4], ["sit_sleepy", 3], ["turn", 5], ["snow_end", 4], ["wet_end", 4],
  ["sleepy_fall", 4], ["wake_end", 4], ["snow_start", 4], ["wet_start", 4],
];
const PARTS = ["morning", "day", "evening", "night"];
const WEATHERS = ["sun", "cloudy", "rain", "snow"];

const images = [];
const add = (file, transparent) => {
  const im = decodePNG(path.join(ROOT, file));
  images.push({ file, ...im, transparent });
};
for (const p of PARTS) for (const w of WEATHERS) add(`web/sprites/bg/${p}_${w}.png`, false);
for (const n of STILLS) add(`web/sprites/${n}.png`, true);
for (const [name, n] of ANIMS) for (let i = 1; i <= n; i++) add(`web/sprites/anim/${name}_${i}.png`, true);

// ---------- shared palette: median cut, 255 colours ----------
const hist = [];
for (const im of images) {
  const d = im.data;
  for (let i = 0; i < d.length; i += 4) {
    if (im.transparent && d[i + 3] < 128) continue;
    hist.push((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
  }
}
const boxes = [{ px: hist }];
function boxRange(b) {
  let rmin = 255, rmax = 0, gmin = 255, gmax = 0, bmin = 255, bmax = 0;
  for (const c of b.px) {
    const r = (c >> 16) & 255, g = (c >> 8) & 255, bl = c & 255;
    if (r < rmin) rmin = r; if (r > rmax) rmax = r;
    if (g < gmin) gmin = g; if (g > gmax) gmax = g;
    if (bl < bmin) bmin = bl; if (bl > bmax) bmax = bl;
  }
  b.rmin = rmin; b.rmax = rmax; b.gmin = gmin; b.gmax = gmax; b.bmin = bmin; b.bmax = bmax;
  b.span = Math.max(rmax - rmin, gmax - gmin, bmax - bmin);
  b.chan = (rmax - rmin) >= (gmax - gmin) && (rmax - rmin) >= (bmax - bmin) ? 16 : (gmax - gmin) >= (bmax - bmin) ? 8 : 0;
}
boxRange(boxes[0]);
while (boxes.length < 255) {
  let bi = -1, best = 0;
  for (let i = 0; i < boxes.length; i++) {
    if (boxes[i].px.length < 2) continue;
    if (boxes[i].span > best) { best = boxes[i].span; bi = i; }
  }
  if (bi < 0) break;
  const b = boxes[bi];
  const ch = b.chan;
  b.px.sort((x, y) => ((x >> ch) & 255) - ((y >> ch) & 255));
  const mid = b.px.length >> 1;
  const a = { px: b.px.slice(0, mid) }, c = { px: b.px.slice(mid) };
  boxRange(a); boxRange(c);
  boxes.splice(bi, 1, a, c);
}
const palette = [0];   // index 0 = transparent (black, never drawn)
for (const b of boxes) {
  let r = 0, g = 0, bl = 0;
  for (const c of b.px) { r += (c >> 16) & 255; g += (c >> 8) & 255; bl += c & 255; }
  const n = b.px.length || 1;
  palette.push((Math.round(r / n) << 16) | (Math.round(g / n) << 8) | Math.round(bl / n));
}
while (palette.length < 256) palette.push(0);

// nearest palette index for a colour (cached)
const cache = new Map();
function palIndex(rgb) {
  let v = cache.get(rgb);
  if (v !== undefined) return v;
  const r = (rgb >> 16) & 255, g = (rgb >> 8) & 255, bl = rgb & 255;
  let best = 1, bd = 1e9;
  for (let i = 1; i < 256; i++) {
    const p = palette[i];
    const dr = r - ((p >> 16) & 255), dg = g - ((p >> 8) & 255), db = bl - (p & 255);
    const d = dr * dr * 2 + dg * dg * 4 + db * db;
    if (d < bd) { bd = d; best = i; }
  }
  cache.set(rgb, best);
  return best;
}

// ---------- pack every picture: 1 byte per pixel ----------
const chunks = [];
let total = 0;
const sprites = [];
for (const im of images) {
  const out = Buffer.alloc(im.w * im.h);
  const d = im.data;
  for (let i = 0, o = 0; i < d.length; i += 4, o++) {
    if (im.transparent && d[i + 3] < 128) { out[o] = 0; continue; }
    out[o] = palIndex((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
  }
  sprites.push({ off: total, w: im.w, h: im.h, file: im.file });
  chunks.push(out);
  total += out.length;
}
const data = Buffer.concat(chunks);
if (total > 2200000) console.log("note: data is large:", total, "bytes");

// RGB565 of a palette colour
const rgb565 = (c) => ((((c >> 16) & 255) >> 3) << 11) | ((((c >> 8) & 255) >> 2) << 5) | ((c & 255) >> 3);

// ---------- write the C header ----------
let out = "";
out += "// Generated by tools/make_firmware_art.mjs. Do not edit by hand.\n";
out += "// One shared 256 colour palette (index 0 = transparent), 1 byte per pixel.\n";
out += "#pragma once\n#include <stdint.h>\n#include \"ids.h\"\n\n";
out += "static const uint16_t ART_PAL[256] = {\n";
for (let i = 0; i < 256; i += 12) out += "  " + palette.slice(i, i + 12).map((c) => "0x" + rgb565(c).toString(16).padStart(4, "0")).join(",") + ",\n";
out += "};\n\n";
out += `static const uint32_t ART_TOTAL = ${total}UL;\n`;
out += "static const uint8_t ART_DATA[ART_TOTAL] = {\n";
for (let i = 0; i < data.length; i += 24) {
  out += "  " + data.subarray(i, i + 24).map((b) => b.toString(16).padStart(2, "0")).join(",") + ",\n";
}
out += "};\n\n";

const sp = (s) => `{${s.off}UL,${s.w},${s.h}}`;
let k = 0;
out += "static const Sprite SPR_BG[4][4] = {\n";
for (const p of PARTS) {
  out += "  {" + WEATHERS.map(() => sp(sprites[k++])).join(",") + "},\n";
}
out += "};\n\n";
out += "static const Sprite SPR_STILL[IM_COUNT] = {\n  ";
out += STILLS.map(() => sp(sprites[k++])).join(",\n  ") + "\n};\n\n";
out += "static const Sprite SPR_ANIM[AN_COUNT][7] = {\n";
for (const [name, n] of ANIMS) {
  out += `  {${Array.from({ length: n }, () => sp(sprites[k++])).join(",")}}\n`;
  if (name !== ANIMS[ANIMS.length - 1][0]) out += "  ,\n";
}
out += "};\n";

fs.mkdirSync(path.join(ROOT, "firmware/pixel_cat"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "firmware/pixel_cat/sprites.h"), out);
console.log("sprites:", sprites.length, "packed bytes:", total, "palette:", boxes.length + 1);
console.log("wrote firmware/pixel_cat/sprites.h", (out.length / 1048576).toFixed(2), "MB");
