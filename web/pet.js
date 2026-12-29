// Pixel Cat — PC demo of the ESP32 desk pet.
// Screen: 320x240. All logic is plain 2D drawing so it can move to the board later.

const W = 320, H = 240, GROUND_Y = 196, CAT_X = 160, CAT_Y = 202;
const cv = document.getElementById("screen");
const ctx = cv.getContext("2d");
ctx.imageSmoothingEnabled = false;

// ---------- sprites ----------
const SPRITE_NAMES = ["sit", "blink", "happy", "look_up", "stretch", "sleepy", "wet", "snowpile"];
const IMG = {};
// horizontal shift (px) so the cat body stays centered even with the tail on one side
const OX = { sit: 5, blink: 5, sleepy: 5, wet: 5, snowpile: 5, happy: 6, look_up: 6, stretch: 0 };
const SIT_LIKE = new Set(["sit", "blink", "happy", "sleepy", "wet", "snowpile"]);

// frame-by-frame animations (several pictures played fast), cut from the new sheets
const ANIMS = {
  wake: { n: 5, fps: 4, loop: false },          // sleepy -> awake (1.25 s)
  sleep_down: { n: 5, fps: 4, loop: false },    // awake -> curled asleep (1.25 s)
  clean_snow: { n: 6, fps: 6, loop: false },    // shake snow off, then clean (1 s)
  clean_wet: { n: 7, fps: 6, loop: false },     // shake water off, then clean (1.2 s)
  walk: { n: 6, fps: 7, loop: true },           // side-view walk to the right
};
const ANIM_KEYS = [];
for (const [a, cfg] of Object.entries(ANIMS)) for (let i = 1; i <= cfg.n; i++) ANIM_KEYS.push(a + "_" + i);

// pose-change animations (A -> B). Forward plays frames 2..n; backward plays n-1..2.
const TRANS = {
  sit_happy: { n: 4, fps: 6 }, sit_look: { n: 4, fps: 6 }, sit_sleepy: { n: 3, fps: 6 },   // sit_sleepy: the eyes-closed in-between is left out
  turn: { n: 5, fps: 6 }, snow_end: { n: 4, fps: 6 }, wet_end: { n: 4, fps: 6 },
  sleepy_fall: { n: 4, fps: 6 }, wake_end: { n: 4, fps: 6 }, snow_start: { n: 4, fps: 6 }, wet_start: { n: 4, fps: 6 },
};
const TRANS_KEYS = [];
for (const [a, cfg] of Object.entries(TRANS)) for (let i = 1; i <= cfg.n; i++) TRANS_KEYS.push(a + "_" + i);

const BG_PARTS = ["morning", "day", "evening", "night"];
const BG_WEATHERS = ["sun", "cloudy", "rain", "snow"];
const BG_KEYS = [];
for (const p of BG_PARTS) for (const w of BG_WEATHERS) BG_KEYS.push("bg_" + p + "_" + w);

function loadSprites() {
  const load = (key, src) => new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => { IMG[key] = im; res(); };
    im.onerror = () => rej(new Error("missing sprite " + src));
    im.src = src;
  });
  return Promise.all([
    ...SPRITE_NAMES.map((n) => load(n, "sprites/" + n + ".png")),
    ...ANIM_KEYS.map((k) => load(k, "sprites/anim/" + k + ".png")),
    ...TRANS_KEYS.map((k) => load(k, "sprites/anim/" + k + ".png")),
    ...BG_KEYS.map((k) => load(k, "sprites/bg/" + k.slice(3) + ".png")),
  ]);
}

// ---------- tiny helpers ----------
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [Math.round(lerp(a[0], b[0], t)), Math.round(lerp(a[1], b[1], t)), Math.round(lerp(a[2], b[2], t))];
const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
function seeded(seed) { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }
const rnd = seeded(4242);

// ---------- state ----------
const S = {
  power: true,
  timeMode: "real", manualPart: "day",                       // time: real clock in Kermanshah, or manual button
  weatherMode: "real", weather: "cloudy",                   // weather: real (Open-Meteo), or manual button
  real: null, fetching: false, nextWeather: 0,               // S.real = answer of the last real request
  part: "day",
  state: "boot", stateT: 0,
  idleT: 0, blinkUntil: 0, nextBlink: 0, nextLook: 9000,
  snow: 0, snowT: 0, wet: 0, wetT: 0,
  screenOff: false, drying: false,
  seq: null, seqIdx: 0,
  particles: [],
  flashUntil: 0,
  now: 0,
  catDx: 0, homeDx: 0,                 // catDx = where the cat is drawn, homeDx = its place on the ground
  walkTarget: 0, walkDir: 1, walkSpeed: 30, nextWalk: 0,
  trans: null, walkStop: false, walkThen: null,
};
const HALF_WALK = 84;                   // the cat can walk 84 px left or right from the center

