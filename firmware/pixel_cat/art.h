// Drawing: a 320x240 RGB565 frame buffer, pushed to the screen in one piece.
#pragma once
#include <stdint.h>

void artBegin();    // start the screen, clear it, backlight on
void artRender();   // draw the current frame and send it to the screen
