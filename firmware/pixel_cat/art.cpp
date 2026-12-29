// Drawing on the 320x240 screen. Same picture as render() in the browser demo.
#include "art.h"
#include "sprites.h"
#include "pet.h"
#include "pins.h"
#include <Arduino.h>
#include <Arduino_GFX_Library.h>
#include <math.h>
#include <string.h>

// ---------- screen ----------
static Arduino_DataBus *bus = nullptr;
static Arduino_GFX *gfx = nullptr;
// The picture is drawn in horizontal bands of BAND_H rows. One band is 19.2 KB in RAM
// (a full 320x240 RGB565 frame would need 153.6 KB and does not fit next to Wi-Fi).
#define BAND_H 30
static uint16_t fb[SCR_W * BAND_H];       // RGB565, one band
static int bandY0 = 0;                    // first screen row of the band
static bool screenBlack = false;

void artBegin() {
  pinMode(PIN_LCD_BL, OUTPUT);
  digitalWrite(PIN_LCD_BL, HIGH);
#if LCD_ILI9341
  bus = new Arduino_ESP32SPI(PIN_LCD_DC, PIN_LCD_CS, PIN_LCD_SCK, PIN_LCD_MOSI, GFX_NOT_DEFINED /* MISO */, FSPI);
  gfx = new Arduino_ILI9341(bus, PIN_LCD_RST, LCD_ROTATION);
#else
  bus = new Arduino_ESP32SPI(PIN_LCD_DC, PIN_LCD_CS, PIN_LCD_SCK, PIN_LCD_MOSI, GFX_NOT_DEFINED /* MISO */, FSPI);
  gfx = new Arduino_ST7789(bus, PIN_LCD_RST, LCD_ROTATION, true /* IPS */, 240 /* width */, 320 /* height */);
#endif
  gfx->begin();
  gfx->fillScreen(0x0000);
}

