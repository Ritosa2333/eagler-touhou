#include "AnmOverlay.hpp"
#include "AnmRenderer.hpp"
namespace th13 {
using namespace touhou::graphics;
int AnmRenderer::overlay(AnmVm& vm) {
    auto& effect = *vm.geometry.overlay;
    const bool masking = effect.mode == 2;
    if (masking && !graphics.logical_frame()) {
        flush();
        auto& state = graphics.pipeline();
        state.alphaTest = false;
        state.blend = true;
        state.sourceBlend = BlendFactor::Zero;
        state.destinationBlend = BlendFactor::One;
        state.blendEquation = BlendEquation::Add;
        state.separateAlphaBlend = true;
        state.sourceAlphaBlend = BlendFactor::One;
        state.destinationAlphaBlend = BlendFactor::Zero;
        state.alphaBlendEquation = BlendEquation::Add;
        state.color.operation = state.alpha.operation = ColorOperation::First;
        state.color.first = state.alpha.first = {ArgumentSource::Diffuse};
        state.textureTransform = false;
        const ColorVertex rectangle[] = {
            {{128.f, 16.f, 0}, 1, 0}, {{512.f, 16.f, 0}, 1, 0}, {{128.f, 464.f, 0}, 1, 0}, {{512.f, 464.f, 0}, 1, 0}};
        graphics.set_layout(VertexLayout::ScreenColor);
        graphics.primitives(Topology::Strip, 2, rectangle, sizeof(ColorVertex));
        state.alphaTest = true;
        state.color.operation = state.alpha.operation = ColorOperation::Multiply;
        state.color.first = state.alpha.first = {ArgumentSource::Texture};
        state.color.second = state.alpha.second = {ArgumentSource::Diffuse};
        state.separateAlphaBlend = false;
        state.destinationAlphaBlend = BlendFactor::Zero;
        state.alphaBlendEquation = BlendEquation::Add;
    }
    for (u32 i = 0; i < 4; i++)
        if (draw(*effect.panels[i]) == -2) return -2;
    if (masking) {
        if (!graphics.logical_frame()) {
            flush();
            graphics.pipeline().separateAlphaBlend = false;
        }
        if (draw(*effect.panels[4]) == -2) return -2;
        if (!graphics.logical_frame()) flush();
    }
    return 0;
}
}