// ---------- timings (all in ms unless the name says otherwise) ----------
// The Timing panel in index.html changes these numbers at once.
const T = {
  // sleep: [sleepy, sleep, screen off], counted from when the cat is awake and not touched
  daySleepy: 1800000, daySleep: 2100000, dayOff: 2700000,          // 30 / 35 / 45 minutes
  nightSleepy: 600000, nightSleep: 1500000, nightOff: 2100000,     // 10 / 25 / 35 minutes
  // weather on the cat: time for one more level (3 levels = fully covered)
  snowEvery: 15000, wetEvery: 15000,                               // full in 45 s
  // awake behaviour
  happyFor: 4500, lookUpFor: 14000,
  blinkEveryMin: 3000, blinkEveryMax: 6800, blinkFor: 150,
  autoLookFirst: 24000, autoLookMin: 10000, autoLookMax: 60000,
  autoWalkMin: 18000, autoWalkMax: 180000,
  autoWalkAfterMin: 120000, autoWalkAfterMax: 240000,
  walkSpeedMin: 26, walkSpeedMax: 34,                              // px per second
  walkDistMin: 48, walkDistMax: 112,                               // px
  // touch
  doubleTapMs: 330, singleTapDelay: 240,
  // time of day, hours 0-23
  hourMorning: 5, hourDay: 11, hourEvening: 17, hourNight: 19,
};
// rows of the Timing panel: [key, label, shown value = T[key] / mul, unit]
const TIMING_UI = [
  ["Sleep — day", [["daySleepy", "Sleepy after", 60000, "min"], ["daySleep", "Sleep after", 60000, "min"], ["dayOff", "Screen off after", 60000, "min"]]],
  ["Sleep — night", [["nightSleepy", "Sleepy after", 60000, "min"], ["nightSleep", "Sleep after", 60000, "min"], ["nightOff", "Screen off after", 60000, "min"]]],
  ["Weather on the cat", [["snowEvery", "New snow level every", 1000, "s"], ["wetEvery", "New water level every", 1000, "s"]]],
  ["Awake behaviour", [
    ["happyFor", "Happy pose stays", 1000, "s"], ["lookUpFor", "Look-up pose stays", 1000, "s"],
    ["blinkEveryMin", "Blink every (min)", 1000, "s"], ["blinkEveryMax", "Blink every (max)", 1000, "s"], ["blinkFor", "Blink lasts", 1000, "s"],
    ["autoLookFirst", "First look around", 1000, "s"], ["autoLookMin", "Look around every (min)", 1000, "s"], ["autoLookMax", "Look around every (max)", 1000, "s"],
    ["autoWalkMin", "First auto walk (min)", 1000, "s"], ["autoWalkMax", "First auto walk (max)", 1000, "s"],
    ["autoWalkAfterMin", "Next auto walk (min)", 1000, "s"], ["autoWalkAfterMax", "Next auto walk (max)", 1000, "s"],
    ["walkSpeedMin", "Walk speed (min)", 1, "px/s"], ["walkSpeedMax", "Walk speed (max)", 1, "px/s"],
    ["walkDistMin", "Walk distance (min)", 1, "px"], ["walkDistMax", "Walk distance (max)", 1, "px"],
  ]],
  ["Touch", [["doubleTapMs", "Double-tap window", 1, "ms"], ["singleTapDelay", "Single tap delay", 1, "ms"]]],
  ["Day time starts (hour)", [["hourMorning", "Morning starts", 1, "h"], ["hourDay", "Day starts", 1, "h"], ["hourEvening", "Evening starts", 1, "h"], ["hourNight", "Night starts", 1, "h"]]],
];

// ---------- place, real clock and real weather (Open-Meteo: free, no key) ----------
// Change the place here, or use the search API of Open-Meteo to find lat/lon/timezone.
const PLACE = { name: "Kermanshah", country: "Iran", lat: 34.31417, lon: 47.065, tz: "Asia/Tehran", utcOffset: 12600 };
const FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
  + "?latitude=" + PLACE.lat + "&longitude=" + PLACE.lon
  + "&current=weather_code,temperature_2m&forecast_days=1"
  + "&timezone=" + encodeURIComponent(PLACE.tz);
const WEATHER_REFRESH_OK = 10 * 60 * 1000;    // ask again after 10 minutes
const WEATHER_REFRESH_FAIL = 60 * 1000;       // ask again after 1 minute when it failed

// WMO weather code (Open-Meteo) -> one of our 4 weather pictures
function weatherFromCode(c) {
  if (c === 0 || c === 1) return "sun";                                  // clear, mainly clear
  if (c === 71 || c === 73 || c === 75 || c === 77 || c === 85 || c === 86) return "snow";
  if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82) || (c >= 95 && c <= 99)) return "rain";   // drizzle, rain, showers, thunder
  return "cloudy";                                                       // 2, 3, fog, mist, unknown
}

async function fetchWeather() {
  if (S.fetching) return;
  S.fetching = true;
  try {
    const res = await fetch(FORECAST_URL);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const j = await res.json();
    const cur = j.current || {};
    const code = Number(cur.weather_code);
    if (!isFinite(code) || cur.weather_code === null || cur.weather_code === undefined) throw new Error("no weather code");
    S.real = {
      weather: weatherFromCode(code),
      temp: typeof cur.temperature_2m === "number" && isFinite(cur.temperature_2m) ? Math.round(cur.temperature_2m) : null,
      offset: isFinite(j.utc_offset_seconds) ? j.utc_offset_seconds : PLACE.utcOffset,
      ok: true, err: "",
    };
    S.nextWeather = S.now + WEATHER_REFRESH_OK;
  } catch (e) {
    if (!S.real) S.real = { weather: "", temp: null, offset: PLACE.utcOffset, ok: false, err: "" };
    S.real.ok = false; S.real.err = String((e && e.message) || e);
    S.nextWeather = S.now + WEATHER_REFRESH_FAIL;
  }
  S.fetching = false;
}

// local hour at the place (0..24), from the UTC offset that came with the weather
function realHour() {
  const off = S.real ? S.real.offset : PLACE.utcOffset;
  return ((((Date.now() / 1000 + off) % 86400) + 86400) % 86400) / 3600;
}
function realClockText() {
  const off = S.real ? S.real.offset : PLACE.utcOffset;
  const mins = Math.floor(((((Date.now() / 1000 + off) % 86400) + 86400) % 86400) / 60);
  return String(Math.floor(mins / 60)).padStart(2, "0") + ":" + String(mins % 60).padStart(2, "0");
}
function partFromHour(h) {
  if (h >= T.hourMorning && h < T.hourDay) return "morning";
  if (h >= T.hourDay && h < T.hourEvening) return "day";
  if (h >= T.hourEvening && h < T.hourNight) return "evening";
  return "night";
}

const birds = [
  { x: 40, y: 54, sp: 11, ph: 0 }, { x: 64, y: 46, sp: 11, ph: 0.6 }, { x: 90, y: 60, sp: 11, ph: 1.2 },
  { x: 204, y: 72, sp: 9, ph: 2.0 }, { x: 230, y: 64, sp: 9, ph: 2.8 },
];
const butterflies = [
  { bx: 110, by: 152, ph: 0, c: [255, 236, 150] }, { bx: 216, by: 132, ph: 2.2, c: [250, 196, 224] },
  { bx: 282, by: 152, ph: 4.1, c: [190, 226, 255] },
];
const fireflies = [
  { bx: 66, by: 182, ph: 0 }, { bx: 104, by: 170, ph: 1.2 }, { bx: 198, by: 178, ph: 2.3 }, { bx: 246, by: 172, ph: 3.4 }, { bx: 288, by: 184, ph: 4.5 },
];
const PUDDLES = [
  { x: 88, y: 211, w: 38, ph: 0 }, { x: 236, y: 212, w: 44, ph: 0.45 }, { x: 164, y: 215, w: 30, ph: 0.8 },
];

