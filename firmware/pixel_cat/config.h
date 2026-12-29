// Public settings: your place for the weather, and the Wi-Fi keys.
// This file is in git. Do NOT write your password here.
// Your Wi-Fi name and password go in secrets.h (copy it from secrets.example.h).
#pragma once

#if defined(__has_include)
#  if __has_include("secrets.h")
#    include "secrets.h"
#  else
#    error "No secrets.h. Copy secrets.example.h to secrets.h in this folder. Write WIFI_SSID and WIFI_PASSWORD in secrets.h. Git ignores secrets.h, so your password stays off GitHub."
#  endif
#else
#  include "secrets.h"
#endif

// Kermanshah, Iran. For another city use https://open-meteo.com/en/docs (lat, lon, timezone)
#define PLACE_LAT        "34.31417"
#define PLACE_LON        "47.065"
#define PLACE_TZ         "Asia%2FTehran"
#define PLACE_UTC_OFFSET 12600     // seconds from UTC (Kermanshah = UTC+3:30)
