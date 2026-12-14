#pragma once

#include <SDL3/SDL.h>
#include <nlohmann/json.hpp>

// Used by both the private GLES probe and an in-game replay. The caller owns
// the SDL window, its current GL context, the framebuffer and presentation.
namespace overlay_probe {
void check(bool value, const char* what);
void open(SDL_Window* window, const char* layout, const char* font, bool combined);
void draw(bool expanded);
void settings(bool visible);
void capture(const char* file);
void describe(nlohmann::json& result);
void exercise(nlohmann::json& result, const char* font);
void checkIsolation(SDL_WindowID other);
void recreate(SDL_Window* window, const char* font);
void close();
}
