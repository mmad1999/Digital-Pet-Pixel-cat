// Digital-Pet-Pixel-cat: desk pet on a WEMOS ESP32-S2 Mini + 320x240 SPI screen.
// Same cat as the browser demo (web/pet.js). Plain code, no AI in the cat.
//
// Before upload:
//   1. Copy secrets.example.h to secrets.h and fill WIFI_SSID and WIFI_PASSWORD there.
//      (secrets.h is ignored by git, so your password stays off GitHub.)
//   2. Check pins.h (screen pins and driver: ILI9341 = 1, ST7789 = 0).
//      Place for the weather (lat/lon/timezone) is in config.h.
//   3. Arduino IDE: install "GFX Library for Arduino" (Arduino_GFX) from Library Manager.
//   4. Board: ESP32S2 Dev Module. USB CDC On Boot: Enabled.
//   See docs/BUILD.md and docs/FIRMWARE.md.

#include <Arduino.h>
#include <time.h>
#include "pins.h"
#include "config.h"
#include "pet.h"
#include "art.h"
#include "net.h"

static const uint32_t WEATHER_REFRESH_OK = 10UL * 60 * 1000;    // ask again after 10 minutes
static const uint32_t WEATHER_REFRESH_FAIL = 60UL * 1000;       // ask again after 1 minute when it failed

static uint32_t nextWeather = 0;
static uint32_t lastFrame = 0;
static uint32_t lastPrint = 0;
static uint8_t lastState = 255;
static bool ntpStarted = false;
static int32_t utcOffsetSec = PLACE_UTC_OFFSET;

// Wi-Fi on, fetch the weather and the clock, Wi-Fi off again (saves battery)
static void refreshWeather() {
  if (!netWifiOn()) {
    Serial.println("weather: no Wi-Fi");
    nextWeather = millis() + WEATHER_REFRESH_FAIL;
    return;
  }
  if (!ntpStarted) {
    configTime(0, 0, "pool.ntp.org", "time.google.com");   // UTC clock (timezone comes from utcOffsetSec)
    ntpStarted = true;
  }
  // give NTP up to 8 s on the first start
  if (time(nullptr) < 1700000000) {
    uint32_t t0 = millis();
    while (time(nullptr) < 1700000000 && millis() - t0 < 8000) delay(100);
  }
  WeatherAnswer a;
  bool ok = netFetchWeather(a);
  if (ok) {
    petSetWeather(a.weather);
    if (a.hasOffset) utcOffsetSec = a.utcOffset;
    nextWeather = millis() + WEATHER_REFRESH_OK;
    Serial.printf("weather: code ok, picture %u, %d C, offset %ld s\n", a.weather, a.tempC, (long)utcOffsetSec);
  } else {
    nextWeather = millis() + WEATHER_REFRESH_FAIL;
    Serial.println("weather: fetch failed");
  }
  netWifiOff();
}

void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println();
  Serial.println("Digital-Pet-Pixel-cat starting");

  artBegin();
  petBoot();
  S.now = millis();

  nextWeather = 0;          // first fetch at once (in loop, when the cat is asleep)
  lastFrame = millis();
  pinMode(PIN_TOUCH, INPUT);
}

// touch pad (TTP223): HIGH = finger on the pad
static bool touchPrev = false;
static uint32_t touchAt = 0;
static void pollTouch(uint32_t now) {
  bool t = digitalRead(PIN_TOUCH) == HIGH;
  if (t && !touchPrev && now - touchAt > 80) {
    touchAt = now;
    petPointerDown();
  }
  touchPrev = t;
}

void loop() {
  uint32_t now = millis();
  uint32_t dt = now - lastFrame;
  lastFrame = now;
  if (dt > 50) dt = 50;
  S.now = now;

  // clock: UTC from the board RTC, shifted by the place offset
  time_t epoch = time(nullptr);
  petSetClock((uint32_t)epoch, epoch > 1700000000, utcOffsetSec);

  // weather: only while the cat is asleep (the fetch blocks for 1-2 s)
  if (now >= nextWeather) {
    bool safe = (S.state == PS_SLEEP || S.screenOff || S.state == PS_FALL);
    if (safe) refreshWeather();
    else nextWeather = now + 5000;
  }

  pollTouch(now);
  petUpdate(dt);
  artRender();

  // serial log: state changes and a status line every 10 s
  if (S.state != lastState || now - lastPrint > 10000) {
    lastState = S.state;
    lastPrint = now;
    Serial.printf("[%lus] %s | part %u weather %u snow %u wet %u screen %s\n",
                  (unsigned long)(now / 1000), petStateName(), S.part, S.weather,
                  S.snow, S.wet, S.screenOff ? "off" : "on");
  }
  delay(2);
}
