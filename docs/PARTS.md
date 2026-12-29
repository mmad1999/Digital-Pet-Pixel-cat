# Parts list (shopping in Iran)

Prices are in **toman** and were read from shop pages in December 2026. Iranian shops often show old stock, so call before you pay. Useful phrase:

> موجود هست؟ هدر پین‌ها لحیم شده؟

(is it in stock? are the pin headers soldered?)

## 1. LCD module (buy this first)

Needed:

- Size 2.4" or 2.8"
- 320 × 240 pixels, colour
- 4-wire SPI (the pins are: VCC, GND, CS, RESET, DC, MOSI, SCK, LED; plus touch pins if it has touch)
- Driver: ILI9341 or ST7789
- 3.3 V logic
- **Module**: a board with a pin header. Touch is optional.

### Where to buy

| Shop | Item | Price | Stock seen | Link |
| --- | --- | --- | --- | --- |
| Cafe Robot | LCD-01-280, 2.8" TFT touch module, ILI9341, SPI, PCB | 1,423,000 | sold out in cart; page said 577 pcs (not trusted) | <https://thecaferobot.com/store/displays/lcds> |
| Module Center | MSP2402, 2.4" touch module, SPI, ILI9341 | 495,000 | page said 9 pcs. **Call first** | modulecenter.ir, phone 021-66083021 / 0910-751-7388 |
| Kavirelectronic | 2.4" touch module, ILI9341, SPI, 11 pin, board 43 × 72 mm | 2,471,000 | add-to-cart active, site says price/stock is live | <https://kavirelectronic.ir/eshop/tft-lcd-24-inch-mcu/1201029-24inch-lcd-display-module-240x320-spi-ili9341.html> |
| Kavirelectronic | 2.8" touch module, ILI9341, SPI, "HD" | 2,986,000 | add-to-cart active | <https://kavirelectronic.ir/eshop/tft-lcd-28-inch-mcu/1201160-28inch-lcd-display-module-240x320-hd-spi-ili9341.html> |

Suggestion: call Module Center first (cheapest by far). If it is gone, use the Cafe Robot «موجود شد به من خبر بده» (tell me when in stock) button. Kavirelectronic costs about 1 million more, so use it only if you do not want to wait.

Cafe Robot contact: 021-9130-5819 / 021-9109-1312.

### Do NOT buy: bare panels

These have a **flat cable (FPC, 18 pin, 0.8 mm pitch)** and **no board**. The page says «کابل فلت ۱۸ پین» or «Plug In». Cafe Robot itself writes on these pages:

> این نمایشگر ها بدون برد راه انداز میباشند ... نیاز به چاپ برد PCB توسط شما می باشد

(the screen has no driver board; you must make the PCB).

Rejected list:

- Cafe Robot LCD-01-165 (2.4", 40-pin Plug In)
- Cafe Robot LCD-01-166 and LCD-01-167 (2.4", 18-pin 0.8 mm flat cable)
- Cafe Robot LCD-01-170 (2.8", 40-pin Plug In)
- ECA 2061001147 YT240L002
- Buy Best item 466848
- Roboeq 2.8" v1.2 (2202063): out of stock, and 2,330,000 toman
- 3.5" ILI9488 module LCD-01-180: 320 × 480, too big for our art
- Cafe Robot LCD-01-179 (3.2", ~2,425,000): works, but bigger and costs more than the 2.8"

How to tell them apart:

| | Bare panel (no) | Module (yes) |
| --- | --- | --- |
| Title | «کابل فلت» / «Plug In» | «ماژول نمایشگر … ارتباط SPI» |
| Cable | flat brown/orange cable | pin header, 2.54 mm |
| Board size | 42.7 × 60 mm (2.4" panel only) | ~50 × 86 mm (2.8") or 77 × 43 mm (2.4") |
| Photo | shows only the glass | shows a blue/red PCB with pins |

Making your own PCB for a bare panel is possible but not worth it: you must design a PCB, order it (1–2 weeks), solder a 0.8 mm FPC connector and a backlight resistor by hand, and the flat cable is easy to break.

## 2. Board

WEMOS **ESP32-S2 Mini**, chip ESP32-S2FN4R2 (4 MB flash). 34.3 × 25.4 mm, USB-C, 27 GPIO pins.

| Shop | Price | Stock seen | Link |
| --- | --- | --- | --- |
| Ideaelec | 797,000 | in stock | <https://shop.ideaelec.com/product/esp32-s2-mini/> |
| Cafe Robot | 710,000 | not checked (bot block) | <https://thecaferobot.com/store/esp32-s2fn4r2-s2-mini-v1-0-wifi-development-board> |
| Aftab | 754,990 | out of stock | <https://shop.aftabrayaneh.com/ESP32-S2-Mini-development-board-with-4MB-flash-memory-aftab.html> |

Notes:

- Ask the seller to confirm the chip name: **ESP32-S2FN4R2**. Some boards use S2FH4 (no PSRAM). Our code uses flash only, so both work.
- The board uses native USB. In Arduino IDE set **USB CDC On Boot: Enabled**.
- If upload does not start: hold the **0** button and plug in the USB cable.
- Onboard LED is GPIO 15, the **0** button is GPIO 0.
- Kavirelectronic has no ESP32 boards (only STM32/STM8/NXP), so the board must come from another shop.

## 3. Battery

- LiPo 3.7 V, 2000 mAh or more (e.g. 2000–3000 mAh pouch cell).
- Must have a **protection circuit** (small board on the cell) and a 2-pin connector (JST PH 2.0 or XH 2.54).
- Must NOT have a 5 V step-up board. We use the 3.7 V directly.

## 4. Charger board

- **TP4056 Type-C module with protection** (has two chips: TP4056 and DW01 + 8205A, pins B+ / B− / OUT+ / OUT−).
- Do not buy the plain TP4056 board without protection: it can drain the battery too low.
- Module Center: TP4056 Type-C protected, 55,000 toman, page said 92 pcs.

## 5. Power switch

- Small slide switch (SPDT, 2 positions) or a small rocker switch, 1 A or more.
- Put it on the wire between the charger OUT+ and the board.

## 6. Touch (optional)

- The touch version of the screen module already has an XPT2046 touch chip. We can use it later.
- Or a small TTP223 touch pad module (one wire to a GPIO). It works without touching the screen glass.

## 7. Case and small parts

- Case: 3D print to size, or a small plastic box about 90 × 70 × 30 mm.
- Wires (flexible, 26–28 AWG), a soldering iron, solder, small heat-shrink tube.
- 4 small screws or double-sided tape to hold the screen board.
- Windows for the screen in the case: 2.8" module opening about 50 × 86 mm, 2.4" about 43 × 77 mm. Measure your module before you print.

## Small things to know

- Prices move fast. Check the shop page again on the day you buy.
- Roboeq and Kavirelectronic show prices in **rial**: 24,710,000 rial = 2,471,000 toman.
- Two shipments from two shops cost only about 50,000–100,000 toman more. Do not pay 1 million more for one shipment.
