#include "net.h"
#include "config.h"
#include "pet.h"
#include <Arduino.h>
#include <string.h>
#include <math.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>

static const char *FORECAST_URL =
    "https://api.open-meteo.com/v1/forecast"
    "?latitude=" PLACE_LAT "&longitude=" PLACE_LON
    "&current=weather_code,temperature_2m&forecast_days=1"
    "&timezone=" PLACE_TZ;

// WMO weather code (Open-Meteo) -> one of our 4 weather pictures
static uint8_t weatherFromCode(int c) {
  if (c == 0 || c == 1) return W_SUN;
  if (c == 71 || c == 73 || c == 75 || c == 77 || c == 85 || c == 86) return W_SNOW;
  if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82) || (c >= 95 && c <= 99)) return W_RAIN;
  return W_CLOUDY;
}

bool netWifiOn() {
  if (WiFi.status() == WL_CONNECTED) return true;
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  uint32_t t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < 15000) delay(100);
  return WiFi.status() == WL_CONNECTED;
}

void netWifiOff() {
  WiFi.disconnect(true);
  WiFi.mode(WIFI_OFF);
}

// read a plain number after "key": in a small JSON text
static bool jsonNumber(const String &body, const char *key, double &out) {
  int i = body.indexOf(key);
  if (i < 0) return false;
  i += strlen(key);
  while (i < (int)body.length() && body[i] == ' ') i++;
  int j = i;
  while (j < (int)body.length()) {
    char c = body[j];
    if ((c >= '0' && c <= '9') || c == '-' || c == '+' || c == '.' || c == 'e' || c == 'E') j++;
    else break;
  }
  if (j == i) return false;
  out = body.substring(i, j).toDouble();
  return true;
}

bool netFetchWeather(WeatherAnswer &out) {
  if (WiFi.status() != WL_CONNECTED) return false;
  WiFiClientSecure client;
  client.setInsecure();                       // no certificate check: simple and enough here
  HTTPClient http;
  http.setTimeout(8000);
  if (!http.begin(client, FORECAST_URL)) return false;
  int code = http.GET();
  if (code != 200) { http.end(); return false; }
  String body = http.getString();
  http.end();

  double wc = 0, temp = 0, off = 0;
  if (!jsonNumber(body, "\"weather_code\":", wc)) return false;
  out.weather = weatherFromCode((int)wc);
  out.tempC = jsonNumber(body, "\"temperature_2m\":", temp) ? (int16_t)lroundf((float)temp) : 0;
  out.hasOffset = jsonNumber(body, "\"utc_offset_seconds\":", off);
  out.utcOffset = off != 0 ? (int32_t)off : PLACE_UTC_OFFSET;
  return true;
}
