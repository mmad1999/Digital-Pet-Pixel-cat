# Wiring

All connections are **3.3 V**. Do not connect the battery to the 3V3 pin.

## Parts on the table

```
  [LiPo 3.7V cell] ── B+ B- ── [TP4056 with protection] ── OUT+ ── [SWITCH] ── VBUS pin (S2 Mini)
                                                        ── OUT- ────────────── GND pin (S2 Mini)
  [PC USB-C] ── USB-C port of TP4056 (charges the cell)
  [S2 Mini] ── 8 wires ── [LCD module]
```

## 1. Power

| From | To | Note |
| --- | --- | --- |
| Battery + (red) | TP4056 **B+** | solder or use the connector |
| Battery − (black) | TP4056 **B−** | |
| TP4056 **OUT+** | one side of the switch | |
| Switch other side | S2 Mini **VBUS** pin (some boards print **5V**) | the board has its own 3.3 V regulator (2–6 V input) |
| TP4056 **OUT−** | S2 Mini **GND** | |

- The S2 Mini **3V3** pin goes to the LCD **VCC** (see below). It is the 3.3 V output of the board.
- Charge the cell with a USB-C cable in the TP4056 port. The board is OFF while the switch is off.
- You can also power and program the board from its own USB-C port. Do not use both USB ports to power the board and the charger at the same time with the switch on.

## 2. Screen (4-wire SPI module)

These pin names are on the LCD module PCB. Some modules write `SDO`/`MISO` and `LED`/`BL`/`BLK` – same thing.

| LCD module pin | S2 Mini pin | GPIO in code | What it does |
| --- | --- | --- | --- |
| **VCC** | 3V3 | – | 3.3 V power |
| **GND** | GND | – | ground |
| **CS** | 10 | 10 | chip select |
| **RESET** | 8 | 8 | screen reset |
| **DC** (RS) | 9 | 9 | data / command |
| **MOSI** (SDI) | 11 | 11 | data to screen |
| **SCK** (CLK) | 12 | 12 | clock |
| **LED** (BL) | 13 | 13 | backlight, 3.3 V = on |
| **MISO** (SDO) | not needed | – | leave open (needed only for touch) |

- If your module has no `LED` pin, the backlight is always on. It then uses more power.
- If the touch version is used later: `T_CLK` = 12, `T_DIN` = 11, `T_DO` = 7, `T_CS` = 6, `T_IRQ` = 5 (add these only when you add touch code).
- All GPIO numbers above are free on the S2 Mini header. Change them in one place in the firmware (`pins.h`) if you like.

## 3. First start, without the battery

To test the screen, use only the S2 Mini USB-C cable and the 8 screen wires. Leave the battery and charger off.

## 4. Check before you switch on

- `VCC` of the screen is on **3V3**, not on 5V.
- Battery + and − never touch each other.
- No solder bridge between two pins of the screen header.
- Plug the USB-C cable in and check the S2 Mini lights up before you put it in the case.
