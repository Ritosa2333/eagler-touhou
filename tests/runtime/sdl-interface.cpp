#include "game/AnmRenderer.hpp"
#include <cassert>
#include <type_traits>
#include <utility>

using namespace touhou::graphics;
#if TITLE_NUMBER == 8
using SpriteOwner = th08::SpriteBackend;
#elif TITLE_NUMBER == 10
using SpriteOwner = th10::AnmRenderEnvironment;
#endif

template<class T, class = void> struct NumericDispatch : std::false_type {};
template<class T> struct NumericDispatch<T, std::void_t<decltype(
    std::declval<T&>().render_state(23u, 4u))>> : std::true_type {};
static_assert(std::is_base_of_v<StateCommands, SpriteOwner>);
static_assert(!NumericDispatch<SpriteOwner>::value);

struct Surface final : StateCommands {
    PipelineState state;
    PipelineState& pipeline() override { return state; }
};

int main() {
    Surface surface;
    RenderCommands<Surface> draw(surface);
    draw.SetDepthFunc(DepthFunc::Always);
    draw.SetDepthMask(false);
    draw.SetDestinationBlend(BlendMode::InverseSourceAlpha);
    draw.SetFogRange(2.5f, 40.0f);
    draw.SetTextureArg(TextureArg::Factor);
    draw.SetDiffuseArg(TextureArg::Texture);
    draw.SetColorOp(ColorOp::SelectFirst);
    const auto& p = surface.state;
    assert(p.depthCompare == Compare::Always && !p.depthWrite);
    assert(p.destinationBlend == BlendFactor::InverseSourceAlpha);
    assert(p.fogNear == 2.5f && p.fogFar == 40.0f);
    for (const auto& channel : {p.color, p.alpha}) {
        assert(channel.first.source == ArgumentSource::Factor);
        assert(channel.second.source == ArgumentSource::Texture);
        assert(channel.operation == ColorOperation::First);
    }
    const auto before = p;
    draw.SetTextureFactor(0x01234567);
    assert(!p.compatible(before) && p.compatible(before, true));
    draw.SetColorOp(ColorOp::Modulate);
    assert(!p.compatible(before, true));
    draw.SetDepthFunc(DepthFunc::LessEqual);
    assert(p.depthCompare == Compare::LessEqual);
}
