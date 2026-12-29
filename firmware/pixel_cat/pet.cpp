// Pet logic. Same behaviour as the browser demo (web/pet.js).
// No drawing here: see art.cpp.
#include "pet.h"
#include <Arduino.h>
#include <math.h>

// ---------- timing table ----------
Timings T = {
  // sleep: [sleepy, sleep, screen off] after the last touch (day / night)
  1800000, 2100000, 2700000,          // day   30 / 35 / 45 minutes
  600000, 1500000, 2100000,           // night 10 / 25 / 35 minutes
  // weather on the cat: time for one more level (3 levels = fully covered)
  15000, 15000,
  // awake behaviour
  4500, 14000,
  3000, 6800, 150,
  24000, 10000, 60000,
  18000, 180000,
  120000, 240000,
  26, 34, 48, 112,                    // walk speed px/s, walk distance px
  // touch
  330, 240,
  // time of day, hours 0-23
  5, 11, 17, 19,
};

// animation and pose-change table (same numbers as ANIMS and TRANS in web/pet.js)
const AnimCfg ANIMS_CFG[AN_COUNT] = {
  {5, 4, false},   // AN_WAKE
  {5, 4, false},   // AN_SLEEP_DOWN
  {6, 6, false},   // AN_CLEAN_SNOW
  {7, 6, false},   // AN_CLEAN_WET
  {6, 7, true},    // AN_WALK
  {4, 6, false},   // AN_SIT_HAPPY
  {4, 6, false},   // AN_SIT_LOOK
  {3, 6, false},   // AN_SIT_SLEEPY
  {5, 6, false},   // AN_TURN
  {4, 6, false},   // AN_SNOW_END
  {4, 6, false},   // AN_WET_END
  {4, 6, false},   // AN_SLEEPY_FALL
  {4, 6, false},   // AN_WAKE_END
  {4, 6, false},   // AN_SNOW_START
  {4, 6, false},   // AN_WET_START
};

PetData S;
RainDrop rainDrops[N_RAIN];
SnowFlake snowFlakes[N_SNOW];

// ---------- place and clock ----------
static const int32_t PLACE_UTC_OFFSET = 12600;   // Kermanshah, UTC+3:30
static bool clockValid = false;
static uint32_t clockEpoch = 0;                  // UTC seconds at clockMs
static uint32_t clockMs = 0;
static int32_t utcOffset = PLACE_UTC_OFFSET;

// ---------- small helpers ----------
static inline float clampf(float v, float a, float b) { return v < a ? a : (v > b ? b : v); }
static inline float rnd01() { return (float)random(0, 10000) / 10000.0f; }
static inline float rndBetween(float a, float b) { return a + rnd01() * (b - a > 0 ? b - a : 0); }
static inline uint32_t rndBetweenU(uint32_t a, uint32_t b) { return a + (uint32_t)random(0, 10000) * (b > a ? b - a : 0) / 10000; }

// seeded random for the starting positions of rain and snow (same as the demo)
static uint32_t seedState = 4242;
static float seededRnd() { seedState = (uint32_t)((uint64_t)seedState * 16807ULL % 2147483647ULL); return (float)seedState / 2147483647.0f; }

// ---------- clock and weather ----------
static float realHour() {
  if (!clockValid) return 12.0f;     // no clock yet: show daytime
  uint32_t sec = clockEpoch + (millis() - clockMs) / 1000;
  uint32_t local = (uint32_t)((int64_t)sec + utcOffset);
  return (float)(local % 86400) / 3600.0f;
}

static uint8_t partFromHour(float h) {
  if (h >= T.hourMorning && h < T.hourDay) return PART_MORNING;
  if (h >= T.hourDay && h < T.hourEvening) return PART_DAY;
  if (h >= T.hourEvening && h < T.hourNight) return PART_EVENING;
  return PART_NIGHT;
}

void petSetClock(uint32_t epoch, bool valid, int32_t utcOffsetSec) {
  clockEpoch = epoch;
  clockMs = millis();
  clockValid = valid;
  if (utcOffsetSec != 0) utcOffset = utcOffsetSec;
}
void petSetWeather(uint8_t weather) { S.weather = weather; }

// ---------- state machine ----------
static void setState(uint8_t name) { S.state = name; S.stateT = 0; S.transActive = false; }

