// Build the 320x240 background pictures from art/bg/base.png.
// 4 times of day x 4 weathers -> web/sprites/bg/<part>_<weather>.png
// Plain node, no packages. The base picture is 643x360; it is scaled to the
// screen width (320) and the sky is extended on top and the soil below.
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

// ---------- layout ----------
const W = 320, H = 240, OY = 53;            // OY = first screen row of the base picture
const SRC = path.resolve("art/bg/base.png");
const OUT = path.resolve("web/sprites/bg");
fs.mkdirSync(OUT, { recursive: true });

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (a, m) => [a[0] * m[0], a[1] * m[1], a[2] * m[2]];
const lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
const sat = (c) => Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]);

// ---------- step 1: scale the base picture to the screen ----------
const src = decodePNG(SRC);
const sx = W / src.w;                        // 320/643
const base = new Uint8ClampedArray(W * H * 4);
const isSrc = new Uint8Array(W * H);         // 1 = pixel comes from the base picture
const skyTop = [52, 152, 221];
const skyRow0 = [src.data[0], src.data[1], src.data[2]];
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 4;
    const sy0 = (y - OY) / sx, sy1 = (y + 1 - OY) / sx;
    if (sy1 <= 0) {
      // sky above the picture: smooth gradient
      const t = clamp(y / OY, 0, 1);
      const c = mix(skyTop, skyRow0, t);
      base[o] = c[0]; base[o + 1] = c[1]; base[o + 2] = c[2]; base[o + 3] = 255;
      continue;
    }
    if (sy0 >= src.h) {
      // soil below the picture: mirror the last scaled rows
      const srcRow = H - 1 - y + 2 * (OY + Math.round(src.h * sx)) - 1;
      const yy = clamp(srcRow, OY, H - 1);
      const p = (yy * W + x) * 4;
      base[o] = base[p]; base[o + 1] = base[p + 1]; base[o + 2] = base[p + 2]; base[o + 3] = 255;
      continue;
    }
    const ix0 = Math.floor(x / sx), ix1 = Math.max(ix0 + 1, Math.floor((x + 1) / sx));
    const iy0 = Math.max(0, Math.floor(sy0)), iy1 = Math.min(src.h, Math.max(iy0 + 1, Math.floor(sy1)));
    let r = 0, g = 0, b = 0, n = 0;
    for (let yy = iy0; yy < iy1; yy++) for (let xx = ix0; xx < Math.min(src.w, ix1); xx++) {
      const i = (yy * src.w + xx) * 4;
      r += src.data[i]; g += src.data[i + 1]; b += src.data[i + 2]; n++;
    }
    base[o] = r / n; base[o + 1] = g / n; base[o + 2] = b / n; base[o + 3] = 255;
    isSrc[y * W + x] = 1;
  }
}

// ---------- masks on the base picture ----------
const px = (buf, x, y) => { const i = (y * W + x) * 4; return [buf[i], buf[i + 1], buf[i + 2]]; };
const setPx = (buf, x, y, c) => { const i = (y * W + x) * 4; buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]; buf[i + 3] = 255; };
const skyMask = new Uint8Array(W * H);
const groundMask = new Uint8Array(W * H);    // grass + path + rim
const soilMask = new Uint8Array(W * H);
const plantMask = new Uint8Array(W * H);     // trees, pines, grass
const rockMask = new Uint8Array(W * H);      // grey stone and bright mountain tops
const cloudMask = new Uint8Array(W * H);     // cloud puffs drawn for cloudy / rain / snow
let nSky = 0, nGround = 0, nPlant = 0, nRock = 0;
const GROUND_TOP = 193, PATH_TOP = 205, SOIL_TOP = 220;
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x, c = px(base, x, y), [r, g, b] = c, l = lum(c);
  if (y < OY || (y < GROUND_TOP && b > 185 && b - r > 65 && g > 120 && g < 215)) { skyMask[i] = 1; nSky++; continue; }
  if (y >= SOIL_TOP) { soilMask[i] = 1; continue; }
  if (y >= GROUND_TOP) {
    if (g > r + 8 && g > b + 8) { groundMask[i] = 1; plantMask[i] = 1; nGround++; }
    else if (r > b + 20 && l > 85) { groundMask[i] = 1; nGround++; }    // dirt path
    continue;
  }
  if (g > r + 12 && g >= 45) { plantMask[i] = 1; nPlant++; }
  else if (sat(c) < 55 && l > 95) { rockMask[i] = 1; nRock++; }
}
console.log(`masks: sky ${nSky}  ground ${nGround}  plants ${nPlant}  rock/snowcap ${nRock}`);

