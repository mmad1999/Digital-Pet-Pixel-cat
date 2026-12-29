# Digital-Pet-Pixel-cat

A small pixel-art grey tabby cat that lives on a 320 × 240 colour screen on your desk.
It sleeps, wakes when you touch it, watches the sky, walks, and gets snow or rain on its fur.
It knows the real time and the real weather in Kermanshah, Iran.

No AI inside the cat. Only plain code.

## Demo (runs in the browser, no parts needed)

Open `web/index.html`, or run a local server:

```
bun run tools/serve.mjs
```

Then open <http://127.0.0.1:5173/> in your browser.
The demo shows the same 320 × 240 picture as the real screen.
It has buttons for power, time of day, weather, and an editable timing table.
It uses the real clock and real weather (Open-Meteo, free, no key) for Kermanshah.

## What the cat does

- It is **asleep from the first moment** when it starts. Tap once to wake it.
- **Tap** the cat → happy (hearts). **Double-tap** → it walks to a new place.
- In **rain** water drops build up on the fur. In **snow** snow builds up on the head.
  When the cat is covered, tap it → it shakes the snow or water off and cleans itself.
- No touch for a long time → sleepy → asleep → screen off. Tap to wake.
- The day/night scene follows the real hour in Kermanshah.
- All times are in one table (`T` in `web/pet.js`), and the demo has a panel to edit them.

## Repository layout

| Path | What is it |
| --- | --- |
| `web/` | Browser demo: `index.html`, `pet.js` (all logic), `sprites/` and `sprites/bg/` (PNG art) |
| `web/guide.html` | Prompt guide used to make the art |
| `tools/` | Asset builders (slice sheets, make backgrounds) and the small dev server |
| `art/` | Source sprite sheets and the walk reference |
| `docs/PARTS.md` | Shopping list, prices in Iran, what to check before you pay |
| `docs/WIRING.md` | Wire map for the board, screen, battery and charger |
| `docs/BUILD.md` | Step-by-step build and first start |
| `firmware/pixel_cat/` | ESP32-S2 firmware (Arduino sketch, pet logic, drawing, Wi-Fi weather) |
| `docs/FIRMWARE.md` | How the firmware works, what is different from the demo |
| `docs/GITHUB.md` | How to put the project on GitHub with Git Bash |

## Parts (short list)

Full list with prices and links: [docs/PARTS.md](docs/PARTS.md).

1. LCD module: 2.4" or 2.8", 320 × 240, 4-wire SPI, ILI9341 or ST7789, **with PCB board and pin header**.
2. Board: WEMOS **ESP32-S2 Mini** (ESP32-S2FN4R2).
3. Battery: LiPo 3.7 V, 2000 mAh or more.
4. Charger: **TP4056 Type-C with protection** (DW01 chip).
5. Power switch: small slide or rocker switch.
6. Case: 3D-printed box or a small plastic case.

**Do not buy a bare panel.** A bare panel has a flat cable (FPC) and no board. The shop text is «کابل فلت» or «Plug In». You cannot use it without making your own PCB.
Buy only a **module** («ماژول نمایشگر») with a board and 2.54 mm pins.

## Status

- Browser demo: done (16 backgrounds, 15 animations).
- Parts research for Iran: done, see [docs/PARTS.md](docs/PARTS.md).
- ESP32-S2 firmware: written, not tested on a board yet (no parts). See [docs/FIRMWARE.md](docs/FIRMWARE.md).

## Put the project on GitHub

See [docs/GITHUB.md](docs/GITHUB.md) for the steps with Git Bash.

After you push, the demo works at:
<https://MohammadTirandaz.github.io/Digital-Pet-Pixel-cat/> (your GitHub user name must match).

## License

MIT, see [LICENSE](LICENSE).