// ---------- colour helpers ----------
static inline uint16_t C(int r, int g, int b) { return (uint16_t)(((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3)); }
static inline uint16_t mix565(uint16_t a, uint16_t b, uint8_t t) {
  int ar = (a >> 11) & 31, ag = (a >> 5) & 63, ab = a & 31;
  int br = (b >> 11) & 31, bg = (b >> 5) & 63, bb = b & 31;
  return (uint16_t)((((ar * (255 - t) + br * t) / 255) << 11) | (((ag * (255 - t) + bg * t) / 255) << 5) | ((ab * (255 - t) + bb * t) / 255));
}
// alpha: 0 = invisible, 255 = solid
static inline void blendPx(int x, int y, uint16_t c, uint8_t a) {
  if ((unsigned)x >= SCR_W || y < bandY0 || y >= bandY0 + BAND_H) return;
  uint16_t &d = fb[(y - bandY0) * SCR_W + x];
  d = (a >= 255) ? c : (a == 0 ? d : mix565(d, c, a));
}
static void fillRectA(int x, int y, int w, int h, uint16_t c, uint8_t a) {
  if (a == 0) return;
  if (a >= 255) {
    int x0 = x < 0 ? 0 : x, y0 = y < 0 ? 0 : y;
    int x1 = x + w > SCR_W ? SCR_W : x + w, y1 = y + h > SCR_H ? SCR_H : y + h;
    if (y0 < bandY0) y0 = bandY0;
    if (y1 > bandY0 + BAND_H) y1 = bandY0 + BAND_H;
    for (int yy = y0; yy < y1; yy++) {
      uint16_t *row = fb + (yy - bandY0) * SCR_W;
      for (int xx = x0; xx < x1; xx++) row[xx] = c;
    }
    return;
  }
  for (int yy = y; yy < y + h; yy++) for (int xx = x; xx < x + w; xx++) blendPx(xx, yy, c, a);
}
static void drawDisc(int cx, int cy, int r, uint16_t c, uint8_t a) {
  for (int dy = -r; dy <= r; dy++) {
    int w = (int)floorf(sqrtf((float)(r * r - dy * dy)));
    fillRectA(cx - w, cy + dy, 2 * w + 1, 1, c, a);
  }
}
static void drawOval(int cx, int cy, float rx, float ry, uint16_t c, uint8_t a) {
  int iry = (int)ceilf(ry);
  for (int dy = -iry; dy <= iry; dy++) {
    float k = 1.0f - ((float)(dy * dy)) / (ry * ry + 0.001f);
    if (k <= 0) continue;
    int w = (int)floorf(rx * sqrtf(k));
    fillRectA((int)lroundf(cx - w), (int)lroundf(cy + dy), 2 * w + 1, 1, c, a);
  }
}

static void drawSprite(const Sprite &s, int x, int y, bool flip) {
  const uint8_t *base = ART_DATA + s.off;
  for (int sy = 0; sy < s.h; sy++) {
    int py = y + sy;
    if ((unsigned)py >= SCR_H) continue;
    const uint8_t *row = base + (uint32_t)sy * s.w;
    if (py < bandY0 || py >= bandY0 + BAND_H) continue;
    uint16_t *drow = fb + (py - bandY0) * SCR_W;
    for (int sx = 0; sx < s.w; sx++) {
      uint8_t idx = row[sx];
      if (!idx) continue;
      int px = x + (flip ? (s.w - 1 - sx) : sx);
      if ((unsigned)px >= SCR_W) continue;
      drow[px] = ART_PAL[idx];
    }
  }
}

// ---------- scene ----------
struct Bird { float x, y, sp, ph; };
static const Bird birds[5] = {
  {40, 54, 11, 0}, {64, 46, 11, 0.6f}, {90, 60, 11, 1.2f},
  {204, 72, 9, 2.0f}, {230, 64, 9, 2.8f},
};
struct Butterfly { float bx, by, ph; int r, g, b; };
static const Butterfly butterflies[3] = {
  {110, 152, 0, 255, 236, 150}, {216, 132, 2.2f, 250, 196, 224}, {282, 152, 4.1f, 190, 226, 255},
};
struct Firefly { float bx, by, ph; };
static const Firefly fireflies[5] = {
  {66, 182, 0}, {104, 170, 1.2f}, {198, 178, 2.3f}, {246, 172, 3.4f}, {288, 184, 4.5f},
};
struct Puddle { float x, y, w, ph; };
static const Puddle PUDDLES[3] = { {88, 211, 38, 0}, {236, 212, 44, 0.45f}, {164, 215, 30, 0.8f} };

static const int8_t DROPS[6][2] = { {-12, -56}, {6, -72}, {-4, -36}, {14, -46}, {-16, -24}, {10, -28} };
struct SnowRect { int8_t dx, dy, w, h; };
// levels 1 and 2 of snow on the head (sorted low to high in the demo: [dx, dy, w, h], 1 = light, 2 = pile)
static const SnowRect SNOW1[2] = { {-7, 5, 12, 3}, {-4, 3, 6, 2} };
static const SnowRect SNOW2[3] = { {-11, 6, 20, 4}, {-8, 3, 14, 3}, {-3, 10, 10, 2} };
static const char *HEART[6] = { "0110110", "1111111", "1111111", "0111110", "0011100", "0001000" };
static const char *ZED[5] = { "11111", "00010", "00100", "01000", "11111" };

static void drawSunRays(float cx, float cy, float r, uint16_t col, uint32_t now, float strength) {
  for (int i = 0; i < 12; i++) {
    float a = (float)now / 11000.0f + i * (float)M_PI / 6.0f;
    bool lng = i % 2 == 0;
    int end = lng ? 18 : 11;
    for (float rr = r + 6; rr < r + 6 + end; rr += 2) {
      float t = (rr - r - 6) / (float)end;
      float al = strength * (1.0f - t);
      if (al <= 0) continue;
      fillRectA((int)lroundf(cx + cosf(a) * rr), (int)lroundf(cy + sinf(a) * rr), 2, 2, col, (uint8_t)(al * 255));
    }
  }
}

static void drawBirds(uint32_t now) {
  uint16_t col = S.part == PART_EVENING ? C(80, 54, 74) : C(44, 66, 96);
  uint8_t al = S.part == PART_EVENING ? 217 : 209;
  for (int i = 0; i < 5; i++) {
    const Bird &b = birds[i];
    float fx = fmodf(b.x - (float)now / 1000.0f * b.sp, 380.0f);
    if (fx < 0) fx += 380.0f;
    int x = (int)lroundf(fx - 30.0f);
    int y = (int)lroundf(b.y - 18 + sinf((float)now / 1300.0f + b.ph) * 4.0f);
    bool up = sinf((float)now / 190.0f + b.ph) > 0;
    fillRectA(x, y, 3, 1, col, al);
    if (up) {
      fillRectA(x - 4, y - 2, 2, 1, col, al); fillRectA(x - 2, y - 1, 2, 1, col, al);
      fillRectA(x + 4, y - 2, 2, 1, col, al); fillRectA(x + 3, y - 1, 2, 1, col, al);
    } else {
      fillRectA(x - 4, y + 2, 2, 1, col, al); fillRectA(x - 2, y + 1, 2, 1, col, al);
      fillRectA(x + 4, y + 2, 2, 1, col, al); fillRectA(x + 3, y + 1, 2, 1, col, al);
    }
  }
}

static void drawButterflies(uint32_t now) {
  for (int i = 0; i < 3; i++) {
    const Butterfly &b = butterflies[i];
    int x = (int)lroundf(b.bx + sinf((float)now / 1900.0f + b.ph) * 34.0f);
    int y = (int)lroundf(b.by + sinf((float)now / 1100.0f + b.ph * 2.0f) * 12.0f);
    bool open = sinf((float)now / 110.0f + b.ph) > 0;
    uint16_t dark = C(40, 40, 60), c = C(b.r, b.g, b.b);
    fillRectA(x, y - 1, 1, 3, dark, 217);
    fillRectA(x, y - 3, 1, 1, dark, 217); fillRectA(x - 2, y - 4, 1, 1, dark, 217);
    if (open) {
      fillRectA(x - 4, y - 2, 3, 2, c, 255); fillRectA(x - 3, y, 2, 2, c, 255);
      fillRectA(x + 2, y - 2, 3, 2, c, 255); fillRectA(x + 2, y, 2, 2, c, 255);
      uint16_t lite = C((b.r + 255) / 2, (b.g + 255) / 2, (b.b + 255) / 2);
      fillRectA(x - 4, y - 2, 1, 1, lite, 255); fillRectA(x + 4, y - 2, 1, 1, lite, 255);
    } else {
      fillRectA(x - 1, y - 4, 1, 4, c, 255); fillRectA(x + 1, y - 4, 1, 4, c, 255);
    }
  }
}

static void drawFireflies(uint32_t now) {
  for (int i = 0; i < 5; i++) {
    const Firefly &f = fireflies[i];
    int x = (int)lroundf(f.bx + sinf((float)now / 2100.0f + f.ph) * 16.0f);
    int y = (int)lroundf(f.by + sinf((float)now / 1500.0f + f.ph * 2.0f) * 9.0f);
    float a = sinf((float)now / 700.0f + f.ph * 3.0f);
    if (a < 0) a = 0;
    drawDisc(x, y, 3, C(190, 240, 120), (uint8_t)(0.10f * a * 255));
    drawDisc(x, y, 2, C(210, 255, 150), (uint8_t)(0.26f * a * 255));
    fillRectA(x, y, 2, 2, C(244, 255, 180), (uint8_t)((0.35f + 0.65f * a) * 255));
  }
}

static void drawPuddles(uint32_t now) {
  for (int i = 0; i < 3; i++) {
    const Puddle &p = PUDDLES[i];
    drawOval((int)p.x, (int)p.y + 2, p.w / 2, 3, C(38, 58, 88), 140);
    drawOval((int)p.x, (int)p.y, p.w / 2 - 3, 2, C(96, 126, 162), 204);
    int hi = (int)p.w * 0.2f;
    if (hi < 2) hi = 2;
    drawOval((int)p.x - (int)(p.w * 0.12f), (int)p.y - 1, (float)hi, 1, C(196, 216, 238), 166);
    float k = fmodf((float)now / 1600.0f + p.ph, 1.0f);
    float rw = 5 + k * (p.w * 0.55f);
    uint8_t al = (uint8_t)(0.65f * (1.0f - k) * 255);
    fillRectA((int)lroundf(p.x - rw / 2), (int)p.y - 1, 5, 1, C(226, 240, 252), al);
    fillRectA((int)lroundf(p.x + rw / 2 - 5), (int)p.y - 1, 5, 1, C(226, 240, 252), al);
  }
}

static void drawSunOrMoon(uint32_t now) {
  uint8_t part = S.part, weather = S.weather;
  if (part == PART_NIGHT) {
    // a shooting star now and then in the open top sky
    uint32_t tp = now % 14000;
    if (tp < 650 && weather != W_RAIN && weather != W_SNOW) {
      float k = tp / 650.0f;
      for (int i = 0; i < 8; i++) {
        uint8_t al = (uint8_t)(0.9f * (1.0f - k) * (1.0f - i / 8.0f) * 255);
        int x = (int)lroundf(34 + k * 96 - i * 4);
        int y = (int)lroundf(10 + k * 26 - i * 2);
        fillRectA(x, y, i < 3 ? 2 : 1, i < 3 ? 2 : 1, C(255, 255, 240), al);
      }
    }
    // moon behind the clouds (baked picture has stars already)
    const int mx = 262, my = 28, mr = 12;
    float a = weather == W_SUN ? 1.0f : weather == W_CLOUDY ? 0.85f : weather == W_SNOW ? 0.5f : 0.3f;
    drawDisc(mx, my, mr + 15, C(232, 238, 214), (uint8_t)(0.06f * a * 255));
    drawDisc(mx, my, mr + 8, C(232, 238, 214), (uint8_t)(0.10f * a * 255));
    drawDisc(mx, my, mr, C(232, 238, 214), (uint8_t)(a * 255));
    drawDisc(mx + 4, my - 3, mr - 5, C(198, 208, 198), (uint8_t)(a * 255));
    uint8_t cr = (uint8_t)(0.75f * a * 255);
    fillRectA(mx - 7, my + 1, 4, 3, C(206, 214, 196), cr);
    fillRectA(mx - 1, my + 6, 3, 2, C(206, 214, 196), cr);
    fillRectA(mx - 8, my - 4, 2, 2, C(206, 214, 196), cr);
  } else {
    int sx, sy, sr; int r, g, b;
    if (part == PART_MORNING) { sx = 56; sy = 26; sr = 12; r = 255; g = 236; b = 172; }
    else if (part == PART_DAY) { sx = 262; sy = 24; sr = 13; r = 255; g = 240; b = 150; }
    else { sx = 62; sy = 32; sr = 15; r = 255; g = 164; b = 88; }
    float a = weather == W_SUN ? 1.0f : weather == W_CLOUDY ? 0.5f : weather == W_SNOW ? 0.35f : 0.22f;
    uint16_t col = C(r, g, b);
    drawDisc(sx, sy, sr + 16, col, (uint8_t)(0.12f * a * 255));
    drawDisc(sx, sy, sr + 8, col, (uint8_t)(0.18f * a * 255));
    drawDisc(sx, sy, sr, col, (uint8_t)(a * 255));
    int rr2 = sr - 6 < 2 ? 2 : sr - 6;
    drawDisc(sx - 2, sy - 2, rr2, C((r + 255) / 2, (g + 255) / 2, (b + 255) / 2), (uint8_t)(a * 255));
    if (weather == W_SUN || weather == W_CLOUDY) drawSunRays(sx, sy, sr, col, now, weather == W_SUN ? 0.5f : 0.16f);
  }
}

static void drawScene() {
  uint32_t now = S.now;
  uint8_t weather = S.weather;
  bool night = S.part == PART_NIGHT;

  // 320x240 picture for this time of day and weather (built by tools/make_bg.mjs)
  const Sprite &bg = SPR_BG[S.part][weather < 4 ? weather : W_CLOUDY];
  const uint8_t *src = ART_DATA + bg.off;
  int y1 = bandY0 + BAND_H;
  if (y1 > SCR_H) y1 = SCR_H;
  for (int y = bandY0; y < y1; y++) {
    uint16_t *row = fb + (y - bandY0) * SCR_W;
    const uint8_t *s = src + (uint32_t)y * bg.w;
    for (int x = 0; x < SCR_W; x++) row[x] = ART_PAL[s[x]];
  }

  drawSunOrMoon(now);

  // little flying things
  if (night) { if (weather == W_SUN || weather == W_CLOUDY) drawFireflies(now); }
  else if (weather == W_SUN || weather == W_CLOUDY) { drawBirds(now); drawButterflies(now); }

  // rain: puddles with small ripples on the wet path
  if (weather == W_RAIN) drawPuddles(now);

  // rain / snow in front of the picture, behind the cat
  if (weather == W_RAIN) {
    for (int i = 0; i < N_RAIN; i++) {
      const RainDrop &d = rainDrops[i];
      int x = (int)lroundf(d.x), y = (int)lroundf(d.y);
      if (i % 3 == 0) {
        fillRectA(x, y, 1, d.len > 3 ? d.len - 3 : 3, C(196, 214, 238), 97);
      } else {
        fillRectA(x, y, 1, d.len, C(206, 222, 244), 199);
        fillRectA(x - 1, y + d.len, 1, 2, C(206, 222, 244), 199);
      }
    }
  } else if (weather == W_SNOW) {
    for (int i = 0; i < N_SNOW; i++) {
      const SnowFlake &f = snowFlakes[i];
      int x = (int)lroundf(f.x + sinf(f.ph) * 7.0f), y = (int)lroundf(f.y);
      int s = f.big ? 2 : 1;
      fillRectA(x, y, s, s, C(255, 255, 255), 235);
      if (f.big) {
        fillRectA(x - 1, y, 1, 1, C(255, 255, 255), 115);
        fillRectA(x + 2, y, 1, 1, C(255, 255, 255), 115);
      }
    }
  }
}

// ---------- cat ----------
static const Sprite &animFrame(uint8_t anim, uint32_t t) {
  const AnimCfg &a = ANIMS_CFG[anim];
  uint32_t i = (uint32_t)((uint64_t)t * a.fps / 1000);
  i = a.loop ? (i % a.n) : (i < a.n ? i : a.n - 1);
  return SPR_ANIM[anim][i];
}

struct Pose { const Sprite *spr; int8_t ox; bool flip; uint8_t bob; bool zzz; };

static Pose transPose() {
  const AnimCfg &cfg = ANIMS_CFG[S.transAnim];
  uint8_t count = S.transRev ? (uint8_t)(cfg.n - 2) : (uint8_t)(cfg.n - 1);
  uint32_t k = (uint32_t)((uint64_t)S.transT * cfg.fps / 1000);
  if (k > count - 1) k = count - 1;
  int idx = S.transRev ? (cfg.n - 1 - (int)k) : ((int)k + 2);     // 1-based frame number
  if (idx < 1) idx = 1;
  if (idx > cfg.n) idx = cfg.n;
  return { &SPR_ANIM[S.transAnim][idx - 1], 0, S.transFlip, 0, false };
}

static Pose catPose() {
  if (S.state == PS_TRANS && S.transActive) return transPose();
  switch (S.state) {
    case PS_IDLE: {
      uint8_t id = IM_SIT;
      if (S.wet >= 3) id = IM_WET;
      else if (S.snow >= 3) id = IM_SNOWPILE;
      else if (S.now < S.blinkUntil) id = IM_BLINK;
      return { &SPR_STILL[id], (int8_t)(id == IM_WET || id == IM_SNOWPILE || id == IM_SIT || id == IM_BLINK ? 5 : 5), false, 1, false };
    }
    case PS_SLEEPY: {
      uint8_t id = S.wet >= 3 ? IM_WET : IM_SLEEPY;
      return { &SPR_STILL[id], 5, false, 1, false };
    }
    case PS_HAPPY: return { &SPR_STILL[IM_HAPPY], 6, false, 1, false };
    case PS_LOOK_UP: return { &SPR_STILL[IM_LOOK_UP], 6, false, 3, false };
    case PS_WAKE: return { &animFrame(AN_WAKE, S.stateT), 0, false, 0, false };
    case PS_FALL: return { &animFrame(AN_SLEEP_DOWN, S.stateT), 0, false, 0, false };
    case PS_SLEEP: return { &animFrame(AN_SLEEP_DOWN, 1000000000UL), 0, false, 2, true };
    case PS_SHAKE: return { &animFrame(S.drying == 1 ? AN_CLEAN_SNOW : AN_CLEAN_WET, S.stateT), 0, false, 0, false };
    case PS_WALK: return { &animFrame(AN_WALK, S.stateT), 0, S.walkDir < 0, 0, false };
    default: return { &SPR_STILL[IM_SIT], 5, false, 1, false };
  }
}

static void drawSnowLayers(uint8_t level, int cx) {
  const SnowRect *steps = level == 1 ? SNOW1 : (level == 2 ? SNOW2 : nullptr);
  int n = level == 1 ? 2 : 3;
  if (!steps) return;
  int hx = cx - 2, hy = CAT_Y - 88 + 2;
  for (int i = 0; i < n; i++) {
    const SnowRect &r = steps[i];
    fillRectA(hx + r.dx, hy + r.dy + r.h - 1, r.w, 1, C(190, 210, 235), 242);   // shadow line
    fillRectA(hx + r.dx, hy + r.dy, r.w, r.h - 1, C(246, 250, 255), 255);      // snow
  }
}

static void drawCat() {
  Pose pose = catPose();
  const Sprite *img = pose.spr;
  if (!img) return;
  int cx = (int)lroundf(CAT_X + S.catDx);
  int dy = 0;
  if (pose.bob == 1) dy = sinf((float)S.now / 650.0f) > 0 ? 0 : -1;
  else if (pose.bob == 2) dy = sinf((float)S.now / 1150.0f) > 0 ? 0 : -1;
  else if (pose.bob == 3) dy = sinf((float)S.now / 850.0f) > 0 ? 0 : -1;

  int x = cx - (int)(img->w / 2) + pose.ox;
  int y = (int)lroundf((float)(CAT_Y - (int)img->h + dy));

  // soft contact shadow on the ground
  if (!pose.zzz) {
    fillRectA(cx - 24, CAT_Y - 2, 48, 4, C(0, 0, 0), 41);
    fillRectA(cx - 18, CAT_Y + 2, 36, 2, C(0, 0, 0), 41);
  }
  drawSprite(*img, x, y, pose.flip);

  // snow layers on the head (levels 1-2; level 3 uses the snowpile sprite)
  if (S.state == PS_IDLE && S.snow > 0 && S.snow < 3) drawSnowLayers(S.snow, cx);

  // water drops on the fur (levels 1-2; level 3 uses the wet sprite)
  if ((S.state == PS_IDLE || S.state == PS_SLEEPY) && S.wet > 0 && S.wet < 3) {
    int n = S.wet == 1 ? 2 : 5;
    for (int i = 0; i < n; i++) {
      int dx = DROPS[i][0], dyy = DROPS[i][1];
      fillRectA(cx + dx, CAT_Y + dyy, 2, 3, C(160, 205, 240), 242);
      fillRectA(cx + dx, CAT_Y + dyy, 1, 1, C(225, 240, 255), 230);
    }
  }

  // Zzz while sleeping
  if (pose.zzz) {
    for (int i = 0; i < 3; i++) {
      float phase = fmodf((float)S.now / 1600.0f + i / 3.0f, 1.0f);
      float alpha = sinf(phase * (float)M_PI);
      int zx = cx + 26 + i * 11 + (int)lroundf(phase * 6.0f);
      int zy = CAT_Y - 66 - i * 9 - (int)lroundf(phase * 14.0f);
      uint8_t al = (uint8_t)(alpha * 0.9f * 255);
      for (int r = 0; r < 5; r++) for (int c = 0; c < 5; c++)
        if (ZED[r][c] == '1') fillRectA(zx + c * 2, zy + r * 2, 2, 2, C(225, 235, 255), al);
    }
  }
}

static void drawParticles() {
  for (int i = 0; i < S.nParticles; i++) {
    const Particle &p = S.particles[i];
    float t = (float)p.life / (float)p.max;
    if (p.kind == P_SPLASH) {
      uint8_t al = (uint8_t)(t * 0.9f * 255);
      uint16_t col = C(205, 222, 245);
      int k = (int)lroundf((1.0f - t) * 5.0f), ky = (int)lroundf((1.0f - t) * 3.0f);
      fillRectA((int)lroundf(p.x) - 3 - k, (int)lroundf(p.y) - ky, 1, 1, col, al);
      fillRectA((int)lroundf(p.x) + 3 + k, (int)lroundf(p.y) - ky, 1, 1, col, al);
      fillRectA((int)lroundf(p.x), (int)lroundf(p.y) - k, 1, 1, col, al);
    } else if (p.kind == P_HEART) {
      uint8_t al = (uint8_t)(fminf(1.0f, t * 1.6f) * 255);
      for (int r = 0; r < 6; r++) for (int c = 0; c < 7; c++)
        if (HEART[r][c] == '1') fillRectA((int)lroundf(p.x) + c * 2, (int)lroundf(p.y) + r * 2, 2, 2, C(255, 110, 140), al);
    } else if (p.kind == P_SPARK) {
      int x = (int)lroundf(p.x), y = (int)lroundf(p.y);
      uint8_t al = (uint8_t)(fminf(1.0f, t * 1.6f) * 255);
      fillRectA(x - 2, y, 5, 1, C(255, 232, 130), al); fillRectA(x, y - 2, 1, 5, C(255, 232, 130), al);
    } else if (p.kind == P_DROP) {
      uint8_t al = (uint8_t)(fminf(1.0f, t * 1.5f) * 255);
      fillRectA((int)lroundf(p.x), (int)lroundf(p.y), 2, 3, C(170, 212, 245), al);
    } else if (p.kind == P_FLAKE) {
      uint8_t al = (uint8_t)(fminf(1.0f, t * 1.5f) * 255);
      fillRectA((int)lroundf(p.x), (int)lroundf(p.y), 2, 2, C(255, 255, 255), al);
    }
  }
}

void artRender() {
  if (!S.power || S.screenOff) {
    if (!screenBlack) {
      gfx->fillScreen(0x0000);
      digitalWrite(PIN_LCD_BL, LOW);         // backlight off: saves battery
      screenBlack = true;
    }
    return;
  }
  if (screenBlack) { digitalWrite(PIN_LCD_BL, HIGH); screenBlack = false; }

  // the same picture as the demo, one band of rows at a time
  uint8_t flashA = 0;
  if (S.flashUntil > S.now) flashA = (uint8_t)(0.55f * (float)(S.flashUntil - S.now) / 140.0f * 255);
  for (int y = 0; y < SCR_H; y += BAND_H) {
    bandY0 = y;
    drawScene();
    drawCat();
    drawParticles();
    if (flashA) fillRectA(0, y, SCR_W, BAND_H, C(255, 255, 255), flashA);   // tiny power-on flash
    gfx->draw16bitRGBBitmap(0, y, fb, SCR_W, BAND_H);
  }
}