// ---------- snow, cloud and colour helpers ----------
const snowRamp = (t) => (t < 0.5 ? mix([150, 176, 214], [212, 227, 244], t * 2) : mix([212, 227, 244], [250, 252, 255], (t - 0.5) * 2));
const SNOW_LIGHT = [240, 247, 255];

function weatherBase(weather) {
  const d = new Uint8ClampedArray(base);
  if (weather === "sun") return d;
  if (weather === "cloudy") {
    for (let i = 0; i < W * H; i++) {
      if (skyMask[i]) continue;
      const c = [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]];
      const l = lum(c);
      let o = mix(c, [l, l, l], 0.35);
      o = mix(o, [138, 148, 162], 0.14);
      o = mul(o, [0.94, 0.94, 0.95]);
      d[i * 4] = o[0]; d[i * 4 + 1] = o[1]; d[i * 4 + 2] = o[2];
    }
    return d;
  }
  if (weather === "rain") {
    for (let i = 0; i < W * H; i++) {
      if (skyMask[i]) continue;
      const c = [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]];
      const l = lum(c);
      let o = mix(c, [l, l, l], 0.42);
      o = mix(o, [72, 86, 108], 0.30);
      o = mul(o, [0.80, 0.82, 0.86]);
      d[i * 4] = o[0]; d[i * 4 + 1] = o[1]; d[i * 4 + 2] = o[2];
    }
    return d;
  }
  // snow
  for (let i = 0; i < W * H; i++) {
    if (skyMask[i]) continue;
    const c = [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]];
    const l = lum(c);
    const x = i % W, y = (i / W) | 0;
    let o = c;
    if (soilMask[i]) {
      // dark soil: deep blue-grey
      const t = clamp(l / 110, 0, 1);
      o = mix([22, 32, 54], [46, 60, 90], t);
    } else if (groundMask[i] && y >= PATH_TOP && y < SOIL_TOP && !(c[1] > c[0] + 8 && c[1] > c[2] + 8)) {
      // dirt path under snow: a little darker and bluer than the field
      const t = clamp((l - 100) / 120, 0, 1);
      o = mix(mix(snowRamp(t), [176, 197, 228], 0.40), [206, 220, 240], 0.15);
    } else if (groundMask[i]) {
      // grass field -> snow field, shading comes from the grass brightness
      const t = clamp((l - 75) / 135, 0, 1);
      o = snowRamp(t);
    } else if (plantMask[i]) {
      // snow dusting on the bright, top-facing leaves and pine tips
      const t = clamp((l - 95) / 115, 0, 1) * 0.62;
      o = mix(c, SNOW_LIGHT, t);
    } else if (rockMask[i]) {
      const t = clamp((l - 90) / 120, 0, 1) * 0.55;
      o = mix(mix(c, [l, l, l], 0.3), SNOW_LIGHT, t);
    }
    d[i * 4] = o[0]; d[i * 4 + 1] = o[1]; d[i * 4 + 2] = o[2];
  }
  drawSnowman(d);
  return d;
}