static void planTrans(uint8_t anim, bool rev, uint8_t &count, uint32_t &dur) {
  const AnimCfg &c = ANIMS_CFG[anim];
  count = rev ? (uint8_t)(c.n - 2) : (uint8_t)(c.n - 1);
  dur = (uint32_t)count * 1000 / c.fps;
}

static void startTrans(uint8_t anim, bool rev, uint8_t then, bool flip = false) {
  setState(PS_TRANS);
  S.blinkUntil = 0;
  S.transActive = true;
  S.transAnim = anim;
  S.transRev = rev;
  S.transFlip = flip;
  S.transT = 0;
  S.transThen = then;
}

static void boot();
static void beginShake();
static void startWalk();

static void runThen(uint8_t then) {
  switch (then) {
    case TH_IDLE: setState(PS_IDLE); break;
    case TH_SLEEP: setState(PS_SLEEP); break;
    case TH_BEGIN_SHAKE: beginShake(); break;
    case TH_SET_SHAKE: setState(PS_SHAKE); break;
    case TH_SHAKE_END: S.drying = 0; setState(PS_IDLE); break;
    case TH_WALK: setState(PS_WALK); break;
    case TH_HAPPY: setState(PS_HAPPY); break;
    case TH_SLEEPY: setState(PS_SLEEPY); break;
    case TH_FALL: setState(PS_FALL); break;
    case TH_LOOK_UP: setState(PS_LOOK_UP); break;
    case TH_START_WALK: startWalk(); break;
    case TH_START_HAPPY: startTrans(AN_SIT_HAPPY, false, TH_HAPPY); break;
    default: setState(PS_IDLE); break;
  }
}

static void sleepLimits(uint32_t &tSleepy, uint32_t &tSleep, uint32_t &tOff) {
  if (S.part == PART_NIGHT) { tSleepy = T.nightSleepy; tSleep = T.nightSleep; tOff = T.nightOff; }
  else { tSleepy = T.daySleepy; tSleep = T.daySleep; tOff = T.dayOff; }
}

static void resetIdleTimers(uint32_t now) {
  S.nextBlink = now + T.blinkEveryMin;
  S.nextLook = now + T.autoLookFirst;
  S.nextWalk = now + rndBetweenU(T.autoWalkMin, T.autoWalkMax);
}

static void boot() {
  S.part = partFromHour(realHour());
  S.snow = 0; S.wet = 0; S.snowT = 0; S.wetT = 0;
  S.screenOff = false; S.drying = 0;
  S.catDx = 0; S.homeDx = 0;
  S.walkTarget = 0; S.walkDir = 1;
  S.transActive = false; S.walkStop = false; S.walkThen = TH_NONE;
  S.idleT = 0; resetIdleTimers(S.now);
  S.flashUntil = S.now + 140;
  setState(PS_SLEEP);   // the cat is always asleep when the desk pet starts; tap it to wake up
}

// ---------- particles ----------
static Particle *newParticle() {
  if (S.nParticles >= 96) return nullptr;
  return &S.particles[S.nParticles++];
}

static void spawnHeart() {
  Particle *p = newParticle();
  if (!p) return;
  float cx = CAT_X + S.catDx;
  p->kind = P_HEART;
  p->x = cx + ((float)random(0, 440) / 10.0f - 22.0f);
  p->y = CAT_Y - 98;
  p->vx = ((float)random(0, 1000) / 1000.0f - 0.5f) * 8.0f;
  p->vy = -20.0f - (float)random(0, 120) / 10.0f;
  p->life = p->max = 1000;
}

static void spawnShakeBits() {
  bool snowy = S.drying == 1;
  float cx = CAT_X + S.catDx;
  for (int i = 0; i < 3; i++) {
    Particle *p = newParticle();
    if (!p) return;
    p->kind = snowy ? P_FLAKE : P_DROP;
    p->x = cx + ((float)random(0, 500) / 10.0f - 25.0f);
    p->y = CAT_Y - 30 - (float)random(0, 500) / 10.0f;
    p->vx = ((float)random(0, 1000) / 1000.0f - 0.5f) * 90.0f;
    p->vy = -30.0f - (float)random(0, 500) / 10.0f;
    p->life = p->max = 450;
  }
}

static void beginShake() {
  S.drying = S.snow > 0 ? 1 : 2;
  S.snow = 0; S.wet = 0; S.snowT = 0; S.wetT = 0;
  startTrans(S.drying == 1 ? AN_SNOW_START : AN_WET_START, false, TH_SET_SHAKE);
}

