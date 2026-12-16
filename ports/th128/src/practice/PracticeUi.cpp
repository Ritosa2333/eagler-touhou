#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <cstdio>
#include <deque>
#include <vector>

#include <emscripten/emscripten.h>
#include <imgui.h>
#include <imgui_freetype.h>
#include <imgui_internal.h>
#include <eagler/thprac/PracticeMobilePanels.hpp>
#include <eagler/thprac/PracticeNavigation.hpp>
#include <string>
#include "thprac_igi_key_render.h"

namespace {
const void* fontBytes;
size_t fontSize;
unsigned previousPad, frames;
namespace mobile = eagler::thprac::mobile;
namespace navigation = eagler::thprac::navigation;

struct DrawCommand { uint32_t count, offset, base; ImVec4 clip; };
struct MouseEdge { float x, y; bool down; };
std::vector<ImDrawVert> vertices;
std::vector<ImDrawIdx> indices;
std::vector<DrawCommand> commands;
std::vector<ImRect> hit_regions;
std::deque<MouseEdge> mouse_edges;
std::array<bool, 256> keys{}, pressed{};
uint32_t font_header[3]{}, draw_header[8]{};
ImVec2 mouse{-1000, -1000};
bool mouse_down = false;
bool practice = false;
float item_width = -115.0f;

template<class T> uint32_t address(const T* pointer) {
    return static_cast<uint32_t>(reinterpret_cast<uintptr_t>(pointer));
}

void pack_draw() {
    vertices.clear();
    indices.clear();
    commands.clear();
    const auto& draw = *ImGui::GetDrawData();
    for (int i = 0; i < draw.CmdListsCount; ++i) {
        const auto& list = *draw.CmdLists[i];
        const uint32_t base = vertices.size(), offset = indices.size();
        vertices.insert(vertices.end(), list.VtxBuffer.begin(), list.VtxBuffer.end());
        indices.insert(indices.end(), list.IdxBuffer.begin(), list.IdxBuffer.end());
        for (const auto& item : list.CmdBuffer) {
            if (!item.UserCallback && item.ElemCount)
                commands.push_back({item.ElemCount, offset + item.IdxOffset, base + item.VtxOffset, item.ClipRect});
        }
    }
    const uint32_t header[]{address(vertices.data()), address(indices.data()), address(commands.data()),
        uint32_t(vertices.size()), uint32_t(indices.size()), uint32_t(commands.size()), sizeof(ImDrawVert), sizeof(ImDrawIdx)};
    std::copy(std::begin(header), std::end(header), draw_header);
}
}

namespace THPrac {
std::string LauncherGetDataDir() { return {}; }
namespace TH128 {
bool THGuiCreate(int);
void THGuiBegin(int, unsigned, unsigned);
void THGuiEnd();
void THGuiPractice(int, int, int, bool, bool, int32_t*);
unsigned THGuiTools(unsigned);
bool THGuiSpeed(int*, bool);
void THGuiInfo(int, int);
}
namespace Gui {
const void* LocaleFontBytes(size_t* size) { *size = fontSize; return fontBytes; }
void ImplWin32UpdateMousePos(bool) {
    auto& io = ImGui::GetIO();
    io.MousePos = mouse;
    if (!mouse_edges.empty()) {
        const auto edge = mouse_edges.front();
        mouse_edges.pop_front();
        io.MousePos = {edge.x, edge.y};
        mouse_down = edge.down;
    }
    io.MouseDown[0] = mouse_down;
    for (int i = 0; i < int(keys.size()); ++i) io.KeysDown[i] = keys[i] || pressed[i];
    io.KeyShift = io.KeysDown[16];
    io.KeyCtrl = io.KeysDown[17];
    if (practice && !navigation::busy())
        for (unsigned code=37; code<=40; ++code) io.KeysDown[code] = false;
}
}
}

