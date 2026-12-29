# Build and first start

## Step 0 — See the cat before you buy anything

```
bun run tools/serve.mjs
```

Open <http://127.0.0.1:5173/>. Click the cat to wake it.

## Step 1 — Buy the parts

Use [PARTS.md](PARTS.md). Buy the LCD module and the ESP32-S2 Mini first. Check the stock on the phone before you pay.

## Step 2 — Test the screen and the board on the desk

1. Solder the pin header to the LCD module (if it is not soldered).
2. Connect the 8 screen wires as in [WIRING.md](WIRING.md). No battery yet.
3. Plug the S2 Mini USB-C into the PC.

## Step 3 — Install the tools on the PC

1. Install **Arduino IDE 2**.
2. Add the ESP32 board package: Boards Manager → search `esp32` → install **esp32 by Espressif**.
3. Board: **ESP32S2 Dev Module**.
   Settings: USB CDC On Boot: **Enabled**, Flash Size: **4MB**, Partition Scheme: **Huge APP (3MB No OTA/1MB SPIFFS)** (or Default 4MB with spiffs).
4. Install this library (Library Manager):
   - **GFX Library for Arduino** (by moononournation, `Arduino_GFX`)

## Step 4 — Put the cat on the board

1. Open the sketch `firmware/pixel_cat/pixel_cat.ino` in Arduino IDE 2.
2. Copy `firmware/pixel_cat/secrets.example.h` to `firmware/pixel_cat/secrets.h` (in Git Bash: `cp firmware/pixel_cat/secrets.example.h firmware/pixel_cat/secrets.h`). In `secrets.h` write your Wi-Fi name (`WIFI_SSID`) and password (`WIFI_PASSWORD`). Git ignores `secrets.h`, so your password is not in the project on GitHub. Do not write it in `config.h`.
3. In `pins.h` check the screen pins. Set `LCD_ILI9341` to `1` for an ILI9341 screen, or `0` for ST7789.
4. Select board **ESP32S2 Dev Module** and the right COM port. Click **Upload**.
5. Open Serial Monitor at 115200. You see the state of the cat, for example `[12s] sleeping | part 1 weather 1 snow 0 wet 0 screen on`.
6. The screen shows the scene and the sleeping cat. Touch the pad (or short GPIO 5 to 3V3 for a test) to wake it.

Optional touch pad: a TTP223 module. `VCC` → 3V3, `GND` → GND, `OUT` (or `DO`) → GPIO 5.
Without the pad the cat still lives its full day: it wakes, looks around, walks, sleeps, and in rain or snow it shakes by itself when it wakes.

Details and the file list: [FIRMWARE.md](FIRMWARE.md).

## Step 5 — Add the battery and the switch

1. Solder the battery wires to the TP4056 **B+ / B−**.
2. Solder the switch between TP4056 **OUT+** and S2 Mini **VBUS** (the pin some boards print as 5V).
3. Solder TP4056 **OUT−** to S2 Mini **GND**.
4. With the switch OFF, plug USB-C into the TP4056 to charge. A red LED is charging, a blue/green LED is full.
5. Switch ON. The cat starts asleep on the screen.

## Step 6 — Case

- Put the screen in the front, the S2 Mini and the TP4056 behind it.
- Make a hole for the USB-C charging port and the switch.
- Do not cover the screen cable or the battery. The battery must not bend.

## Problems and answers

| Problem | Check |
| --- | --- |
| Screen is white | `LED`/`BL` wire on GPIO 13 and 3.3 V; `RST` wire on GPIO 8 |
| Screen is black | `VCC` on 3V3, `GND` on GND; check `CS` = 10 and `DC` = 9 |
| Colours look wrong | wrong driver: set `LCD_ILI9341` to `0` (or `1`) in `pins.h` |
| Picture is inverted or shifted | change `LCD_ROTATION` in `pins.h` from 1 to 3 |
| Screen stays black after start | open Serial Monitor at 115200 and read the lines; check the `CS`, `DC`, `RST` wires |
| `#error No secrets.h` when you compile | copy `secrets.example.h` to `secrets.h` in the same folder and write your Wi-Fi name and password there |
| No weather, clock shows daytime | check `WIFI_SSID` / `WIFI_PASSWORD` in `secrets.h`; the line `weather: fetch failed` shows in Serial Monitor |
| Upload fails: sketch too big | Partition Scheme must be **Huge APP (3MB No APP OTA/1MB SPIFFS)**. The sketch uses 95% of it. |
| Upload fails | hold button **0**, plug USB in, then click Upload |
| Board not in the port list | set USB CDC On Boot: Enabled; use a data USB-C cable |
| Battery does not charge | check battery + on B+ and − on B−; check the TP4056 LED |
| Board restarts when the battery is low | charge the cell; the TP4056 protection cuts off at about 2.5–3.0 V |
