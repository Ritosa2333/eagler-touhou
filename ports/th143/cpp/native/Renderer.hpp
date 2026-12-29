#pragma once

#include "../core/Runtime.hpp"
#include <cstdint>
#include <functional>
#include <memory>
#include <vector>

namespace th143 {
class Renderer {
    struct Impl;
    std::unique_ptr<Impl> impl;
public:
    Renderer();
    ~Renderer();
    void upload(int key, int w, int h, const uint8_t* rgba, int scale=1);
    void dropBank(int slot);
    void resetScene();
    void requestPreview();
    std::vector<uint8_t> previewPixels();
    void draw(const Command* commands, int count, int w, int h, bool stage,
              const std::function<void(int)>& load = {});
};
}
