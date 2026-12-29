// Cut the animation sheets (art/anims/*.png) into game frames.
// Each animation gets fixed frames: feet on the bottom, body center in the middle.
// Transition sheets (two poses joined): the copied end frames are thrown away and
// the real A and B game pictures are glued on the ends, so the joins are exact.
// No external packages: small PNG reader/writer with node:zlib (same as slice.mjs).
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

// ---------- PNG read / write ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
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
  if (!ch) throw new Error("unsupported color type " + colorType);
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
function encodePNG(w, h, rgba) {
  const raw = Buffer.alloc(h * (w * 4 + 1));
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const t = Buffer.from(type, "ascii");
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
    return Buffer.concat([len, t, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
}

// ---------- animation sheets ----------
// scale = game pixels per source pixel.
// 88 px = height of the old sitting cat (used to match all sheets to one size).
const SHEETS = [
  { file: "02_wake.png", anim: "wake", n: 5, fps: 6, loop: false, scale: 88 / 290, anchor: "base" },
  { file: "03_go_sleep.png", anim: "sleep_down", n: 5, fps: 5, loop: false, scale: 88 / 320, anchor: "base", reverse: true },
  { file: "04_clean_snow.png", anim: "clean_snow", n: 6, fps: 8, loop: false, scale: 88 / 248, anchor: "base" },
  { file: "05_clean_wet.png", anim: "clean_wet", n: 7, fps: 8, loop: false, scale: 88 / 220, anchor: "base" },
  { file: "06_walk.png", anim: "walk", n: 6, fps: 8, loop: true, scale: 88 / 207, anchor: "all" },
];
const SRC_DIR = path.resolve("art/anims");
const OUT_DIR = path.resolve("web/sprites/anim");
fs.mkdirSync(OUT_DIR, { recursive: true });

const manifest = {};
for (const sheet of SHEETS) {
  const img = decodePNG(path.join(SRC_DIR, sheet.file));
  const { w: W, h: H, data } = img;
  const bg = [data[0], data[1], data[2]];
  // background = magenta, or a pink/magenta blend pixel on the cat edge (fringe)
  const isBg = (x, y) => {
    const i = (y * W + x) * 4;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const d = Math.abs(r - bg[0]) + Math.abs(g - bg[1]) + Math.abs(b - bg[2]);
    if (d <= 80) return true;
    return r - g > 45 && b - g > 45 && r > 115 && b > 115;
  };
  const fg = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) fg[y * W + x] = isBg(x, y) ? 0 : 1;
  const rgbOf = (x, y) => { const i = (y * W + x) * 4; return [data[i], data[i + 1], data[i + 2]]; };

  // split frames by empty columns
  const colHas = new Uint8Array(W);
  for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) if (fg[y * W + x]) { colHas[x] = 1; break; }
  let runs = [], s = -1;
  for (let x = 0; x <= W; x++) {
    const v = x < W ? colHas[x] : 0;
    if (v && s < 0) s = x;
    if (!v && s >= 0) { runs.push([s, x - 1]); s = -1; }
  }
  if (runs.length !== sheet.n) {
    console.log(`  ${sheet.anim}: gap runs ${runs.length} != ${sheet.n}, split evenly`);
    runs = [];
    for (let i = 0; i < sheet.n; i++) runs.push([Math.round(i * W / sheet.n), Math.round((i + 1) * W / sheet.n) - 1]);
  }

  // cut each frame: bbox -> downscale -> body anchor
  const cuts = [];
  for (const [x0, x1] of runs) {
    let minX = 1e9, maxX = -1, minY = 1e9, maxY = -1;
    for (let y = 0; y < H; y++) for (let x = x0; x <= x1; x++) if (fg[y * W + x]) {
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    const bw = maxX - minX + 1, bh = maxY - minY + 1;
    const tw = Math.max(1, Math.round(bw * sheet.scale)), th = Math.max(1, Math.round(bh * sheet.scale));
    const out = new Uint8ClampedArray(tw * th * 4);
    for (let gy = 0; gy < th; gy++) for (let gx = 0; gx < tw; gx++) {
      const sx0 = minX + Math.floor(gx * bw / tw), sx1 = Math.max(sx0 + 1, minX + Math.floor((gx + 1) * bw / tw));
      const sy0 = minY + Math.floor(gy * bh / th), sy1 = Math.max(sy0 + 1, minY + Math.floor((gy + 1) * bh / th));
      let cnt = 0, area = 0, bx = 0, by = 0;
      for (let y = sy0; y < sy1 && y <= maxY; y++) for (let x = sx0; x < sx1 && x <= maxX; x++) { area++; if (fg[y * W + x]) { cnt++; bx += x; by += y; } }
      if (area === 0 || cnt * 2 < area) continue;         // less than half covered -> keep transparent
      // color = foreground pixel nearest to the block center
      const cx = bx / cnt, cy = by / cnt;
      let best = null, bd = 1e9;
      for (let y = sy0; y < sy1 && y <= maxY; y++) for (let x = sx0; x < sx1 && x <= maxX; x++) {
        if (!fg[y * W + x]) continue;
        const d = (x - cx) * (x - cx) + (y - cy) * (y - cy);
        if (d < bd) { bd = d; best = [x, y]; }
      }
      const [r, g, b] = rgbOf(best[0], best[1]);
      const o = (gy * tw + gx) * 4;
      out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = 255;
    }
    // anchor x: bottom 30% centroid (body/feet center) or whole-silhouette centroid
    let ax = 0, ac = 0;
    const yStart = sheet.anchor === "all" ? 0 : Math.floor(th * 0.7);
    for (let y = yStart; y < th; y++) for (let x = 0; x < tw; x++) if (out[(y * tw + x) * 4 + 3]) { ax += x + 0.5; ac++; }
    if (!ac) throw new Error("empty frame in " + sheet.anim);
    cuts.push({ tw, th, out, anchorX: ax / ac });
  }
  if (sheet.reverse) cuts.reverse();

  // common canvas for the animation
  let maxDist = 0, maxH = 0;
  for (const c of cuts) {
    maxDist = Math.max(maxDist, c.anchorX, c.tw - c.anchorX);
    maxH = Math.max(maxH, c.th);
  }
  const half = Math.ceil(maxDist + 1);
  const cw = half * 2, ch = maxH;
  const files = [];
  cuts.forEach((c, i) => {
    const canvas = new Uint8ClampedArray(cw * ch * 4);
    const ox = Math.round(half - c.anchorX), oy = ch - c.th;
    for (let y = 0; y < c.th; y++) for (let x = 0; x < c.tw; x++) {
      const si = (y * c.tw + x) * 4, dx = x + ox, dy = y + oy;
      if (dx < 0 || dy < 0 || dx >= cw || dy >= ch) continue;
      const di = (dy * cw + dx) * 4;
      canvas[di] = c.out[si]; canvas[di + 1] = c.out[si + 1]; canvas[di + 2] = c.out[si + 2]; canvas[di + 3] = c.out[si + 3];
    }
    const name = `${sheet.anim}_${i + 1}`;
    fs.writeFileSync(path.join(OUT_DIR, name + ".png"), encodePNG(cw, ch, canvas));
    files.push(name + ".png");
  });
  manifest[sheet.anim] = { fps: sheet.fps, loop: sheet.loop, frames: sheet.n, w: cw, h: ch, files };
  console.log(`${sheet.anim.padEnd(11)} ${sheet.n} frames  canvas ${cw}x${ch}  anchor half ${half}  scale ${sheet.scale.toFixed(3)}`);
}
// ---------- transition sheets ----------
// Sheet frames: [copy of A, in-between..., copy of B]. Only the in-betweens are cut.
// Each in-between keeps its own look (size follows the sheet), but its height goes
// linearly from height(A) to height(B), and its feet anchor (bottom-30% center) moves
// from A's place in the game canvas to B's place. The canvas uses the same placement
// rule as the normal animations: center of the canvas = draw center, feet on the bottom.
const STILL_DIR = path.resolve("web/sprites");
// same table as web/pet.js (horizontal shift so the body stays centered with the tail on one side)
const OX = { sit: 5, blink: 5, sleepy: 5, wet: 5, snowpile: 5, happy: 6, groom: 8, look_up: 6, sleep: 0, stretch: 0, shake1: 0, shake2: 0 };
const IS_ANIM = /^(walk|wake|sleep_down|clean_snow|clean_wet)_\d+$/;
const TRANS = [
  { file: "07_sit_happy.png", anim: "sit_happy", n: 4, fps: 6, a: "sit", b: "happy" },
  { file: "08_sit_look.png", anim: "sit_look", n: 4, fps: 6, a: "sit", b: "look_up" },
  // keep = source frames used (0 = A, 1.. = in-betweens, n-1 = B); sit_sleepy leaves out the eyes-closed in-between
  { file: "09_sit_sleepy.png", anim: "sit_sleepy", n: 4, fps: 6, a: "sit", b: "sleepy", keep: [0, 1, 3] },
  { file: "10_turn.png", anim: "turn", n: 5, fps: 6, a: "sit", b: "walk_6" },
  { file: "11_snow_end.png", anim: "snow_end", n: 4, fps: 6, a: "clean_snow_6", b: "sit" },
  { file: "12_wet_end.png", anim: "wet_end", n: 4, fps: 6, a: "clean_wet_7", b: "sit" },
  { file: "13_sleepy_fall.png", anim: "sleepy_fall", n: 4, fps: 6, a: "sleepy", b: "sleep_down_1" },
  { file: "14_wake_end.png", anim: "wake_end", n: 4, fps: 6, a: "wake_5", b: "sit" },
  { file: "15_snow_start.png", anim: "snow_start", n: 4, fps: 6, a: "sit", b: "clean_snow_1" },
  { file: "16_wet_start.png", anim: "wet_start", n: 4, fps: 6, a: "sit", b: "clean_wet_1" },
];

function spriteRef(name) {
  const anim = IS_ANIM.test(name);
  const img = decodePNG(anim ? path.join(OUT_DIR, name + ".png") : path.join(STILL_DIR, name + ".png"));
  const { w, h, data } = img;
  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 0) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const th = y1 - y0 + 1;
  const ys = y0 + Math.floor(th * 0.7);
  let ax = 0, ac = 0;
  for (let y = ys; y <= y1; y++) for (let x = x0; x <= x1; x++) if (data[(y * w + x) * 4 + 3] > 0) { ax += x + 0.5; ac++; }
  const shift = anim ? 0 : (OX[name] || 0);
  const leftRel = -w / 2 + shift;
  return { img: { width: w, height: h, data }, th, leftRel, anchorRel: leftRel + ax / ac };
}

