// Pin map for the WEMOS ESP32-S2 Mini (see docs/WIRING.md).
// Change a number here if you wire the screen to other pins.
#pragma once

// --- screen (4-wire SPI module) ---
#define PIN_LCD_CS   10
#define PIN_LCD_RST  8
#define PIN_LCD_DC   9
#define PIN_LCD_MOSI 11
#define PIN_LCD_SCK  12
#define PIN_LCD_BL   13   // backlight, HIGH = on

// --- touch pad (optional TTP223 module, one wire) ---
#define PIN_TOUCH    5

// Screen driver: 1 = ILI9341 (2.4" modules), 0 = ST7789 (2.8" modules)
#define LCD_ILI9341  1
// 1 = landscape (320 x 240). Use 3 if your picture is upside down.
#define LCD_ROTATION 1