// the shake sheets start from the sitting pose, so go back to sit first when needed
static void requestShake() {
  if (S.state == PS_HAPPY) { startTrans(AN_SIT_HAPPY, true, TH_BEGIN_SHAKE); return; }
  if (S.state == PS_LOOK_UP) { startTrans(AN_SIT_LOOK, true, TH_BEGIN_SHAKE); return; }
  if (S.state == PS_SLEEPY) { startTrans(AN_SIT_SLEEPY, true, TH_BEGIN_SHAKE); return; }
  if (S.state == PS_WALK) { if (!S.walkStop) { S.walkThen = TH_BEGIN_SHAKE; S.walkStop = true; } return; }
  if (S.state == PS_IDLE) beginShake();
}

// walk to a new place on the ground, then sit down there
static void startWalk() {
  float cur = S.homeDx;
  float dir = (random(0, 2) == 0) ? -1.0f : 1.0f;
  float target = clampf(cur + dir * rndBetween(T.walkDistMin, T.walkDistMax), -HALF_WALK, HALF_WALK);
  if (fabsf(target - cur) < 22.0f) target = clampf(cur - dir * 56.0f, -HALF_WALK, HALF_WALK);
  S.walkDir = target >= cur ? 1 : -1;
  S.walkTarget = target;
  S.walkSpeed = rndBetween(T.walkSpeedMin, T.walkSpeedMax);
  if (S.walkSpeed < 1.0f) S.walkSpeed = 1.0f;           // speed 0 would walk forever
  S.nextWalk = S.now + rndBetweenU(T.autoWalkAfterMin, T.autoWalkAfterMax);
  S.walkStop = false; S.walkThen = TH_NONE;
  startTrans(AN_TURN, false, TH_WALK, S.walkDir < 0);
}

static void requestWalk() {
  if (S.state == PS_HAPPY) { startTrans(AN_SIT_HAPPY, true, TH_START_WALK); return; }
  if (S.state == PS_LOOK_UP) { startTrans(AN_SIT_LOOK, true, TH_START_WALK); return; }
  if (S.state == PS_SLEEPY) { startTrans(AN_SIT_SLEEPY, true, TH_START_WALK); return; }
  if (S.state == PS_IDLE) startWalk();
}

// ---------- touch ----------
static bool singlePending = false;
static uint32_t singleAt = 0;
static uint32_t lastTapAt = 0;

static void singleTap() {
  if (!S.power) return;
  S.idleT = 0;
  if (S.state == PS_SLEEP || S.state == PS_FALL) { setState(PS_WAKE); resetIdleTimers(S.now); return; }
  if (S.state == PS_TRANS || S.state == PS_WAKE || S.state == PS_SHAKE) return;
  if (S.snow > 0 || S.wet > 0) { requestShake(); return; }
  if (S.state == PS_WALK) {
    if (!S.walkStop) { S.walkThen = TH_START_HAPPY; S.walkStop = true; }
    return;
  }
  if (S.state == PS_IDLE) { startTrans(AN_SIT_HAPPY, false, TH_HAPPY); return; }
  if (S.state == PS_SLEEPY) { startTrans(AN_SIT_SLEEPY, true, TH_IDLE); return; }
}

static void doubleTap() {
  if (!S.power) return;
  if (S.state == PS_WAKE || S.state == PS_FALL || S.state == PS_SLEEP || S.state == PS_SLEEPY ||
      S.state == PS_TRANS || S.state == PS_SHAKE) return;
  S.idleT = 0;
  if (S.snow > 0 || S.wet > 0) { requestShake(); return; }
  requestWalk();                        // double-tap = the cat goes for a walk
}

void petPointerDown() {
  if (!S.power) return;
  uint32_t now = S.now;
  if (lastTapAt != 0 && now - lastTapAt < T.doubleTapMs) {     // second tap = double tap
    singlePending = false;
    lastTapAt = 0;
    doubleTap();
    return;
  }
  lastTapAt = now;
  if (S.screenOff) { S.screenOff = false; S.idleT = 0; setState(PS_WAKE); resetIdleTimers(now); return; }
  if (S.state == PS_WAKE) return;
  singlePending = true;
  singleAt = now;
}

