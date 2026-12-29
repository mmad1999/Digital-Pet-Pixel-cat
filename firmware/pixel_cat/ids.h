// Names of the pictures in sprites.h. Safe to include in files that do not need the data.
#pragma once
#include <stdint.h>

struct Sprite { uint32_t off; uint16_t w; uint16_t h; };

enum StillId { IM_SIT, IM_BLINK, IM_HAPPY, IM_LOOK_UP, IM_STRETCH, IM_SLEEPY, IM_WET, IM_SNOWPILE, IM_COUNT };
enum AnimId {
  AN_WAKE, AN_SLEEP_DOWN, AN_CLEAN_SNOW, AN_CLEAN_WET, AN_WALK,
  AN_SIT_HAPPY, AN_SIT_LOOK, AN_SIT_SLEEPY, AN_TURN, AN_SNOW_END, AN_WET_END,
  AN_SLEEPY_FALL, AN_WAKE_END, AN_SNOW_START, AN_WET_START, AN_COUNT
};
enum PartIndex { PI_MORNING, PI_DAY, PI_EVENING, PI_NIGHT };
enum WeatherIndex { WI_SUN, WI_CLOUDY, WI_RAIN, WI_SNOW };