const DROPS = [[-12, -56], [6, -72], [-4, -36], [14, -46], [-16, -24], [10, -28]];
const SNOW_STEPS = [
  [[-7, 5, 12, 3], [-4, 3, 6, 2]],                                  // level 1: light dusting
  [[-11, 6, 20, 4], [-8, 3, 14, 3], [-3, 10, 10, 2]],               // level 2: small pile
  null,                                                              // level 3: use the snowpile sprite
];
const HEART = ["0110110", "1111111", "1111111", "0111110", "0011100", "0001000"];
const ZED = ["11111", "00010", "00100", "01000", "11111"];

// ---------- rain / snow particles (drawn behind the cat) ----------
const rainDrops = [];
for (let i = 0; i < 72; i++) rainDrops.push({ x: rnd() * W, y: rnd() * H, sp: 220 + rnd() * 140, len: 6 + Math.floor(rnd() * 4) });
const snowFlakes = [];
for (let i = 0; i < 54; i++) snowFlakes.push({ x: rnd() * W, y: rnd() * H, sp: 14 + rnd() * 26, ph: rnd() * 6.28, big: rnd() < 0.4 });

// ---------- state machine ----------
function setState(name) { S.state = name; S.stateT = 0; S.seq = null; }

function transPlan(name, rev) {
  const cfg = TRANS[name];
  // forward: frames 2..n (ends on real B, which the next pose shows)
  // backward: frames n-1..2 (starts after real B, ends before real A)
  const count = rev ? cfg.n - 2 : cfg.n - 1;
  return { count, dur: count * 1000 / cfg.fps };
}
function startTrans(name, rev, then, flip) {
  setState("trans");
  S.blinkUntil = 0;
  S.trans = { name, rev: !!rev, flip: !!flip, t: 0, then };
}

function currentPart() {
  if (S.timeMode === "manual") return S.manualPart;
  return partFromHour(realHour());
}

function sleepLimits() {
  // [sleepy, sleep, screen off] in milliseconds (Timing panel: Sleep — day / night).
  return S.part === "night" ? [T.nightSleepy, T.nightSleep, T.nightOff] : [T.daySleepy, T.daySleep, T.dayOff];
}

// random number from a to b; works also when the two numbers are in wrong order
const rndBetween = (a, b) => a + Math.random() * Math.max(0, b - a);

// start the "look around" and automatic walk timers from now
function resetIdleTimers(now) {
  S.nextBlink = now + T.blinkEveryMin;
  S.nextLook = now + T.autoLookFirst;
  S.nextWalk = now + rndBetween(T.autoWalkMin, T.autoWalkMax);
}

function boot() {
  S.part = currentPart();
  S.snow = 0; S.wet = 0; S.snowT = 0; S.wetT = 0;
  S.screenOff = false; S.drying = false;
  S.catDx = 0; S.homeDx = 0;
  S.walkTarget = 0; S.walkDir = 1;
  S.trans = null; S.walkStop = false; S.walkThen = null;
  S.idleT = 0; resetIdleTimers(S.now);
  S.flashUntil = S.now + 140;
  setState("sleep");   // the cat is always asleep when the desk pet starts; tap it to wake up
}

function spawnHeart() {
  const cx = CAT_X + S.catDx;
  S.particles.push({ kind: "heart", x: cx + (Math.random() * 44 - 22), y: CAT_Y - 98, vx: (Math.random() - 0.5) * 8, vy: -20 - Math.random() * 12, life: 1000, max: 1000 });
}
function spawnShakeBits() {
  const snowy = S.drying === "snow";
  const cx = CAT_X + S.catDx;
  for (let i = 0; i < 3; i++) {
    S.particles.push({ kind: snowy ? "flake" : "drop", x: cx + (Math.random() * 50 - 25), y: CAT_Y - 30 - Math.random() * 50, vx: (Math.random() - 0.5) * 90, vy: -30 - Math.random() * 50, life: 450, max: 450 });
  }
}

function beginShake() {
  S.drying = S.snow > 0 ? "snow" : "wet";
  S.snow = 0; S.wet = 0; S.snowT = 0; S.wetT = 0;
  startTrans(S.drying === "snow" ? "snow_start" : "wet_start", false, () => setState("shake"));
}

// the shake sheets start from the sitting pose, so go back to sit first when needed
function requestShake() {
  if (S.state === "happy") return startTrans("sit_happy", true, beginShake);
  if (S.state === "look_up") return startTrans("sit_look", true, beginShake);
  if (S.state === "sleepy") return startTrans("sit_sleepy", true, beginShake);
  if (S.state === "walk") { if (!S.walkStop) { S.walkThen = beginShake; S.walkStop = true; } return; }
  if (S.state === "idle") beginShake();
}

// walk to a new place on the ground, then sit down there
function startWalk() {
  const cur = S.homeDx;
  const dir = Math.random() < 0.5 ? -1 : 1;
  let target = clamp(cur + dir * rndBetween(T.walkDistMin, T.walkDistMax), -HALF_WALK, HALF_WALK);
  if (Math.abs(target - cur) < 22) target = clamp(cur - dir * 56, -HALF_WALK, HALF_WALK);
  S.walkDir = target >= cur ? 1 : -1;
  S.walkTarget = target;
  S.walkSpeed = Math.max(1, rndBetween(T.walkSpeedMin, T.walkSpeedMax));   // speed 0 would walk forever
  S.nextWalk = S.now + rndBetween(T.autoWalkAfterMin, T.autoWalkAfterMax);   // automatic walks are rare; double-tap walks now
  S.walkStop = false; S.walkThen = null;
  startTrans("turn", false, () => setState("walk"), S.walkDir < 0);
}

