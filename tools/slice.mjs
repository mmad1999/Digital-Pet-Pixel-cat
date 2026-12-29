// Cut the two cat sheets into transparent pixel-art sprites.
// No external packages: small PNG reader/writer with node:zlib.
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
    if (type === "IHDR") {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      bitDepth = data[8]; colorType = data[9]; interlace = data[12];
    } else if (type === "IDAT") idat.push(data);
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
      const a = i >= ch ? cur[i - ch] : 0;
      const b = prev[i];
      const c = i >= ch ? prev[i - ch] : 0;
      let v = line[i];
      if (ft === 1) v = (v + a) & 255;
      else if (ft === 2) v = (v + b) & 255;
      else if (ft === 3) v = (v + ((a + b) >> 1)) & 255;
      else if (ft === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        v = (v + pr) & 255;
      }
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
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------- Sprite cutting ----------
const SRC = path.resolve(".cloud-attachments");
const SHEETS = [
  { file: "a95ece5846aba89508b742d3ee678bbe1454285422274d49b36631bbc3cd4fab.png", name: "sheet1" },
  { file: "24d54528d165282bf86095641665a3e69ec8169388532c09c43645f72fff5e4d.png", name: "sheet2" },
];
const NAMES = [
  ["sit", "blink", "sleep", "happy", "look_up", "stretch"],
  ["sleepy", "shake1", "shake2", "groom", "wet", "snowpile"],
];
const BG_TOL = 46; // sum of abs RGB diff from the cell background
const OUT_DIR = path.resolve("web/sprites");
const ART_DIR = path.resolve("art");
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(ART_DIR, { recursive: true });

const manifest = {};

for (let s = 0; s < SHEETS.length; s++) {
  const img = decodePNG(path.join(SRC, SHEETS[s].file));
  const { w: W, h: H, data } = img;
  fs.copyFileSync(path.join(SRC, SHEETS[s].file), path.join(ART_DIR, SHEETS[s].name + ".png"));
  const cols = 3, rows = 2;
  for (let idx = 0; idx < 6; idx++) {
    const name = NAMES[s][idx];
    const c = idx % cols, r = Math.floor(idx / cols);
    const x0 = Math.floor(c * W / cols) + 6, x1 = Math.floor((c + 1) * W / cols) - 6;
    const y0 = Math.floor(r * H / rows) + 6, y1 = Math.floor((r + 1) * H / rows) - 6;
    const cw = x1 - x0, ch = y1 - y0;
    // background reference = most common light pixel on the cell border
    const bx = x0 + 2, by = y0 + 2;
    const bi = (by * W + bx) * 4;
    const bg = [data[bi], data[bi + 1], data[bi + 2]];
    const dist = (i) =>
      Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2]);
    // flood fill background from the cell border
    const isBg = new Uint8Array(cw * ch);
    const stack = [];
    const push = (x, y) => {
      const lx = x - x0, ly = y - y0;
      if (x < x0 || y < y0 || x >= x1 || y >= y1) return;
      const li = ly * cw + lx;
      if (isBg[li]) return;
      if (dist((y * W + x) * 4) > BG_TOL) return;
      isBg[li] = 1; stack.push(li);
    };
    for (let x = x0; x < x1; x++) { push(x, y0); push(x, y1 - 1); }
    for (let y = y0; y < y1; y++) { push(x0, y); push(x1 - 1, y); }
    while (stack.length) {
      const li = stack.pop();
      const lx = li % cw, ly = (li - lx) / cw;
      const x = x0 + lx, y = y0 + ly;
      push(x + 1, y); push(x - 1, y); push(x, y + 1); push(x, y - 1);
    }
    // bbox of the sprite
    let minX = 1e9, maxX = -1, minY = 1e9, maxY = -1;
    for (let ly = 0; ly < ch; ly++) for (let lx = 0; lx < cw; lx++) {
      if (isBg[ly * cw + lx]) continue;
      const x = x0 + lx, y = y0 + ly;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    const bw = maxX - minX + 1, bh = maxY - minY + 1;
    const srcAt = (sx, sy) => ((sy * W + sx) * 4);
    const isBgAt = (sx, sy) => isBg[(sy - y0) * cw + (sx - x0)] === 1;

    // Fixed clean scale: the sitting cat (186 px source height) becomes 88 art pixels tall.
    const SCALE = 88 / 186;
    const gw = Math.max(1, Math.round(bw * SCALE)), gh = Math.max(1, Math.round(bh * SCALE));
    const b = 1 / SCALE, err = 0;
    // sample the art grid: one nearest sample at each block center, keep the real colors
    const art = new Uint8ClampedArray(gw * gh * 4);
    for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
      const sx = Math.min(maxX, Math.floor(minX + (gx + 0.5) * bw / gw));
      const sy = Math.min(maxY, Math.floor(minY + (gy + 0.5) * bh / gh));
      if (isBgAt(sx, sy)) continue;
      const i = srcAt(sx, sy), o = (gy * gw + gx) * 4;
      art[o] = data[i]; art[o + 1] = data[i + 1]; art[o + 2] = data[i + 2]; art[o + 3] = 255;
    }
    // trim empty rows/cols of the art grid
    let ax0 = gw, ax1 = -1, ay0 = gh, ay1 = -1;
    for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
      if (art[(gy * gw + gx) * 4 + 3]) {
        if (gx < ax0) ax0 = gx; if (gx > ax1) ax1 = gx;
        if (gy < ay0) ay0 = gy; if (gy > ay1) ay1 = gy;
      }
    }
    const aw = ax1 - ax0 + 1, ah = ay1 - ay0 + 1;
    const out = new Uint8ClampedArray(aw * ah * 4);
    for (let gy = 0; gy < ah; gy++) for (let gx = 0; gx < aw; gx++) {
      const si = ((gy + ay0) * gw + (gx + ax0)) * 4, oi = (gy * aw + gx) * 4;
      out[oi] = art[si]; out[oi + 1] = art[si + 1]; out[oi + 2] = art[si + 2]; out[oi + 3] = art[si + 3];
    }
    fs.writeFileSync(path.join(OUT_DIR, name + ".png"), encodePNG(aw, ah, out));
    manifest[name] = { w: aw, h: ah, srcW: bw, srcH: bh, block: +b.toFixed(2), gridErr: +err.toFixed(3) };
    console.log(`${name.padEnd(9)} art ${aw}x${ah}  src ${bw}x${bh}  block ${b.toFixed(2)}  err ${(err * 100).toFixed(1)}%`);
  }
}
fs.writeFileSync(path.resolve("web/sprites.json"), JSON.stringify(manifest, null, 2));
console.log("done");
