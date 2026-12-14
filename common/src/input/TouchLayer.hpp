#pragma once

struct ImFontAtlas;
struct SDL_Window;

namespace eagler::touch::detail {
// Borrow a host context for the complete touch layer. All hooks run on
// the rendering thread with the same atlas and logical display scale.
bool AddControlFonts(ImFontAtlas& atlas);
void PreparePanelInput();
bool DrawControls(SDL_Window* window);
}