function requestWalk() {
  if (S.state === "happy") return startTrans("sit_happy", true, startWalk);
  if (S.state === "look_up") return startTrans("sit_look", true, startWalk);
  if (S.state === "sleepy") return startTrans("sit_sleepy", true, startWalk);
  if (S.state === "idle") startWalk();
}

function singleTap() {
  if (!S.power) return;
  S.idleT = 0;
  if (S.state === "sleep" || S.state === "fall") { setState("wake"); resetIdleTimers(S.now); return; }   // tap = wake up (also in the middle of falling asleep)
  if (S.state === "trans" || S.state === "seq" || S.state === "wake" || S.state === "shake") return;
  if (S.snow > 0 || S.wet > 0) { requestShake(); return; }
  if (S.state === "walk") {
    if (!S.walkStop) { S.walkThen = () => startTrans("sit_happy", false, () => setState("happy")); S.walkStop = true; }
    return;
  }
  if (S.state === "idle") { startTrans("sit_happy", false, () => setState("happy")); return; }
  if (S.state === "sleepy") { startTrans("sit_sleepy", true, () => setState("idle")); return; }
}

function doubleTap() {
  if (!S.power) return;
  if (S.state === "seq" || S.state === "wake" || S.state === "fall" || S.state === "sleep" || S.state === "sleepy" || S.state === "trans" || S.state === "shake") return;
  S.idleT = 0;
  if (S.snow > 0 || S.wet > 0) { requestShake(); return; }
  requestWalk();                            // double-tap = the cat goes for a walk
}

let singleTimer = 0, lastTapAt = -1e9;
function onPointerDown(e) {
  if (e) e.preventDefault();
  if (!S.power) return;
  if (S.now - lastTapAt < T.doubleTapMs) { // second tap = double tap
    clearTimeout(singleTimer); singleTimer = 0; lastTapAt = -1e9;
    doubleTap();
    return;
  }
  lastTapAt = S.now;
  if (S.screenOff) { S.screenOff = false; S.idleT = 0; setState("wake"); resetIdleTimers(S.now); return; }
  if (S.state === "seq" || S.state === "wake") return;
  singleTimer = setTimeout(() => { singleTimer = 0; singleTap(); }, T.singleTapDelay);
}

function update(dt) {
  S.stateT += dt;
  const part = currentPart();
  S.part = part;
  if (S.weatherMode === "real" && S.real && S.real.weather) S.weather = S.real.weather;

  // --- timed states ---
  if (S.state === "trans") {
    if (!S.trans) setState("idle");             // safety: never stay stuck in "changing pose"
    else {
      S.trans.t += dt;
      if (S.trans.t >= transPlan(S.trans.name, S.trans.rev).dur) {
        const then = S.trans.then; S.trans = null;
        if (typeof then === "function") then(); else setState("idle");
      }
    }
  } else if (S.state === "seq") {
    const st = S.seq.steps[S.seqIdx];
    if (S.stateT >= st[1]) {
      S.seqIdx++; S.stateT = 0;
      if (S.seqIdx >= S.seq.steps.length) {
        const end = S.seq.end;
        const lastSprite = S.seq.steps[S.seq.steps.length - 1][0];
        S.seq = null;
        if (end === "sleep") setState("sleep");
        else if (lastSprite === "happy") startTrans("sit_happy", true, () => setState("idle"));
        else if (lastSprite === "look_up") startTrans("sit_look", true, () => setState("idle"));
        else setState("idle");
      }
    }
  } else if (S.state === "happy") {
    if (S.stateT > T.happyFor) startTrans("sit_happy", true, () => setState("idle"));
  } else if (S.state === "look_up") {
    if (S.stateT > T.lookUpFor) startTrans("sit_look", true, () => setState("idle"));
  } else if (S.state === "wake") {
    if (S.stateT >= ANIMS.wake.n * 1000 / ANIMS.wake.fps) startTrans("wake_end", false, () => setState("idle"));
  } else if (S.state === "shake") {
    const a = S.drying === "snow" ? ANIMS.clean_snow : ANIMS.clean_wet;
    if (S.stateT > a.n * 1000 / a.fps) startTrans(S.drying === "snow" ? "snow_end" : "wet_end", false, () => { S.drying = false; setState("idle"); });
  } else if (S.state === "fall") {
    if (S.stateT >= ANIMS.sleep_down.n * 1000 / ANIMS.sleep_down.fps) setState("sleep");
  } else if (S.state === "walk") {
    if (!S.walkStop) {
      const step = S.walkSpeed * dt / 1000;
      const left = S.walkTarget - S.homeDx;
      if (Math.abs(left) <= step) { S.homeDx = S.walkTarget; S.walkStop = true; }
      else S.homeDx += Math.sign(left) * step;
      S.catDx = S.homeDx;
    }
    if (S.walkStop) {
      const f = Math.floor(S.stateT * ANIMS.walk.fps / 1000);
      if (f > 0 && f % ANIMS.walk.n === 0) {          // walk_6 was shown last
        const then = S.walkThen;
        S.walkThen = null;
        startTrans("turn", true, () => { if (then) then(); else setState("idle"); }, S.walkDir < 0);
      }
    }
  }
  if (S.state !== "walk") {
    if (Math.abs(S.catDx - S.homeDx) < 0.3) S.catDx = S.homeDx; else S.catDx += (S.homeDx - S.catDx) * Math.min(1, dt / 160);
  }

  // --- idle: timers, blink, look around, sleep ---
  if (S.state === "idle" || S.state === "sleepy" || S.state === "sleep" || S.state === "fall") {
    S.idleT += dt;
    if (S.now >= S.nextBlink) { S.blinkUntil = S.now + T.blinkFor; S.nextBlink = S.now + rndBetween(T.blinkEveryMin, T.blinkEveryMax); }
    // weather build-up on the cat
    if (S.weather === "rain" && S.wet < 3) { S.wetT += dt; if (S.wetT > T.wetEvery) { S.wetT = 0; S.wet++; } }
    else if (S.weather === "snow" && S.snow < 3) { S.snowT += dt; if (S.snowT > T.snowEvery) { S.snowT = 0; S.snow++; } }
    const [tSleepy, tSleep, tOff] = sleepLimits();
    if (S.state === "idle") {
      if (S.idleT > tSleepy) startTrans("sit_sleepy", false, () => setState("sleepy"));
      else if (S.wet < 3 && S.snow < 3 && (S.weather === "rain" || S.weather === "snow") && S.part !== "night" && S.now > S.nextLook) {
        S.nextLook = S.now + rndBetween(T.autoLookMin, T.autoLookMax);
        startTrans("sit_look", false, () => setState("look_up"));
      } else if (S.part !== "night" && S.snow === 0 && S.wet === 0 && S.now > S.nextWalk) {
        startWalk();
      }
    } else if (S.state === "sleepy") {
      if (S.idleT > tSleep) startTrans("sleepy_fall", false, () => setState("fall"));
    } else if (S.state === "sleep") {
      if (S.idleT > tOff) S.screenOff = true;
    }
  }

  // --- ambient particles ---
  if (S.weather === "rain") {
    for (const d of rainDrops) {
      d.y += d.sp * dt / 1000; d.x -= d.sp * 0.18 * dt / 1000;
      if (d.y > GROUND_Y + 2) {
        S.particles.push({ kind: "splash", x: Math.round(d.x), y: GROUND_Y + 2 + Math.floor(Math.random() * 3), life: 180, max: 180 });
        d.y = -d.len; d.x = Math.random() * (W + 30);
      }
      if (d.x < -4) d.x += W + 8;
    }
  } else if (S.weather === "snow") {
    for (const f of snowFlakes) {
      f.y += f.sp * dt / 1000; f.ph += dt / 700;
      if (f.y > GROUND_Y + 2) { f.y = -3; f.x = Math.random() * W; }
    }
  }
  // --- overlay particles ---
  if (S.state === "happy" || (S.state === "seq" && currentSeqSprite() === "happy")) {
    if (!S._heartT || S.now - S._heartT > 240) { S._heartT = S.now; spawnHeart(); }
  }
  if (S.state === "shake" && S.stateT < (S.drying === "snow" ? 500 : 660) && S.now - (S._shakeT || 0) > 70) { S._shakeT = S.now; spawnShakeBits(); }
  for (let i = S.particles.length - 1; i >= 0; i--) {
    const p = S.particles[i];
    p.life -= dt;
    if (p.life <= 0) { S.particles.splice(i, 1); continue; }
    if (p.kind !== "splash") {
      const g = (p.kind === "heart" || p.kind === "spark") ? 0 : 190;
      p.x += p.vx * dt / 1000; p.y += p.vy * dt / 1000; p.vy += g * dt / 1000;
    }
  }
}