// ---------- main update ----------
void petUpdate(uint32_t dt) {
  if (singlePending && S.now - singleAt >= T.singleTapDelay) { singlePending = false; singleTap(); }
  S.stateT += dt;
  S.part = partFromHour(realHour());

  // --- timed states ---
  if (S.state == PS_TRANS) {
    if (!S.transActive) setState(PS_IDLE);            // safety: never stay stuck in "changing pose"
    else {
      S.transT += dt;
      uint8_t count; uint32_t dur;
      planTrans(S.transAnim, S.transRev, count, dur);
      if (S.transT >= dur) {
        uint8_t then = S.transThen;
        S.transActive = false;
        runThen(then);
      }
    }
  } else if (S.state == PS_HAPPY) {
    if (S.stateT > T.happyFor) startTrans(AN_SIT_HAPPY, true, TH_IDLE);
  } else if (S.state == PS_LOOK_UP) {
    if (S.stateT > T.lookUpFor) startTrans(AN_SIT_LOOK, true, TH_IDLE);
  } else if (S.state == PS_WAKE) {
    const AnimCfg &a = ANIMS_CFG[AN_WAKE];
    if (S.stateT >= (uint32_t)a.n * 1000 / a.fps) startTrans(AN_WAKE_END, false, TH_IDLE);
  } else if (S.state == PS_SHAKE) {
    const AnimCfg &a = ANIMS_CFG[S.drying == 1 ? AN_CLEAN_SNOW : AN_CLEAN_WET];
    if (S.stateT > (uint32_t)a.n * 1000 / a.fps)
      startTrans(S.drying == 1 ? AN_SNOW_END : AN_WET_END, false, TH_SHAKE_END);
  } else if (S.state == PS_FALL) {
    const AnimCfg &a = ANIMS_CFG[AN_SLEEP_DOWN];
    if (S.stateT >= (uint32_t)a.n * 1000 / a.fps) setState(PS_SLEEP);
  } else if (S.state == PS_WALK) {
    if (!S.walkStop) {
      float step = S.walkSpeed * (float)dt / 1000.0f;
      float left = S.walkTarget - S.homeDx;
      if (fabsf(left) <= step) { S.homeDx = S.walkTarget; S.walkStop = true; }
      else S.homeDx += (left > 0 ? step : -step);
      S.catDx = S.homeDx;
    }
    if (S.walkStop) {
      const AnimCfg &a = ANIMS_CFG[AN_WALK];
      uint32_t f = (uint32_t)((uint64_t)S.stateT * a.fps / 1000);
      if (f > 0 && f % a.n == 0) {                   // walk_6 was shown last
        uint8_t then = S.walkThen;
        S.walkThen = TH_NONE;
        startTrans(AN_TURN, true, then == TH_NONE ? TH_IDLE : then, S.walkDir < 0);
      }
    }
  }
  if (S.state != PS_WALK) {
    if (fabsf(S.catDx - S.homeDx) < 0.3f) S.catDx = S.homeDx;
    else S.catDx += (S.homeDx - S.catDx) * fminf(1.0f, (float)dt / 160.0f);
  }

  // --- idle: timers, blink, look around, sleep ---
  if (S.state == PS_IDLE || S.state == PS_SLEEPY || S.state == PS_SLEEP || S.state == PS_FALL) {
    S.idleT += dt;
    if (S.now >= S.nextBlink) { S.blinkUntil = S.now + T.blinkFor; S.nextBlink = S.now + rndBetweenU(T.blinkEveryMin, T.blinkEveryMax); }
    // weather build-up on the cat
    if (S.weather == W_RAIN && S.wet < 3) { S.wetT += dt; if (S.wetT > T.wetEvery) { S.wetT = 0; S.wet++; } }
    else if (S.weather == W_SNOW && S.snow < 3) { S.snowT += dt; if (S.snowT > T.snowEvery) { S.snowT = 0; S.snow++; } }
    uint32_t tSleepy, tSleep, tOff;
    sleepLimits(tSleepy, tSleep, tOff);
    if (S.state == PS_IDLE) {
      if (S.idleT > tSleepy) startTrans(AN_SIT_SLEEPY, false, TH_SLEEPY);
      else if (S.wet < 3 && S.snow < 3 && (S.weather == W_RAIN || S.weather == W_SNOW) && S.part != PART_NIGHT && S.now > S.nextLook) {
        S.nextLook = S.now + rndBetweenU(T.autoLookMin, T.autoLookMax);
        startTrans(AN_SIT_LOOK, false, TH_LOOK_UP);
      } else if (S.part != PART_NIGHT && S.snow == 0 && S.wet == 0 && S.now > S.nextWalk) {
        startWalk();
      }
    } else if (S.state == PS_SLEEPY) {
      if (S.idleT > tSleep) startTrans(AN_SLEEPY_FALL, false, TH_FALL);
    } else if (S.state == PS_SLEEP) {
      if (S.idleT > tOff) S.screenOff = true;
    }
  }

  // --- ambient particles ---
  if (S.weather == W_RAIN) {
    for (int i = 0; i < N_RAIN; i++) {
      RainDrop &d = rainDrops[i];
      d.y += d.sp * (float)dt / 1000.0f;
      d.x -= d.sp * 0.18f * (float)dt / 1000.0f;
      if (d.y > GROUND_Y + 2) {
        Particle *p = newParticle();
        if (p) {
          p->kind = P_SPLASH;
          p->x = roundf(d.x); p->y = GROUND_Y + 2 + random(0, 3);
          p->vx = 0; p->vy = 0; p->life = p->max = 180;
        }
        d.y = -d.len;
        d.x = (float)random(0, SCR_W + 30);
      }
      if (d.x < -4) d.x += SCR_W + 8;
    }
  } else if (S.weather == W_SNOW) {
    for (int i = 0; i < N_SNOW; i++) {
      SnowFlake &f = snowFlakes[i];
      f.y += f.sp * (float)dt / 1000.0f;
      f.ph += (float)dt / 700.0f;
      if (f.y > GROUND_Y + 2) { f.y = -3; f.x = (float)random(0, SCR_W); }
    }
  }
  // --- overlay particles ---
  if (S.state == PS_HAPPY) {
    if (S.heartT == 0 || S.now - S.heartT > 240) { S.heartT = S.now; spawnHeart(); }
  }
  if (S.state == PS_SHAKE && S.stateT < (uint32_t)(S.drying == 1 ? 500 : 660) && S.now - S.shakeT > 70) {
    S.shakeT = S.now; spawnShakeBits();
  }
  for (int i = (int)S.nParticles - 1; i >= 0; i--) {
    Particle &p = S.particles[i];
    if (p.life <= dt) { S.particles[i] = S.particles[--S.nParticles]; continue; }
    p.life -= dt;
    if (p.kind != P_SPLASH) {
      float g = (p.kind == P_HEART || p.kind == P_SPARK) ? 0.0f : 190.0f;
      p.x += p.vx * (float)dt / 1000.0f;
      p.y += p.vy * (float)dt / 1000.0f;
      p.vy += g * (float)dt / 1000.0f;
    }
  }
}