extern "C" {
EMSCRIPTEN_KEEPALIVE int th128_ui_init(unsigned char* font, int length, int locale) {
    if (!font || length <= 0) return 0;
    fontBytes = font;
    fontSize = length;
    const bool ready = THPrac::TH128::THGuiCreate(locale);
    fontBytes = nullptr;
    fontSize = 0;
    if (!ready) return 0;
    auto& io = ImGui::GetIO();
    io.BackendFlags |= ImGuiBackendFlags_RendererHasVtxOffset;
    unsigned char* pixels;
    int width, height;
    io.Fonts->GetTexDataAsRGBA32(&pixels, &width, &height);
    io.Fonts->SetTexID(reinterpret_cast<ImTextureID>(1));
    font_header[0] = address(pixels);
    font_header[1] = width;
    font_header[2] = height;
    return 1;
}

EMSCRIPTEN_KEEPALIVE const uint32_t* th128_ui_font() { return font_header; }
EMSCRIPTEN_KEEPALIVE const uint32_t* th128_ui_draw() { return draw_header; }
EMSCRIPTEN_KEEPALIVE int th128_ui_hit(float x, float y) {
    return std::any_of(hit_regions.begin(), hit_regions.end(), [=](const ImRect& rect) { return rect.Contains({x,y}); });
}
EMSCRIPTEN_KEEPALIVE int th128_ui_busy() { return navigation::busy(); }
EMSCRIPTEN_KEEPALIVE int th128_ui_editing() { return ImGui::GetIO().WantTextInput; }
EMSCRIPTEN_KEEPALIVE void th128_ui_key(int code, int down) {
    if (code < 0 || code >= int(keys.size())) return;
    if (down && !keys[code]) pressed[code] = true;
    keys[code] = down != 0;
}
EMSCRIPTEN_KEEPALIVE void th128_ui_clear_keys() { keys.fill(false); pressed.fill(false); previousPad = frames = 0; }
EMSCRIPTEN_KEEPALIVE void th128_ui_char(unsigned int code) { ImGui::GetIO().AddInputCharacter(code); }
EMSCRIPTEN_KEEPALIVE void th128_ui_pointer(int type, float x, float y) {
    mouse = {x, y};
    if (type == 0 || type == 2) {
        if (mouse_edges.size() < 32) mouse_edges.push_back({x, y, type == 0});
        else { mouse_edges.clear(); mouse_down = false; ImGui::ClearActiveID(); }
    } else if (type == 3) {
        mouse_edges.clear();
        mouse_down = false;
        ImGui::GetIO().MouseDown[0] = false;
        ImGui::ClearActiveID();
    }
}
EMSCRIPTEN_KEEPALIVE void th128_ui_wheel(float x, float y, float delta) {
    mouse = {x, y};
    ImGui::GetIO().MouseWheel += delta;
}

EMSCRIPTEN_KEEPALIVE void th128_ui_begin(int mobile_enabled, int mobile_visible, int practice_open, int locale) {
    practice = practice_open != 0;
    auto& io = ImGui::GetIO();
    // The shared mobile adapter reads these same values in the SDL ports.
    EM_ASM({
        const controls = Module.eaglerControls || (Module.eaglerControls = {});
        controls.thpracMobilePanelsEnabled = !!$0;
        controls.thpracMobilePanelsVisible = !!$1;
    }, mobile_enabled, mobile_visible);
    mobile::update(mobile_enabled != 0, mobile_visible != 0);
    ImGui::GetStyle().ScrollbarSize = mobile_enabled ? 20.f : 14.f;
    io.DeltaTime = 1.f / 60.f;
    constexpr unsigned bits[]{1, 2, 8, 16, 32, 64, 128, 256, 1};
    constexpr unsigned codes[]{90, 88, 16, 38, 40, 37, 39, 27, 13};
    unsigned pad = 0;
    if (practice && !navigation::busy())
        for (unsigned i=0; i<std::size(codes); ++i)
            if (keys[codes[i]] || pressed[codes[i]]) pad |= bits[i];
    const unsigned edge = pad & ~previousPad;
    frames = pad == previousPad ? frames + 1 : 0;
    previousPad = pad;
    THPrac::TH128::THGuiBegin(locale, edge, frames >= 24 && frames % 4 == 0 ? pad : edge);
    pressed.fill(false);
}

EMSCRIPTEN_KEEPALIVE int th128_ui_window(const char* title, int panel, int locale, float x, float y, float width, float height) {
    constexpr float practice_item_widths[]{-65.0f, -80.0f, -76.0f};
    item_width = panel < 0 ? practice_item_widths[std::clamp(locale, 0, 2)] : -115.0f;
    ImGui::SetNextWindowPos({x, y}, ImGuiCond_Always);
    ImGui::SetNextWindowSize({width, height}, ImGuiCond_Always);
    const auto flags = ImGuiWindowFlags_NoSavedSettings | ImGuiWindowFlags_NoResize | ImGuiWindowFlags_NoCollapse |
        ImGuiWindowFlags_NoMove | ImGuiWindowFlags_NoTitleBar | ImGuiWindowFlags_NoScrollbar | ImGuiWindowFlags_NoScrollWithMouse;
    if (panel == mobile::Information) {
        ImGui::SetNextWindowBgAlpha(.9f);
    } else if (panel == mobile::Cheats) {
        ImGui::SetNextWindowBgAlpha(.5f);
    } else {
        ImGui::SetNextWindowBgAlpha(.8f);
    }
    const auto panel_flags = panel == mobile::Cheats || panel == mobile::Information
        ? flags | ImGuiWindowFlags_AlwaysAutoResize | ImGuiWindowFlags_NoNav | ImGuiWindowFlags_NoFocusOnAppearing
        : flags;
    if (panel < 0) {
        ImGui::PushStyleVar(ImGuiStyleVar_WindowBorderSize, 0.0f);
        const auto visible = ImGui::Begin(title, nullptr, flags);
        ImGui::PopStyleVar();
        return visible;
    }
    return mobile::begin(static_cast<mobile::Panel>(panel), title, panel_flags, locale,
        panel == mobile::Information ? .82f : 1.f);
}
EMSCRIPTEN_KEEPALIVE void th128_ui_end_window() { ImGui::End(); }
EMSCRIPTEN_KEEPALIVE int th128_ui_advanced_expanded() { return mobile::expanded[mobile::Advanced]; }
EMSCRIPTEN_KEEPALIVE int th128_ui_information_expanded() { return mobile::expanded[mobile::Information]; }
EMSCRIPTEN_KEEPALIVE void th128_ui_expand(int panel, int expanded) {
    if (panel >= 0 && panel < mobile::PanelCount) mobile::expanded[panel] = expanded != 0;
}
EMSCRIPTEN_KEEPALIVE void th128_ui_focus(const char* label) { navigation::focus(label, true); }
EMSCRIPTEN_KEEPALIVE void th128_ui_enabled(int enabled) { ImGui::BeginDisabled(!enabled); }
EMSCRIPTEN_KEEPALIVE void th128_ui_end_enabled(int enabled) { ImGui::EndDisabled(!enabled); }
EMSCRIPTEN_KEEPALIVE void th128_ui_text(const char* text) { ImGui::TextWrapped("%s", text); }
EMSCRIPTEN_KEEPALIVE void th128_ui_scroll_text(const char* text) {
    if (ImGui::BeginChild("license", {0.0f, 120.0f}, true)) ImGui::TextWrapped("%s", text);
    ImGui::EndChild();
}
EMSCRIPTEN_KEEPALIVE void th128_ui_keys(int frame, unsigned keys, int aps) {
    static int last_frame = -1;
    if (frame != last_frame) {
        THPrac::RecordKey(128, keys);
        last_frame = frame;
    }
    THPrac::KeyRectStyle style;
    style.show_aps = aps != 0;
    style.text_color_press = style.text_color_release = IM_COL32(32,32,32,255);
    THPrac::KeysHUD(128, {256.f, 0.f}, {0.f, 0.f}, style, false, false);
}
EMSCRIPTEN_KEEPALIVE int th128_ui_speed(int* values, int reset) {
    return THPrac::TH128::THGuiSpeed(values, reset);
}
EMSCRIPTEN_KEEPALIVE unsigned th128_ui_tools(unsigned mask) {
    return THPrac::TH128::THGuiTools(mask);
}
EMSCRIPTEN_KEEPALIVE void th128_ui_info(int misses, int bombs) {
    THPrac::TH128::THGuiInfo(misses, bombs);
}
EMSCRIPTEN_KEEPALIVE void th128_ui_practice(int start, int rank, int mode, int focus, int route, int32_t* result) {
    ImGui::PushItemWidth(item_width);
    THPrac::TH128::THGuiPractice(start, rank, mode, focus, route, result);
    ImGui::PopItemWidth();
}
EMSCRIPTEN_KEEPALIVE void th128_ui_separator() { ImGui::Separator(); }
EMSCRIPTEN_KEEPALIVE void th128_ui_same_line() { ImGui::SameLine(); }
EMSCRIPTEN_KEEPALIVE int th128_ui_heading(const char* label, int open) {
    return ImGui::CollapsingHeader(label, open ? ImGuiTreeNodeFlags_DefaultOpen : 0);
}
EMSCRIPTEN_KEEPALIVE int th128_ui_button(const char* label) { return ImGui::Button(label); }
EMSCRIPTEN_KEEPALIVE int th128_ui_checkbox(const char* label, int value) {
    bool checked = value != 0;
    if (practice) navigation::Checkbox(label, &checked);
    else ImGui::Checkbox(label, &checked);
    return checked;
}
EMSCRIPTEN_KEEPALIVE int th128_ui_combo(const char* label, int index, const char* const* rows, int count) {
    ImGui::SetNextItemWidth(item_width);
    if (practice) navigation::Combo(label, &index, rows, count);
    else ImGui::Combo(label, &index, rows, count);
    return index;
}
EMSCRIPTEN_KEEPALIVE int th128_ui_input(const char* label, char* value, int size) {
    ImGui::SetNextItemWidth(140);
    return ImGui::InputText(label, value, size);
}
EMSCRIPTEN_KEEPALIVE void th128_ui_end() {
    THPrac::TH128::THGuiEnd();
    hit_regions.clear();
    for (const auto* window : ImGui::GetCurrentContext()->Windows) {
        if (window->Active && !window->Hidden && !window->IsFallbackWindow && !(window->Flags & ImGuiWindowFlags_NoMouseInputs))
            hit_regions.push_back(window->OuterRectClipped);
    }
    pack_draw();
}
}
