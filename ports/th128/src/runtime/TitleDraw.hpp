#pragma once
#include <cstdint>

namespace th128::runtime {
// Same layout read by site/runtime/draw.mjs and the native renderer.
struct DrawRecord {
    std::uint32_t id, parent;
    std::int32_t bank, sprite, entry, layer, mode, anchorX, anchorY, blend;
    std::uint32_t flags, flags2, primary, secondary;
    float width, height, x, y, z, rotation, sx, sy, u, v, uvScaleX, uvScaleY;
    float u0, v0, u1, v1, rx, ry, radius, geometryWidth;
    std::int32_t geometryCount, script, clock, order;
    std::uint32_t reserved[2];
};
static_assert(sizeof(DrawRecord) == 160);
}

extern "C" {
const th128::runtime::DrawRecord* th128_draw_ptr();
int th128_draw_stride();
int th128_draw_count();
}
