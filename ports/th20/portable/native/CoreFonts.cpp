// The packed game uses 32-bit addresses. FreeType and its file handles live
// on the SDL side, with only strings, metrics and pixel rows crossing the ABI.
#include "../../web/cpp/platform/Fonts.hpp"

extern "C" {
bool th20_font_initialize();
bool th20_font_available(int);
void th20_font_measure(const char*, int, int, int*, int*);
void th20_font_draw(std::uint8_t*, int, int, int, int, const char*, int, int, std::uint32_t, int);
}

namespace th20::web::fonts {
bool initialize() { return th20_font_initialize(); }
bool available(int family) { return th20_font_available(family); }

void measure(const char* text, int height, int family, int& cx, int& cy) {
    th20_font_measure(text, height, family, &cx, &cy);
}
void draw(std::uint8_t* bgra, int pitch, int rows, int x, int y, const char* text,
          int height, int family, std::uint32_t color, int spacing) {
    th20_font_draw(bgra, pitch, rows, x, y, text, height, family, color, spacing);
}
}
