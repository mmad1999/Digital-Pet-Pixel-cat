# ESP32-S2 firmware

The browser demo is the reference. The firmware does the same with the same art and the same timing table.
It is written but **not tested on a board yet** (no parts here). The first build check is on your PC with Arduino IDE.

## Files (`firmware/pixel_cat/`)

| File | What is it |
| --- | --- |
| `pixel_cat.ino` | `setup()` and `loop()`: Wi-Fi, clock, weather, touch pad, serial log |
| `pet.h` / `pet.cpp` | the state machine and the timing table `T` (same as `web/pet.js`) |
| `art.h` / `art.cpp` | drawing: 320 × 240 RGB565 frame buffer, scene, cat, particles |
| `sprites.h` | generated: 16 backgrounds, 8 still pictures, 69 animation frames, one 256 colour palette |
| `net.h` / `net.cpp` | Wi-Fi connect, Open-Meteo weather, weather code map |
| `pins.h` | screen and touch GPIO numbers, `LCD_ILI9341` 1/0, `LCD_ROTATION` |
| `config.h` | place for the weather (lat, lon, timezone). In git. No password here |
| `secrets.example.h` | template for your Wi-Fi name and password. In git |
| `secrets.h` | your real Wi-Fi name and password. **Not in git** (`.gitignore`). Copy it from `secrets.example.h` before you compile |

Library: **GFX Library for Arduino** (Arduino_GFX) only. No ArduinoJson: the firmware reads three numbers from the small answer with plain text search.

Build check (done on a PC, not on a board): `arduino-cli compile` with board `esp32:esp32:esp32s2:CDCOnBoot=cdc,PartitionScheme=huge_app`, esp32 core 3.3.0 and Arduino_GFX 1.7.0. It builds with 0 warnings for both `LCD_ILI9341 1` and `LCD_ILI9341 0`. Nobody has seen the cat on a real screen yet.

## How the picture works

- `tools/make_firmware_art.mjs` reads the PNG files in `web/sprites/`, makes one shared 256 colour palette (index 0 = transparent), and writes `sprites.h` with 1 byte per pixel.
  Run it again after you change any PNG: `node tools/make_firmware_art.mjs`.
- Data size: 1,880,963 bytes (16 background pictures 320 × 240, 8 still sprites, 69 frames). It sits in flash.
- RAM: the picture is drawn in 8 horizontal bands of 30 rows. One band is 19.2 KB in RGB565. Global variables use 85 KB of the 320 KB RAM. No PSRAM needed.
  (One full 320 × 240 frame buffer is 153.6 KB and does not link next to Wi-Fi: DRAM overflows.)
- Each band is drawn into the band buffer and sent with `draw16bitRGBBitmap(0, y, fb, 320, 30)`.
- Flash: the sketch is 3,000,938 bytes = 95% of the 3 MB app slot. You must use the **Huge APP (3MB No APP OTA/1MB SPIFFS)** partition. Only 5% is left, so a big addition may not fit.
- Soft colours from the demo (alpha) are blended in RGB565. The picture is almost the same as the browser.

## What the cat does on the board

Same as the demo: asleep at start, tap wakes, tap = happy, double-tap = walk, snow/rain builds on the cat, tap then = shake and clean, sleepy → asleep → screen off, day/night from the real hour in Kermanshah.

Differences from the browser:

| Demo | Board |
| --- | --- |
| `S.timeMode` / `weatherMode` buttons | always real clock and real weather |
| `S.real.fetch` every 10 min in the page | Wi-Fi on, fetch, Wi-Fi off again. Fetch runs only while the cat sleeps, because it blocks 1–2 s |
| `ctx.drawImage(flipped)` | the same sprite drawn from right to left |
| `screenOff` draws black | black picture and the backlight on GPIO 13 goes LOW |
| touch on the canvas | one wire touch pad (TTP223) on GPIO 5: HIGH = tap. XPT2046 on the glass is not used |
| `seq` state (wake-up show) | not used on the board; the cat starts asleep |
| time from the PC | NTP (`pool.ntp.org`) + UTC offset from the weather answer (12600 s for Kermanshah) |

## Clock and weather

- After Wi-Fi connects the first time, `configTime` starts NTP. The board keeps the time in its own clock after Wi-Fi goes off.
- Weather picture: code 0–1 → sun, 71/73/75/77/85/86 → snow, 51–67, 80–82, 95–99 → rain, all other → cloudy.
- No Wi-Fi or no answer: the cat keeps its last weather picture and asks again after 1 minute.
- No clock yet: the scene shows daytime until the first NTP sync.

## Power notes

- Backlight off when the cat sleeps out (`dayOff` / `nightOff`). Wi-Fi is off between fetches.
- Deep sleep is not in this version. Measure the battery first, then add deep sleep that keeps the state in RTC memory.
- Timing numbers are fixed in the `T` table at the top of `pet.cpp`. Change them there and upload again.

## First test order on the real board

1. Upload. Check the Serial Monitor lines and the sleeping cat on the screen.
2. Short GPIO 5 to 3V3 one time: the cat wakes up.
3. Set `T.daySleepy = 5000`, `T.daySleep = 10000`, `T.dayOff = 15000` for a fast test of sleepy → sleep → screen off.
4. Weather: set `PLACE` in `config.h` to a rainy or snowy place, or wait for real weather.
5. Then add the battery.