// pixel snowman on the right side of the snowy field
function drawSnowman(d) {
  const disc = (cx, cy, r, col) => {
    for (let yy = -r; yy <= r; yy++) {
      const w = Math.floor(Math.sqrt(r * r - yy * yy));
      for (let xx = -w; xx <= w; xx++) {
        const x = cx + xx, y = cy + yy;
        if (x < 0 || x >= W || y < 0 || y >= H) continue;
        setPx(d, x, y, col);
      }
    }
  };
  const oval = (cx, cy, rx, ry, col) => {
    for (let yy = -ry; yy <= ry; yy++) {
      const k = 1 - (yy * yy) / (ry * ry + 0.001);
      if (k <= 0) continue;
      const w = Math.floor(rx * Math.sqrt(k));
      for (let xx = -w; xx <= w; xx++) {
        const x = cx + xx, y = cy + yy;
        if (x < 0 || x >= W || y < 0 || y >= H) continue;
        setPx(d, x, y, col);
      }
    }
  };
  const x = 282, y = 208;
  oval(x, y + 2, 15, 4, [166, 190, 222]);                     // shadow on the snow
  disc(x, y - 4, 10, [224, 236, 250]); disc(x - 2, y - 6, 7, [246, 251, 255]);
  disc(x, y - 17, 7, [230, 240, 252]); disc(x - 2, y - 19, 5, [252, 253, 255]);
  // face
  for (const [dx, dy] of [[-3, -19], [2, -19]]) setPx(d, x + dx, y + dy, [40, 46, 62]);
  setPx(d, x, y - 16, [240, 130, 50]); setPx(d, x + 1, y - 16, [240, 130, 50]); setPx(d, x - 1, y - 17, [240, 130, 50]);
  // buttons + scarf
  for (const [dx, dy] of [[0, -8], [0, -3]]) { setPx(d, x + dx, y + dy, [70, 80, 104]); setPx(d, x + dx + 1, y + dy, [70, 80, 104]); }
  const scarf = [206, 72, 80];
  for (let xx = -6; xx <= 5; xx++) { setPx(d, x + xx, y - 12, scarf); setPx(d, x + xx, y - 11, scarf); }
  for (let yy = -10; yy <= -5; yy++) { setPx(d, x + 4, y + yy, scarf); setPx(d, x + 5, y + yy, scarf); }
  // hat
  for (let xx = -6; xx <= 6; xx++) setPx(d, x + xx, y - 25, [52, 62, 84]);
  for (let yy = -30; yy <= -26; yy++) for (let xx = -4; xx <= 4; xx++) setPx(d, x + xx, y + yy, [52, 62, 84]);
  for (let xx = -4; xx <= 4; xx++) setPx(d, x + xx, y - 27, [214, 74, 80]);
  // twig arms
  const twig = [92, 68, 52];
  for (let xx = -15; xx <= -9; xx++) setPx(d, x + xx, y - 7, twig);
  for (let xx = 10; xx <= 15; xx++) setPx(d, x + xx, y - 7, twig);
  for (let yy = -10; yy <= -8; yy++) { setPx(d, x - 15, y + yy, twig); setPx(d, x + 15, y + yy, twig); }
}

// ---------- sky colours for each time of day ----------
const SKY = {
  morning: [[84, 146, 216], [162, 198, 232], [255, 214, 168]],
  day: [[54, 158, 222], [122, 196, 236], [186, 226, 244]],
  evening: [[58, 46, 114], [180, 92, 128], [255, 152, 88]],
  night: [[8, 12, 34], [18, 30, 66], [36, 54, 94]],
};
function skyColor(part, weather, t) {
  const st = SKY[part];
  let c = t < 0.6 ? mix(st[0], st[1], t / 0.6) : mix(st[1], st[2], (t - 0.6) / 0.4);
  if (weather === "sun") return c;
  const night = part === "night";
  if (weather === "cloudy") return mix(c, night ? [26, 34, 56] : [150, 164, 184], night ? 0.4 : 0.5);
  if (weather === "rain") return mul(mix(c, night ? [20, 28, 48] : [90, 102, 122], night ? 0.5 : 0.66), [0.86, 0.88, 0.92]);
  // snow: pale overcast
  return mix(c, night ? [34, 44, 70] : [196, 208, 224], night ? 0.35 : 0.55);
}