function currentSeqSprite() {
  if (S.state !== "seq" || !S.seq) return null;
  return S.seq.steps[S.seqIdx][0];
}

// ---------- scene drawing ----------
function drawDisc(cx, cy, r, color) {
  ctx.fillStyle = color;
  for (let dy = -r; dy <= r; dy++) {
    const w = Math.floor(Math.sqrt(r * r - dy * dy));
    ctx.fillRect(cx - w, cy + dy, 2 * w + 1, 1);
  }
}

function drawOval(cx, cy, rx, ry, color) {
  ctx.fillStyle = color;
  for (let dy = -Math.ceil(ry); dy <= Math.ceil(ry); dy++) {
    const k = 1 - (dy * dy) / (ry * ry + 0.001);
    if (k <= 0) continue;
    const w = Math.floor(rx * Math.sqrt(k));
    ctx.fillRect(Math.round(cx - w), Math.round(cy + dy), 2 * w + 1, 1);
  }
}

function drawSunRays(cx, cy, r, color, now, strength) {
  ctx.fillStyle = color;
  for (let i = 0; i < 12; i++) {
    const a = now / 11000 + i * Math.PI / 6;
    const long = i % 2 === 0;
    const end = long ? 18 : 11;
    for (let rr = r + 6; rr < r + 6 + end; rr += 2) {
      const t = (rr - r - 6) / end;
      ctx.globalAlpha = strength * (1 - t);
      ctx.fillRect(Math.round(cx + Math.cos(a) * rr), Math.round(cy + Math.sin(a) * rr), 2, 2);
    }
  }
  ctx.globalAlpha = 1;
}

function drawBirds(now) {
  ctx.fillStyle = S.part === "evening" ? "rgba(80,54,74,0.85)" : "rgba(44,66,96,0.82)";
  for (const b of birds) {
    const x = Math.round(((b.x - now / 1000 * b.sp) % 380 + 380) % 380 - 30);
    const y = Math.round(b.y - 18 + Math.sin(now / 1300 + b.ph) * 4);
    const up = Math.sin(now / 190 + b.ph) > 0;
    ctx.fillRect(x, y, 3, 1);
    if (up) {
      ctx.fillRect(x - 4, y - 2, 2, 1); ctx.fillRect(x - 2, y - 1, 2, 1);
      ctx.fillRect(x + 4, y - 2, 2, 1); ctx.fillRect(x + 3, y - 1, 2, 1);
    } else {
      ctx.fillRect(x - 4, y + 2, 2, 1); ctx.fillRect(x - 2, y + 1, 2, 1);
      ctx.fillRect(x + 4, y + 2, 2, 1); ctx.fillRect(x + 3, y + 1, 2, 1);
    }
  }
}

function drawButterflies(now) {
  for (const b of butterflies) {
    const x = Math.round(b.bx + Math.sin(now / 1900 + b.ph) * 34);
    const y = Math.round(b.by + Math.sin(now / 1100 + b.ph * 2) * 12);
    const open = Math.sin(now / 110 + b.ph) > 0;
    ctx.fillStyle = "rgba(40,40,60,0.85)";
    ctx.fillRect(x, y - 1, 1, 3);
    ctx.fillRect(x, y - 3, 1, 1); ctx.fillRect(x - 2, y - 4, 1, 1);
    ctx.fillStyle = rgb(b.c);
    if (open) {
      ctx.fillRect(x - 4, y - 2, 3, 2); ctx.fillRect(x - 3, y, 2, 2);
      ctx.fillRect(x + 2, y - 2, 3, 2); ctx.fillRect(x + 2, y, 2, 2);
      ctx.fillStyle = rgb(mix3(b.c, [255, 255, 255], 0.5));
      ctx.fillRect(x - 4, y - 2, 1, 1); ctx.fillRect(x + 4, y - 2, 1, 1);
    } else {
      ctx.fillRect(x - 1, y - 4, 1, 4); ctx.fillRect(x + 1, y - 4, 1, 4);
    }
  }
}

