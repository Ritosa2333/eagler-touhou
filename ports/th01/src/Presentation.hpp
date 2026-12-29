#pragma once
#include <array>
#include <cstdint>
#include <filesystem>
#include <vector>

namespace th01 {
// All animation clocks advance on game ticks. SDL redraws only read Pixels().
class Presentation {
    static constexpr int width=640, height=400, size=width*height;
    struct Star { int x,y,speed; };
    struct Circle { int x,y,dx,dy; };
    std::array<Star,50> stars_{};
    std::array<Circle,4> circles_{};
    std::array<int,200> rows_{};
    std::vector<std::uint8_t> opening_,miss_;
    std::vector<std::uint32_t> image_,source_;
    int logoFrame_=0, clock_=0, titleAt_=462;
    bool skipping_=false;
    void Logo(int frame);
    void Title(int frame);
    void Window(int tick);
public:
    explicit Presentation(const std::filesystem::path& root);
    bool Opening() const { return !opening_.empty(); }
    bool AdvanceOpening(bool press);
    void Copy(const std::uint32_t* source);
    void Fade(int tick, bool inward);
    bool Miss(int tick, int left);
    const std::uint32_t* Pixels() const { return image_.data(); }
};
}