// ---------- cloud puffs for cloudy / rain / snow ----------
// cloud list: [cx, cy, width] in screen pixels; drawn behind the mountains and trees
const CLOUDS = {
  cloudy: [[30, 30, 44], [86, 20, 56], [150, 38, 40], [214, 22, 58], [278, 34, 50], [316, 56, 36], [120, 58, 34], [250, 60, 40]],
  rain: [[28, 24, 58], [92, 16, 72], [164, 28, 62], [232, 18, 76], [296, 32, 64], [60, 54, 50], [136, 56, 44], [206, 56, 48], [268, 62, 42]],
  snow: [[34, 28, 46], [92, 20, 54], [152, 40, 38], [222, 24, 58], [284, 36, 50], [124, 60, 34], [252, 64, 36]],
};
function drawClouds(d, weather, allow, part) {
  const list = CLOUDS[weather];
  if (!list) return;
  const night = part === "night";
  const light = night ? [104, 120, 158] : weather === "rain" ? [148, 158, 178] : weather === "cloudy" ? [238, 243, 249] : [240, 245, 252];
  const shade = night ? [64, 78, 112] : weather === "rain" ? [98, 108, 128] : weather === "cloudy" ? [174, 186, 204] : [186, 199, 218];
  const hi = night ? [128, 144, 180] : weather === "rain" ? [172, 182, 200] : [255, 255, 255];
  const plot = (cx, cy, r, col) => {
    r = Math.max(1, Math.round(r));
    for (let yy = -r; yy <= r; yy++) {
      const hw = Math.floor(Math.sqrt(r * r - yy * yy));
      for (let xx = -hw; xx <= hw; xx++) {
        const x = cx + xx, y = cy + yy;
        if (x < 0 || x >= W || y < 0 || y >= H) continue;
        if (!allow(y * W + x)) continue;
        cloudMask[y * W + x] = 1;
        setPx(d, x, y, col);
      }
    }
  };
  const oval = (cx, cy, rx, ry, col) => {
    for (let yy = -Math.ceil(ry); yy <= Math.ceil(ry); yy++) {
      const k = 1 - (yy * yy) / (ry * ry + 0.001);
      if (k <= 0) continue;
      const w = Math.floor(rx * Math.sqrt(k));
      for (let xx = -w; xx <= w; xx++) {
        const x = cx + xx, y = cy + yy;
        if (x < 0 || x >= W || y < 0 || y >= H) continue;
        if (!allow(y * W + x)) continue;
        cloudMask[y * W + x] = 1;
        setPx(d, x, y, col);
      }
    }
  };
  for (const [cx, cy, w] of list) {
    const r = Math.max(4, Math.round(w * 0.22));
    // shaded belly first, then the light body and puffs, then a highlight
    oval(cx, cy + Math.round(r * 0.6), w * 0.48, Math.max(2, Math.round(r * 0.55)), shade);
    oval(cx, cy + Math.round(r * 0.15), w * 0.44, Math.max(2, Math.round(r * 0.58)), light);
    plot(cx - Math.round(w * 0.22), cy - Math.round(r * 0.2), Math.round(r * 0.66), light);
    plot(cx + Math.round(w * 0.05), cy - Math.round(r * 0.5), Math.round(r * 0.8), light);
    plot(cx + Math.round(w * 0.26), cy - Math.round(r * 0.12), Math.round(r * 0.6), light);
    oval(cx + Math.round(w * 0.02), cy - Math.round(r * 0.72), Math.max(1, Math.round(w * 0.14)), Math.max(1, Math.round(r * 0.2)), hi);
  }
}

// ---------- time-of-day grade ----------
const GRADE = {
  morning: { m: [1.04, 0.99, 0.90], a: [255, 220, 170], amt: 0.04 },
  day: { m: [1, 1, 1], a: [255, 255, 255], amt: 0 },
  evening: { m: [1.02, 0.80, 0.70], a: [255, 150, 90], amt: 0.08 },
  night: { m: [0.30, 0.38, 0.60], a: [6, 10, 22], amt: 0.06 },
};
const PARTS = ["morning", "day", "evening", "night"];
const WEATHERS = ["sun", "cloudy", "rain", "snow"];