function drawFireflies(now) {
  for (const f of fireflies) {
    const x = Math.round(f.bx + Math.sin(now / 2100 + f.ph) * 16);
    const y = Math.round(f.by + Math.sin(now / 1500 + f.ph * 2) * 9);
    const a = Math.max(0, Math.sin(now / 700 + f.ph * 3));
    drawDisc(x, y, 3, `rgba(190,240,120,${(0.10 * a).toFixed(2)})`);
    drawDisc(x, y, 2, `rgba(210,255,150,${(0.26 * a).toFixed(2)})`);
    ctx.fillStyle = `rgba(244,255,180,${(0.35 + 0.65 * a).toFixed(2)})`;
    ctx.fillRect(x, y, 2, 2);
  }
}

function drawPuddles(now) {
  for (const p of PUDDLES) {
    drawOval(p.x, p.y + 2, p.w / 2, 3, "rgba(38,58,88,0.55)");
    drawOval(p.x, p.y, p.w / 2 - 3, 2, "rgba(96,126,162,0.8)");
    drawOval(p.x - Math.round(p.w * 0.12), p.y - 1, Math.max(2, Math.round(p.w * 0.2)), 1, "rgba(196,216,238,0.65)");
    const k = (now / 1600 + p.ph) % 1;
    const rw = 5 + k * (p.w * 0.55);
    ctx.fillStyle = `rgba(226,240,252,${(0.65 * (1 - k)).toFixed(2)})`;
    ctx.fillRect(Math.round(p.x - rw / 2), p.y - 1, 5, 1);
    ctx.fillRect(Math.round(p.x + rw / 2 - 5), p.y - 1, 5, 1);
  }
}

function drawSunOrMoon(now) {
  const part = S.part, weather = S.weather;
  if (part === "night") {
    // a shooting star now and then in the open top sky
    const tp = now % 14000;
    if (tp < 650 && weather !== "rain" && weather !== "snow") {
      const k = tp / 650;
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = `rgba(255,255,240,${(0.9 * (1 - k) * (1 - i / 8)).toFixed(2)})`;
        ctx.fillRect(Math.round(34 + k * 96 - i * 4), Math.round(10 + k * 26 - i * 2), i < 3 ? 2 : 1, i < 3 ? 2 : 1);
      }
    }
    // moon behind the clouds (baked picture has stars already)
    const mx = 262, my = 28, mr = 12;
    const a = weather === "sun" ? 1 : weather === "cloudy" ? 0.85 : weather === "snow" ? 0.5 : 0.3;
    ctx.globalAlpha = a;
    drawDisc(mx, my, mr + 15, "rgba(232,238,214,0.06)");
    drawDisc(mx, my, mr + 8, "rgba(232,238,214,0.10)");
    drawDisc(mx, my, mr, "rgb(232,238,214)");
    drawDisc(mx + 4, my - 3, mr - 5, "rgb(198,208,198)");
    ctx.globalAlpha = 1;
    ctx.fillStyle = "rgba(206,214,196," + (0.75 * a).toFixed(2) + ")";
    ctx.fillRect(mx - 7, my + 1, 4, 3); ctx.fillRect(mx - 1, my + 6, 3, 2); ctx.fillRect(mx - 8, my - 4, 2, 2);
  } else {
    const sp = part === "morning" ? [56, 26, 12] : part === "day" ? [262, 24, 13] : [62, 32, 15];
    const col = part === "evening" ? [255, 164, 88] : part === "morning" ? [255, 236, 172] : [255, 240, 150];
    const a = weather === "sun" ? 1 : weather === "cloudy" ? 0.5 : weather === "snow" ? 0.35 : 0.22;
    ctx.globalAlpha = a;
    drawDisc(sp[0], sp[1], sp[2] + 16, rgb(col, 0.12));
    drawDisc(sp[0], sp[1], sp[2] + 8, rgb(col, 0.18));
    drawDisc(sp[0], sp[1], sp[2], rgb(col));
    drawDisc(sp[0] - 2, sp[1] - 2, Math.max(2, sp[2] - 6), rgb(mix3(col, [255, 255, 255], 0.45)));
    ctx.globalAlpha = 1;
    if (weather === "sun" || weather === "cloudy") drawSunRays(sp[0], sp[1], sp[2], rgb(col), now, weather === "sun" ? 0.5 : 0.16);
  }
}

function drawScene() {
  const now = S.now, weather = S.weather, night = S.part === "night";
  // 320x240 picture for this time of day and weather (tools/make_bg.mjs builds them)
  const bg = IMG["bg_" + S.part + "_" + weather];
  if (bg) ctx.drawImage(bg, 0, 0);
  else { ctx.fillStyle = "#5aa0d8"; ctx.fillRect(0, 0, W, H); }

  drawSunOrMoon(now);

  // little flying things
  if (night) { if (weather === "sun" || weather === "cloudy") drawFireflies(now); }
  else if (weather === "sun" || weather === "cloudy") { drawBirds(now); drawButterflies(now); }

  // rain: puddles with small ripples on the wet path
  if (weather === "rain") drawPuddles(now);

  // rain / snow in front of the picture, behind the cat
  if (weather === "rain") {
    for (let i = 0; i < rainDrops.length; i++) {
      const d = rainDrops[i];
      const x = Math.round(d.x), y = Math.round(d.y);
      if (i % 3 === 0) { ctx.fillStyle = "rgba(196,214,238,0.38)"; ctx.fillRect(x, y, 1, Math.max(3, d.len - 3)); }
      else { ctx.fillStyle = "rgba(206,222,244,0.78)"; ctx.fillRect(x, y, 1, d.len); ctx.fillRect(x - 1, y + d.len, 1, 2); }
    }
  } else if (weather === "snow") {
    for (const f of snowFlakes) {
      const x = Math.round(f.x + Math.sin(f.ph) * 7), y = Math.round(f.y);
      ctx.fillStyle = "rgba(255,255,255,0.92)";
      ctx.fillRect(x, y, f.big ? 2 : 1, f.big ? 2 : 1);
      if (f.big) {
        ctx.fillStyle = "rgba(255,255,255,0.45)";
        ctx.fillRect(x - 1, y, 1, 1); ctx.fillRect(x + 2, y, 1, 1);
      }
    }
  }
}

