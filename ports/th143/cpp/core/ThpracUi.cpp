// Browser platform for purple. The game and its overlay use separate WebGL canvases.
#include "Thprac.hpp"
#include "thprac_games.h"
#include <SDL3/SDL.h>
#include <algorithm>
#include <array>
#include <cfloat>
#include <cmath>
#include <deque>
#include <vector>

namespace {
using THPrac::TH143::enabled;

struct Batch {
    uint32_t vertices, vertexCount, indices, indexCount, indexOffset, vertexOffset, count;
    float x, y, z, w;
};
static_assert(sizeof(Batch) == 44 && sizeof(ImDrawIdx) == 4 && sizeof(ImDrawVert) == 20);
std::vector<Batch> batches;
std::array<bool, 256> down{}, pressed{};
struct Pointer { ImVec2 pos; bool down; };
std::deque<Pointer> edges;
Pointer pointer{{-FLT_MAX, -FLT_MAX}, false};
}

namespace THPrac {
std::string LauncherGetDataDir() { return "/"; }
namespace Gui {
const char* LocaleFontPath() { return "/practice.otf"; }
void ImplWin32UpdateMousePos(bool)
{
    auto& io = ImGui::GetIO();
    for (size_t k = 0; k < down.size(); ++k)
        io.KeysDown[k] = down[k] || pressed[k];
    pressed.fill(false);
    io.KeyCtrl = io.KeysDown[17];
    io.KeyShift = io.KeysDown[16];
    io.KeyAlt = io.KeysDown[18];
    auto sample = pointer;
    if (!edges.empty()) {
        sample = edges.front();
        edges.pop_front();
    }
    io.MousePos = sample.pos;
    io.MouseDown[0] = sample.down;
}
}
}

extern "C" {
int thprac_set_font(const unsigned char* data, int size)
{
    if (THPrac::g_gameGuiContext || !data || size < 4 || size > 32 * 1024 * 1024) return 0;
    return SDL_SaveFile(THPrac::Gui::LocaleFontPath(), data, size);
}
int thprac_enabled() { return enabled; }
void thprac_locale(int value)
{
    THPrac::TH143::locale = std::clamp(value, 0, 2);
    if (enabled) THPrac::Gui::LocaleSet(static_cast<THPrac::Gui::locale_t>(THPrac::TH143::locale));
}
int thprac_capture() { return enabled && ImGui::GetIO().WantCaptureKeyboard; }
void thprac_key(int key, int held)
{
    if (!enabled || unsigned(key) >= down.size()) return;
    if (held && !down[key]) pressed[key] = true;
    down[key] = held != 0;
}
void thprac_char(unsigned c)
{
    if (enabled) ImGui::GetIO().AddInputCharacter(c);
}
void thprac_pointer(float x, float y, int button)
{
    if (!enabled || !std::isfinite(x) || !std::isfinite(y)) return;
    pointer.pos = {x, y};
    if (button >= 0 && pointer.down != bool(button)) {
        pointer.down = button != 0;
        if (edges.size() >= 64) edges.clear();
        edges.push_back(pointer);
    }
}
void thprac_wheel(float amount)
{
    if (enabled && std::isfinite(amount)) ImGui::GetIO().MouseWheel += amount;
}
void thprac_blur()
{
    pressed.fill(false);
    down.fill(false);
    edges.clear();
    pointer = {{-FLT_MAX, -FLT_MAX}, false};
    if (enabled) {
        auto& io = ImGui::GetIO();
        io.MouseDown[0] = false;
        io.MouseWheel = 0;
        io.ClearInputCharacters();
    }
}
const int* thprac_font()
{
    if (!enabled) return nullptr;
    auto* atlas = ImGui::GetIO().Fonts;
    static int out[3];
    unsigned char* pixels = nullptr;
    atlas->GetTexDataAsRGBA32(&pixels, &out[1], &out[2]);
    atlas->SetTexID(reinterpret_cast<ImTextureID>(1));
    out[0] = int(uintptr_t(pixels));
    return out;
}
int thprac_glyph_count() { return enabled ? ImGui::GetIO().FontDefault->Glyphs.Size : 0; }
const void* thprac_glyphs() { return enabled ? ImGui::GetIO().FontDefault->Glyphs.Data : nullptr; }
void thprac_frame(float seconds, int width, int height)
{
    batches.clear();
    if (!enabled || width <= 0 || height <= 0) return;
    auto& io = ImGui::GetIO();
    io.DeltaTime = std::isfinite(seconds) ? std::clamp(seconds, .001f, .1f) : 1.f / 60.f;
    io.DisplaySize = {float(width), float(height)};
    THPrac::TH143::THGuiUpdate();
    const auto* draw = ImGui::GetDrawData();
    if (!draw) return;
    for (int n = 0; n < draw->CmdListsCount; ++n) {
        const auto& list = *draw->CmdLists[n];
        for (const auto& c : list.CmdBuffer) {
            if (c.UserCallback || !c.ElemCount) continue;
            batches.push_back({uint32_t(uintptr_t(list.VtxBuffer.Data)), uint32_t(list.VtxBuffer.Size),
                uint32_t(uintptr_t(list.IdxBuffer.Data)), uint32_t(list.IdxBuffer.Size),
                c.IdxOffset, c.VtxOffset, c.ElemCount, c.ClipRect.x, c.ClipRect.y, c.ClipRect.z, c.ClipRect.w});
        }
    }
}
int thprac_draw_count() { return int(batches.size()); }
const void* thprac_draw_data() { return batches.data(); }
}