for (const part of PARTS) for (const weather of WEATHERS) {
  const d = weatherBase(weather);
  // sky colour for this time of day
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!skyMask[i]) continue;
    const t = clamp(y / (GROUND_TOP - 6), 0, 1);
    const c = skyColor(part, weather, t);
    // keep a little of the base picture's own light variation
    const b = px(base, x, y);
    const k = clamp(lum(b) / 150, 0.85, 1.12);
    setPx(d, x, y, [c[0] * k, c[1] * k, c[2] * k]);
  }
  // clouds go in behind the mountains: only where the sky is open
  drawClouds(d, weather, (i) => skyMask[i] === 1, part);
  // grade the rest of the picture
  const gr = GRADE[part];
  for (let i = 0; i < W * H; i++) {
    if (skyMask[i]) continue;
    let c = [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]];
    c = mul(c, gr.m);
    if (gr.amt) c = mix(c, gr.a, gr.amt);
    d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2];
  }
  // baked stars in the night sky
  if (part === "night") {
    let s = 987654321;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 90; k++) {
      const x = Math.floor(rnd() * W), y = Math.floor(rnd() * (GROUND_TOP - 60));
      const i = y * W + x;
      if (!skyMask[i] || cloudMask[i] || lum(px(d, x, y)) > 95) continue;
      const bright = 190 + Math.floor(rnd() * 55);
      setPx(d, x, y, [bright, bright, Math.min(255, bright + 10)]);
      if (rnd() < 0.25) { setPx(d, Math.min(W - 1, x + 1), y, [bright - 40, bright - 30, bright - 10]); }
    }
  }
  // clean JPEG noise and snap to a small palette step
  for (let i = 0; i < W * H; i++) {
    for (let k = 0; k < 3; k++) d[i * 4 + k] = Math.min(255, Math.round(d[i * 4 + k] / 8) * 8);
    d[i * 4 + 3] = 255;
  }
  const name = `${part}_${weather}`;
  fs.writeFileSync(path.join(OUT, name + ".png"), encodePNG(W, H, d));
  console.log("bg", name, "done");
}

// ---------- contact sheet for a quick look (tools/bg_sheet.png) ----------
{
  const cw = W + 8, ch = H + 8;
  const sheet = new Uint8ClampedArray(4 * cw * 4 * ch * 4);
  sheet.fill(255);
  PARTS.forEach((part, row) => WEATHERS.forEach((weather, col) => {
    const img = decodePNG(path.join(OUT, `${part}_${weather}.png`));
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const sx0 = x + col * cw + 4, sy0 = y + row * ch + 4;
      const si = (y * W + x) * 4, di = (sy0 * (4 * cw) + sx0) * 4;
      sheet[di] = img.data[si]; sheet[di + 1] = img.data[si + 1]; sheet[di + 2] = img.data[si + 2]; sheet[di + 3] = 255;
    }
  }));
  fs.writeFileSync(path.resolve("tools/bg_sheet.png"), encodePNG(4 * cw, 4 * ch, sheet));
}

// ---------- 2x previews of the day looks (tools/bg_p_<weather>.png) ----------
for (const weather of WEATHERS) {
  const img = decodePNG(path.join(OUT, `day_${weather}.png`));
  const big = new Uint8ClampedArray(W * 2 * H * 2 * 4);
  for (let y = 0; y < H * 2; y++) for (let x = 0; x < W * 2; x++) {
    const si = (((y / 2) | 0) * W + ((x / 2) | 0)) * 4, di = (y * W * 2 + x) * 4;
    big[di] = img.data[si]; big[di + 1] = img.data[si + 1]; big[di + 2] = img.data[si + 2]; big[di + 3] = 255;
  }
  fs.writeFileSync(path.resolve(`tools/bg_p_${weather}.png`), encodePNG(W * 2, H * 2, big));
}
console.log("all done");
