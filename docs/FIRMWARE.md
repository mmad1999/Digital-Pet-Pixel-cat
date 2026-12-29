# ESP32-S2 firmware plan

The browser demo is the reference. The firmware must do the same with the same art and the same timing table.

Status: **not written yet** (the board is not here). This file is the plan, so the port can start the day the parts arrive.

## How it fits together

| Demo (PC) | Firmware (ESP32-S2) |
| --- | --- |
| `S` state object | same `S` struct, same state names |
| `T` timing table | same table, at the top of `pet.cpp` |
| `update(dt)` | same function, called from the loop |
| `render()` with Canvas 2D | TFT_eSPI sprite of 320 × 240 in 8-bit colour |
| `fetch(FORECAST_URL)` | `HTTPClient` + `ArduinoJson` |
| sprite PNG files | `sprites.h` arrays, made by a tool |
| `pointerdown` | touch (XPT2046) or TTP223 pad |

## Art to flash (8-bit, 256 colours)

Space, from the current art:

| Data | Pixels | 8-bit size |
| --- | --- | --- |
| 8 still sprites | 50,321 | ~50 KB |
| 69 animation frames | 601,842 | ~600 KB |
| 16 backgrounds (320 × 240) | 1,228,800 | ~1.23 MB |
| **Total** | | **~1.88 MB** |

4 MB flash: fits, with about 3 MB for the app in the "Huge APP" partition. Use an 8-bit palette and one shared palette (256 colours) for the whole game. One background can also stay in RGB565 if a scene looks better; 16 backgrounds in RGB565 is 2.4 MB, so 8-bit is the safe choice.

Heap: a full 320 × 240 frame buffer is 76.8 KB in 8-bit. That fits in the S2's 320 KB RAM. No PSRAM needed.

## Files to create (in `firmware/`)

```
firmware/
  pixel_cat/
    pixel_cat.ino     setup(), loop(), Wi-Fi start
    pet.h / pet.cpp   the demo logic, moved from web/pet.js line by line
    art.h / art.cpp   draw scene and cat (TFT_eSPI sprites + flip)
    sprites.h         generated: 16 backgrounds, 8 stills, 69 frames, palette
    net.h / net.cpp   Wi-Fi connect + Open-Meteo fetch + weather code map
    pins.h            screen and touch GPIO numbers (docs/WIRING.md)
tools/
  make_firmware_art.mjs   PNG -> 8-bit palette -> sprites.h
```

## Port order (one small step at a time)

1. **Static screen**: TFT_eSPI shows `bg_day_sun` and the `sit` sprite. Check rotation, colours, and no flicker.
2. **State machine**: copy `T`, `S`, `setState`, `singleTap`, `doubleTap`, `update`. Print state changes to Serial. No drawing yet.
3. **Drawing**: backgrounds, cat sprite with offsets (`OX`, `CAT_Y`), Zzz, hearts, particles. Timeline animations (`ANIMS`, `TRANS`).
4. **Input**: XPT2046 touch, or TTP223 as one wire. Same `onPointerDown` logic with the 240 ms single-tap delay.
5. **Clock**: current time from `time()` (UTC) + UTC offset from the weather answer. Set the clock with `configTime` or the epoch in the API reply.
6. **Weather**: Wi-Fi connect, GET Open-Meteo, `weatherFromCode()`. Ask again every 10 minutes; every 1 minute after a fail.
   Power saving: Wi-Fi off, wake every 10–15 minutes, fetch, go back to sleep. The rest of the time the cat stays in the state it was in (state in RTC memory).
7. **Power**: screen off (backlight low, not full off) after `dayOff` / `nightOff`. Real deep sleep is a later step; measure first, then tune.
8. **Final**: timing numbers go to `Preferences` (flash) so you can change them with a serial command, or keep them fixed in the table.

## Things that differ from the browser

- The browser uses `requestAnimationFrame`; on the board use `millis()` and a max step of 50 ms.
- `ctx.drawImage(flipped)` becomes a mirrored sprite (TFT_eSPI `pushImage` with reversed pixels) only for walking left.
- Soft alpha shadows and "rgba" colours in the demo need a simple blend for the few pixels involved, or draw them as solid dither pixels.
- Weather fetch blocks for about 1–2 s. Do it in the sleep state only, never in the middle of an animation.
- Touch: the XPT2046 shares the SPI bus. Read touch first, then draw, and set a longer SPI clock for the screen.

## Open choices (decide when the parts are here)

- 8-bit palette for everything (safe), or RGB565 for backgrounds if 8 MB flash is used.
- Touch on the glass, or a TTP223 pad on the case. A pad is simpler and has no SPI sharing.
- Non-touch variant: add auto-wake and auto-shake timers after the cat sleeps for a while.