// ---------- cat + overlays ----------
function animFrame(name, t) {
  const a = ANIMS[name];
  let i = Math.floor(t / (1000 / a.fps));
  i = a.loop ? i % a.n : Math.min(i, a.n - 1);
  return IMG[name + "_" + (i + 1)];
}

// what picture to draw now: an old single sprite (name) or a frame of an animation
function transFrame() {
  const t = S.trans, cfg = TRANS[t.name];
  const plan = transPlan(t.name, t.rev);
  const k = Math.min(plan.count - 1, Math.floor(t.t * cfg.fps / 1000));
  const idx = t.rev ? cfg.n - 1 - k : k + 2;
  return { img: IMG[t.name + "_" + idx], name: "anim", flip: t.flip };
}

function catPose() {
  if (S.state === "trans" && S.trans) return transFrame();
  switch (S.state) {
    case "seq": { const n = currentSeqSprite(); return { img: IMG[n], name: n }; }
    case "idle": {
      let n = "sit";
      if (S.wet >= 3) n = "wet";
      else if (S.snow >= 3) n = "snowpile";
      else if (S.now < S.blinkUntil) n = "blink";
      return { img: IMG[n], name: n };
    }
    case "sleepy": { const n = S.wet >= 3 ? "wet" : "sleepy"; return { img: IMG[n], name: n }; }
    case "happy": return { img: IMG.happy, name: "happy" };
    case "look_up": return { img: IMG.look_up, name: "look_up" };
    case "wake": return { img: animFrame("wake", S.stateT), name: "anim" };
    case "fall": return { img: animFrame("sleep_down", S.stateT), name: "anim" };
    case "sleep": return { img: animFrame("sleep_down", 1e9), name: "sleep" };
    case "shake": return { img: animFrame(S.drying === "snow" ? "clean_snow" : "clean_wet", S.stateT), name: "anim" };
    case "walk": return { img: animFrame("walk", S.stateT), name: "anim", flip: S.walkDir < 0 };
    default: return { img: IMG.sit, name: "sit" };
  }
}

function drawSnowLayers(level, cx) {
  const steps = SNOW_STEPS[clamp(level, 0, 2)];
  if (!steps) return;
  const hx = cx - 2, hy = CAT_Y - 88 + 2;
  for (const [dx, dy, w, h] of steps) {
    ctx.fillStyle = "rgba(190,210,235,0.95)";
    ctx.fillRect(hx + dx, hy + dy + h - 1, w, 1);          // shadow line
    ctx.fillStyle = "rgba(246,250,255,1)";
    ctx.fillRect(hx + dx, hy + dy, w, h - 1);              // snow
  }
}

function drawCat() {
  const pose = catPose();
  const img = pose.img;
  if (!img) return;
  const name = pose.name;
  const cx = Math.round(CAT_X + S.catDx);
  let dy = 0;
  if (SIT_LIKE.has(name)) dy = Math.sin(S.now / 650) > 0 ? 0 : -1;
  else if (name === "sleep") dy = Math.sin(S.now / 1150) > 0 ? 0 : -1;
  else if (name === "look_up") dy = Math.sin(S.now / 850) > 0 ? 0 : -1;

  const x = cx - Math.round(img.width / 2) + (OX[name] || 0);
  const y = Math.round(CAT_Y - img.height + dy);
  // soft contact shadow on the ground
  if (name !== "sleep" && name !== "stretch") {
    ctx.fillStyle = "rgba(0,0,0,0.16)";
    ctx.fillRect(cx - 24, CAT_Y - 2, 48, 4);
    ctx.fillRect(cx - 18, CAT_Y + 2, 36, 2);
  }
  if (pose.flip) {
    ctx.save(); ctx.translate(x + img.width, 0); ctx.scale(-1, 1);
    ctx.drawImage(img, 0, y);
    ctx.restore();
  } else {
    ctx.drawImage(img, x, y);
  }

  // snow layers on the head (levels 1–2; level 3 uses the snowpile sprite)
  if (S.state === "idle" && S.snow > 0 && S.snow < 3) drawSnowLayers(S.snow, cx);

  // water drops on the fur (levels 1–2; level 3 uses the wet sprite)
  const wetSit = (S.state === "idle" || S.state === "sleepy") && S.wet > 0 && S.wet < 3;
  if (wetSit) {
    const n = S.wet === 1 ? 2 : 5;
    for (let i = 0; i < n; i++) {
      const [dx, dyy] = DROPS[i];
      ctx.fillStyle = "rgba(160,205,240,0.95)";
      ctx.fillRect(cx + dx, CAT_Y + dyy, 2, 3);
      ctx.fillStyle = "rgba(225,240,255,0.9)";
      ctx.fillRect(cx + dx, CAT_Y + dyy, 1, 1);
    }
  }

  // Zzz while sleeping
  if (name === "sleep") {
    for (let i = 0; i < 3; i++) {
      const phase = ((S.now / 1600 + i / 3) % 1);
      const alpha = Math.sin(phase * Math.PI);
      const zx = cx + 26 + i * 11 + Math.round(phase * 6);
      const zy = CAT_Y - 66 - i * 9 - Math.round(phase * 14);
      ctx.fillStyle = `rgba(225,235,255,${(alpha * 0.9).toFixed(2)})`;
      for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) if (ZED[r][c] === "1") ctx.fillRect(zx + c * 2, zy + r * 2, 2, 2);
    }
  }
}