for (const sheet of TRANS) {
  const img = decodePNG(path.join(SRC_DIR, sheet.file));
  const { w: W, h: H, data } = img;
  const bg = [data[0], data[1], data[2]];
  const isBg = (x, y) => {
    const i = (y * W + x) * 4;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const d = Math.abs(r - bg[0]) + Math.abs(g - bg[1]) + Math.abs(b - bg[2]);
    if (d <= 80) return true;
    return r - g > 45 && b - g > 45 && r > 115 && b > 115;
  };
  const fg = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) fg[y * W + x] = isBg(x, y) ? 0 : 1;
  const rgbOf = (x, y) => { const i = (y * W + x) * 4; return [data[i], data[i + 1], data[i + 2]]; };
  const colHas = new Uint8Array(W);
  for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) if (fg[y * W + x]) { colHas[x] = 1; break; }
  let runs = [], s = -1;
  for (let x = 0; x <= W; x++) {
    const v = x < W ? colHas[x] : 0;
    if (v && s < 0) s = x;
    if (!v && s >= 0) { runs.push([s, x - 1]); s = -1; }
  }
  if (runs.length !== sheet.n) {
    console.log(`  ${sheet.anim}: gap runs ${runs.length} != ${sheet.n}, split evenly`);
    runs = [];
    for (let i = 0; i < sheet.n; i++) runs.push([Math.round(i * W / sheet.n), Math.round((i + 1) * W / sheet.n) - 1]);
  }
  const boxes = runs.map(([x0, x1]) => {
    let minX = 1e9, maxX = -1, minY = 1e9, maxY = -1;
    for (let y = 0; y < H; y++) for (let x = x0; x <= x1; x++) if (fg[y * W + x]) {
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    return { minX, maxX, minY, maxY, bw: maxX - minX + 1, bh: maxY - minY + 1 };
  });
  const A = spriteRef(sheet.a), B = spriteRef(sheet.b);
  const placed = [];
  for (let i = 0; i < sheet.n; i++) {
    const t = i / (sheet.n - 1);
    if (i === 0) { placed.push({ img: A.img, leftRel: A.leftRel, th: A.th }); continue; }
    if (i === sheet.n - 1) { placed.push({ img: B.img, leftRel: B.leftRel, th: B.th }); continue; }
    const { minX, maxX, minY, maxY, bw, bh } = boxes[i];
    const th = Math.max(1, Math.round(A.th + (B.th - A.th) * t));
    const scale = th / bh;
    const tw = Math.max(1, Math.round(bw * scale));
    const out = new Uint8ClampedArray(tw * th * 4);
    for (let gy = 0; gy < th; gy++) for (let gx = 0; gx < tw; gx++) {
      const sx0 = minX + Math.floor(gx * bw / tw), sx1 = Math.max(sx0 + 1, minX + Math.floor((gx + 1) * bw / tw));
      const sy0 = minY + Math.floor(gy * bh / th), sy1 = Math.max(sy0 + 1, minY + Math.floor((gy + 1) * bh / th));
      let cnt = 0, area = 0, bx = 0, by = 0;
      for (let y = sy0; y < sy1 && y <= maxY; y++) for (let x = sx0; x < sx1 && x <= maxX; x++) { area++; if (fg[y * W + x]) { cnt++; bx += x; by += y; } }
      if (area === 0 || cnt * 2 < area) continue;
      const cx = bx / cnt, cy = by / cnt;
      let best = null, bd = 1e9;
      for (let y = sy0; y < sy1 && y <= maxY; y++) for (let x = sx0; x < sx1 && x <= maxX; x++) {
        if (!fg[y * W + x]) continue;
        const d = (x - cx) * (x - cx) + (y - cy) * (y - cy);
        if (d < bd) { bd = d; best = [x, y]; }
      }
      const [r, g, b] = rgbOf(best[0], best[1]);
      const o = (gy * tw + gx) * 4;
      out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = 255;
    }
    // feet anchor of the scaled frame (bottom 30% center)
    let ax = 0, ac = 0;
    for (let y = Math.floor(th * 0.7); y < th; y++) for (let x = 0; x < tw; x++) if (out[(y * tw + x) * 4 + 3]) { ax += x + 0.5; ac++; }
    if (!ac) throw new Error("empty in-between in " + sheet.anim);
    const target = A.anchorRel + (B.anchorRel - A.anchorRel) * t;
    placed.push({ img: { width: tw, height: th, data: out }, leftRel: target - ax / ac, th });
  }
  const kept = sheet.keep ? sheet.keep.map((i) => placed[i]) : placed;
  let maxDist = 0, ch = 0;
  for (const p of kept) { maxDist = Math.max(maxDist, Math.abs(p.leftRel), Math.abs(p.leftRel + p.img.width)); ch = Math.max(ch, p.th); }
  const half = Math.ceil(maxDist + 1);
  const cw = half * 2;
  const files = [];
  kept.forEach((p, i) => {
    const canvas = new Uint8ClampedArray(cw * ch * 4);
    const ox = Math.round(half + p.leftRel), oy = ch - p.th;
    for (let y = 0; y < p.th; y++) for (let x = 0; x < p.img.width; x++) {
      const si = (y * p.img.width + x) * 4;
      if (!p.img.data[si + 3]) continue;
      const dx = x + ox, dy = y + oy;
      if (dx < 0 || dy < 0 || dx >= cw || dy >= ch) continue;
      const di = (dy * cw + dx) * 4;
      canvas[di] = p.img.data[si]; canvas[di + 1] = p.img.data[si + 1]; canvas[di + 2] = p.img.data[si + 2]; canvas[di + 3] = p.img.data[si + 3];
    }
    const name = `${sheet.anim}_${i + 1}`;
    fs.writeFileSync(path.join(OUT_DIR, name + ".png"), encodePNG(cw, ch, canvas));
    files.push(name + ".png");
  });
  manifest[sheet.anim] = { fps: sheet.fps, loop: false, frames: kept.length, w: cw, h: ch, files };
  console.log(`${sheet.anim.padEnd(11)} ${kept.length} frames  canvas ${cw}x${ch}  anchor half ${half}  scale ${(A.th + "->" + B.th)} px`);
}
fs.writeFileSync(path.resolve("web/anims.json"), JSON.stringify(manifest, null, 2));
console.log("done");
