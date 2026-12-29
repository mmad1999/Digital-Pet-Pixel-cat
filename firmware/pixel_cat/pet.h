// Pet logic: state machine and timing table.
// This is the same logic as web/pet.js (the browser demo), moved to C++.
#pragma once
#include <stdint.h>
#include "ids.h"

#define SCR_W 320
#define SCR_H 240
#define GROUND_Y 196
#define CAT_X 160
#define CAT_Y 202
#define HALF_WALK 84

enum PetState : uint8_t {
  PS_BOOT, PS_IDLE, PS_SLEEPY, PS_SLEEP, PS_HAPPY, PS_LOOK_UP,
  PS_WAKE, PS_FALL, PS_SHAKE, PS_WALK, PS_TRANS
};
enum PartId : uint8_t { PART_MORNING, PART_DAY, PART_EVENING, PART_NIGHT };
enum WeatherId : uint8_t { W_SUN, W_CLOUDY, W_RAIN, W_SNOW };
enum ParticleKind : uint8_t { P_HEART, P_DROP, P_FLAKE, P_SPLASH, P_SPARK };

// what happens when a pose change animation ends
enum ThenId : uint8_t {
  TH_NONE, TH_IDLE, TH_SLEEP, TH_BEGIN_SHAKE, TH_SET_SHAKE, TH_SHAKE_END,
  TH_WALK, TH_HAPPY, TH_SLEEPY, TH_FALL, TH_LOOK_UP, TH_START_WALK, TH_START_HAPPY
};

struct Particle { uint8_t kind; float x, y, vx, vy; uint16_t life, max; };
struct AnimCfg { uint8_t n, fps; bool loop; };
extern const AnimCfg ANIMS_CFG[AN_COUNT];

struct RainDrop { float x, y, sp; uint8_t len; };
struct SnowFlake { float x, y, sp, ph; bool big; };
#define N_RAIN 72
#define N_SNOW 54
extern RainDrop rainDrops[N_RAIN];
extern SnowFlake snowFlakes[N_SNOW];

// timing table (all in ms unless the name says otherwise). Same keys as T in web/pet.js.
struct Timings {
  uint32_t daySleepy, daySleep, dayOff;
  uint32_t nightSleepy, nightSleep, nightOff;
  uint32_t snowEvery, wetEvery;
  uint32_t happyFor, lookUpFor;
  uint32_t blinkEveryMin, blinkEveryMax, blinkFor;
  uint32_t autoLookFirst, autoLookMin, autoLookMax;
  uint32_t autoWalkMin, autoWalkMax, autoWalkAfterMin, autoWalkAfterMax;
  float walkSpeedMin, walkSpeedMax, walkDistMin, walkDistMax;
  uint32_t doubleTapMs, singleTapDelay;
  uint8_t hourMorning, hourDay, hourEvening, hourNight;
};
extern Timings T;

// all live data of the cat (same fields as S in web/pet.js)
struct PetData {
  bool power, screenOff;
  uint8_t state;
  uint32_t stateT;
  uint32_t idleT, blinkUntil, nextBlink, nextLook;
  uint8_t snow, wet;                 // 0..3
  uint32_t snowT, wetT;
  uint8_t drying;                    // 0 = none, 1 = snow, 2 = wet
  bool transActive, transRev, transFlip;
  uint8_t transAnim, transThen;
  uint32_t transT;
  Particle particles[96];
  uint8_t nParticles;
  uint32_t flashUntil;
  uint32_t now;
  float catDx, homeDx, walkTarget, walkSpeed;
  int8_t walkDir;
  uint32_t nextWalk;
  bool walkStop;
  uint8_t walkThen;
  uint32_t heartT, shakeT;
  uint8_t part, weather;
};
extern PetData S;

void petBoot();
void petUpdate(uint32_t dt);
void petPointerDown();                                  // tap or touch
void petSetClock(uint32_t epoch, bool valid, int32_t utcOffsetSec);
void petSetWeather(uint8_t weather);
const char *petStateName();