function drawParticles() {
  for (const p of S.particles) {
    const t = p.life / p.max;
    if (p.kind === "splash") {
      ctx.fillStyle = `rgba(205,222,245,${(t * 0.9).toFixed(2)})`;
      ctx.fillRect(p.x - 3 - Math.round((1 - t) * 5), p.y - Math.round((1 - t) * 3), 1, 1);
      ctx.fillRect(p.x + 3 + Math.round((1 - t) * 5), p.y - Math.round((1 - t) * 3), 1, 1);
      ctx.fillRect(p.x, p.y - Math.round((1 - t) * 5), 1, 1);
    } else if (p.kind === "heart") {
      ctx.fillStyle = `rgba(255,110,140,${Math.min(1, t * 1.6).toFixed(2)})`;
      for (let r = 0; r < HEART.length; r++) for (let c = 0; c < 7; c++) if (HEART[r][c] === "1") ctx.fillRect(Math.round(p.x) + c * 2, Math.round(p.y) + r * 2, 2, 2);
    } else if (p.kind === "spark") {
      const x = Math.round(p.x), y = Math.round(p.y);
      ctx.fillStyle = `rgba(255,232,130,${Math.min(1, t * 1.6).toFixed(2)})`;
      ctx.fillRect(x - 2, y, 5, 1); ctx.fillRect(x, y - 2, 1, 5);
    } else if (p.kind === "drop") {
      ctx.fillStyle = `rgba(170,212,245,${Math.min(1, t * 1.5).toFixed(2)})`;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), 2, 3);
    } else if (p.kind === "flake") {
      ctx.fillStyle = `rgba(255,255,255,${Math.min(1, t * 1.5).toFixed(2)})`;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), 2, 2);
    }
  }
}

function render() {
  if (!S.power) { ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H); return; }
  if (S.screenOff) { ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H); return; }

  drawScene();
  drawCat();
  drawParticles();

  // tiny power-on flash
  if (S.flashUntil > S.now) { ctx.fillStyle = `rgba(255,255,255,${(0.55 * (S.flashUntil - S.now) / 140).toFixed(2)})`; ctx.fillRect(0, 0, W, H); }
}

// ---------- main loop ----------
let last = 0;
function frame(now) {
  const dt = Math.min(50, now - last || 16);
  last = now;
  S.now = now;
  if (S.power && now >= S.nextWeather) fetchWeather();
  if (S.power) update(dt);
  render();
  updateStatus();
  requestAnimationFrame(frame);
}

// ---------- UI ----------
const statusEl = document.getElementById("status");
const STATE_TEXT = { boot: "booting", idle: "awake", sleepy: "sleepy", sleep: "sleeping", happy: "happy", look_up: "watching the sky", shake: "shaking off water/snow", seq: "wake-up show", wake: "waking up", fall: "falling asleep", walk: "walking around", trans: "changing pose" };
let lastStatus = 0;
function updateStatus() {
  if (S.now - lastStatus < 200) return;
  lastStatus = S.now;
  let line = `<b>${S.power ? (S.screenOff ? "screen off (tap to wake)" : STATE_TEXT[S.state] || S.state) : "power off"}</b><br>`;
  line += `time: ${S.part} · weather: ${S.weather}<br>`;
  if (S.timeMode === "real" || S.weatherMode === "real") {
    let live;
    if (!S.real) live = `${PLACE.name} · loading weather...`;
    else if (S.real.ok) live = `${PLACE.name} ${realClockText()} · ${S.real.temp !== null ? S.real.temp + "°C · " : ""}live: ${S.real.weather}`;
    else live = `${PLACE.name} ${realClockText()} · weather offline (try again in 1 min)`;
    line += live + "<br>";
  }
  line += `snow on cat: ${S.snow}/3 · water on cat: ${S.wet}/3`;
  statusEl.innerHTML = line;
}

function bindUI() {
  const setOn = (row, btn) => { for (const b of row.querySelectorAll("button")) b.classList.toggle("on", b === btn); };
  const timeRow = document.getElementById("time-row");
  const weatherRow = document.getElementById("weather-row");
  timeRow.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    setOn(timeRow, b);
    const v = b.dataset.time;
    if (v === "real") S.timeMode = "real"; else { S.timeMode = "manual"; S.manualPart = v; }
  });
  weatherRow.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    setOn(weatherRow, b);
    const w = b.dataset.weather;
    if (w === "real") S.weatherMode = "real";
    else {
      S.weatherMode = "manual"; S.weather = w;
      if (w === "rain") S.wetT = 0; else if (w === "snow") S.snowT = 0;
    }
  });
  const pOn = document.getElementById("p-on"), pOff = document.getElementById("p-off");
  pOn.addEventListener("click", () => {
    if (S.power) return;
    S.power = true; pOn.classList.add("on"); pOff.classList.remove("on"); boot();
  });
  pOff.addEventListener("click", () => {
    if (!S.power) return;
    S.power = false; pOff.classList.add("on"); pOn.classList.remove("on");
  });
  // Timing panel: one number box for each timing in T.
  const timingEl = document.getElementById("timing");
  for (const [groupName, rows] of TIMING_UI) {
    const g = document.createElement("div"); g.className = "tgroup";
    const h = document.createElement("h3"); h.textContent = groupName; g.appendChild(h);
    for (const [key, label, mul, unit] of rows) {
      const row = document.createElement("label"); row.className = "trow";
      const name = document.createElement("span"); name.textContent = label;
      const wrap = document.createElement("span");
      const inp = document.createElement("input");
      inp.type = "number"; inp.min = "0"; inp.step = "any";
      const show = () => { inp.value = String(Math.round((T[key] / mul) * 1000) / 1000); };
      show();
      inp.addEventListener("change", () => {
        const v = parseFloat(inp.value);
        if (!isFinite(v) || v < 0) { show(); return; }
        T[key] = v * mul; show();
      });
      const u = document.createElement("span"); u.className = "unit"; u.textContent = unit;
      wrap.appendChild(inp); wrap.appendChild(u);
      row.appendChild(name); row.appendChild(wrap);
      g.appendChild(row);
    }
    timingEl.appendChild(g);
  }
  cv.addEventListener("pointerdown", onPointerDown);
}

loadSprites().then(() => { bindUI(); boot(); requestAnimationFrame(frame); })
  .catch((err) => { document.getElementById("status").textContent = "Error: " + err.message; });