void petBoot() {
  S.power = true;
  S.now = millis();
  S.part = PART_DAY;
  S.weather = W_CLOUDY;
  S.nParticles = 0;
  S.transActive = false;
  S.transT = 0; S.stateT = 0;
  S.heartT = 0; S.shakeT = 0;
  S.blinkUntil = 0; S.nextBlink = 0; S.nextLook = 0; S.nextWalk = 0;
  singlePending = false; lastTapAt = 0;

  // starting places of rain and snow (same seed as the demo)
  seedState = 4242;
  for (int i = 0; i < N_RAIN; i++) {
    rainDrops[i].x = seededRnd() * SCR_W;
    rainDrops[i].y = seededRnd() * SCR_H;
    rainDrops[i].sp = 220 + seededRnd() * 140;
    rainDrops[i].len = 6 + (uint8_t)(seededRnd() * 4);
  }
  for (int i = 0; i < N_SNOW; i++) {
    snowFlakes[i].x = seededRnd() * SCR_W;
    snowFlakes[i].y = seededRnd() * SCR_H;
    snowFlakes[i].sp = 14 + seededRnd() * 26;
    snowFlakes[i].ph = seededRnd() * 6.28f;
    snowFlakes[i].big = seededRnd() < 0.4f;
  }
  boot();
}

const char *petStateName() {
  switch (S.state) {
    case PS_BOOT: return "boot";
    case PS_IDLE: return "awake";
    case PS_SLEEPY: return "sleepy";
    case PS_SLEEP: return "sleeping";
    case PS_HAPPY: return "happy";
    case PS_LOOK_UP: return "watching the sky";
    case PS_WAKE: return "waking up";
    case PS_FALL: return "falling asleep";
    case PS_SHAKE: return "shaking off water/snow";
    case PS_WALK: return "walking around";
    case PS_TRANS: return "changing pose";
    default: return "?";
  }
}
