#pragma once

#include "runtime/TitleDraw.hpp"
#include <GLES3/gl3.h>
#include <SDL3/SDL.h>
#include <map>
#include <span>

namespace th128::sdl {
class TitleRenderer {
  public:
    TitleRenderer() = default;
    ~TitleRenderer();
    TitleRenderer(const TitleRenderer &) = delete;
    TitleRenderer &operator=(const TitleRenderer &) = delete;
    void initialize();
    // Read the texture entries from the same ANM files as the interpreter.
    void upload(int bank, std::span<const std::uint8_t> anm);
    int presentWorld(SDL_Window *, const char *records);
    void present(SDL_Window *window, std::span<const runtime::DrawRecord> records);

  private:
    struct Mesh;
    void present(SDL_Window *, std::span<const runtime::DrawRecord>, std::span<const Mesh>);
    GLuint program = 0, vertices = 0, layout = 0;
    std::map<std::pair<int, int>, GLuint> textures;
};
} // namespace th128::sdl
