// Wi-Fi and the weather answer from Open-Meteo (free, no key).
#pragma once
#include <stdint.h>

struct WeatherAnswer {
  uint8_t weather;     // WeatherId: W_SUN, W_CLOUDY, W_RAIN, W_SNOW
  int16_t tempC;
  int32_t utcOffset;   // seconds from UTC for the place
  bool hasOffset;
};

bool netWifiOn();                                   // join the Wi-Fi, true when connected
void netWifiOff();                                  // radio off, saves battery
bool netFetchWeather(WeatherAnswer &out);           // true on a good answer
