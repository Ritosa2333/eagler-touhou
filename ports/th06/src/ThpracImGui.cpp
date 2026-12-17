#include "ThpracImGui.hpp"
#include <eagler/thprac/PracticePointer.hpp>
#include <eagler/thprac/PracticeMobilePanels.hpp>
#include <imgui_internal.h>
#include <deque>
#include <cmath>

#ifdef TH_ENABLE_THPRAC
#include <eagler/thprac/PracticeSdlKeyboard.hpp>

#include "Controller.hpp"
#include "FileSystem.hpp"
#include "GameWindow.hpp"
#include "Supervisor.hpp"
#include "graphics/Gles.hpp"
#include "portable/sdl.hpp"
#include <SDL3_image/SDL_image.h>
#include <vector>
#include <filesystem>
namespace THPrac::TH06 {
bool THGuiCreate(int);
void THGuiUpdate(uint16_t, uint16_t, uint16_t);
void THGuiClose();
bool ConsumeScreenshot();
bool RedrawWholeFrame();
}
#include "utils.hpp"
#include <SDL3/SDL.h>

#include <algorithm>
#include <cstddef>
#include <cstdio>
#include <cfloat>

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#endif

#if defined(_WIN32) && !defined(__EMSCRIPTEN__)
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <Windows.h>
#endif

namespace ThpracImGui
{
namespace
{
bool g_Initialized = false;
float g_MouseWheel = 0.0f;
float g_MouseWheelH = 0.0f;
bool g_MouseButtons[5] = {};
float g_MouseClientX = 0.0f;
float g_MouseClientY = 0.0f;
bool g_MousePositionValid = false;
enum class MousePositionSource { None, Window, Touch, Bridge };
MousePositionSource g_MousePositionSource = MousePositionSource::None;
bool g_ProcessingBridgeMouseEvent = false;
eagler::thprac::PracticePointer g_PracticePointers;
bool g_PrimaryTouchActive = false;
std::int64_t g_PrimaryTouchId = 0;
struct PointerEdge { int type; float x, y; };
std::deque<PointerEdge> g_PointerEdges;

Locale DetectLocale()
{
#ifdef __EMSCRIPTEN__
    const int locale = EM_ASM_INT({
        const value = Module.eaglerOptions?.thpracLocale;
        if (value === 'zh-CN') return 1;
        if (value === 'ja-JP') return 2;
        return 0;
    });
    if (locale == 1)
        return Locale::ZhCN;
    if (locale == 2)
        return Locale::JaJP;
    return Locale::EnUS;
#endif
#if defined(_WIN32) && !defined(__EMSCRIPTEN__)
    switch (GetUserDefaultUILanguage() & 0x03ff)
    {
    case 0x4:
        return Locale::ZhCN;
    case 0x11:
        return Locale::JaJP;
    case 0x9:
        return Locale::EnUS;
    default:
        break;
    }
#endif
    return Locale::EnUS;
}
void ApplyMouseInput()
{
    if (!g_PointerEdges.empty()) {
        const auto edge = g_PointerEdges.front();
        g_PointerEdges.pop_front();
        SDL_Event event{};
        event.type = edge.type == 1 ? SDL_EVENT_MOUSE_BUTTON_DOWN : SDL_EVENT_MOUSE_BUTTON_UP;
        event.button.button = SDL_BUTTON_LEFT;
        event.button.x = edge.x; event.button.y = edge.y;
        g_ProcessingBridgeMouseEvent = true;
        ProcessEvent(event);
        g_ProcessingBridgeMouseEvent = false;
    }
    ImGuiIO &io = ImGui::GetIO();

    // Original thprac only requires the game to be the foreground window for
    // mouse position, while button state is latched immediately by Win32
    // DOWN/UP messages.  Do not gate either on SDL mouse focus: the click that
    // moves focus into the game is itself a valid first interaction.
    io.MousePos = ImVec2(-FLT_MAX, -FLT_MAX);
    if (g_GameWindow.window != nullptr)
    {
        // Keep the cached client position fresh while SDL has mouse focus.
        // ProcessEvent() also updates it from motion/button event coordinates,
        // which is what preserves the focus-acquiring first click.
        if (g_MousePositionSource != MousePositionSource::Bridge &&
            g_MousePositionSource != MousePositionSource::Touch &&
            SDL_GetMouseFocus() == g_GameWindow.window)
        {
            float mouseX = 0.0f;
            float mouseY = 0.0f;
            SDL_GetMouseState(&mouseX, &mouseY);
            g_MouseClientX = mouseX;
            g_MouseClientY = mouseY;
            g_MousePositionValid = true;
            g_MousePositionSource = MousePositionSource::Window;
        }

        if (g_MousePositionValid && g_MousePositionSource == MousePositionSource::Bridge)
        {
            io.MousePos.x = g_MouseClientX;
            io.MousePos.y = g_MouseClientY;
        }
        else
        {
            int windowWidth = 0;
            int windowHeight = 0;
            SDL_GetWindowSize(g_GameWindow.window, &windowWidth, &windowHeight);
            if (windowWidth > 0 && windowHeight > 0 && g_MousePositionValid &&
                (g_MousePositionSource == MousePositionSource::Touch ||
                 SDL_GetKeyboardFocus() == g_GameWindow.window))
            {
                const float scaleX = static_cast<float>(windowWidth) / 640.0f;
                const float scaleY = static_cast<float>(windowHeight) / 480.0f;
                const float scale = std::min(scaleX, scaleY);
                const float renderWidth = 640.0f * scale;
                const float renderHeight = 480.0f * scale;
                const float renderX = (static_cast<float>(windowWidth) - renderWidth) * 0.5f;
                const float renderY = (static_cast<float>(windowHeight) - renderHeight) * 0.5f;

                if (scale > 0.0f && g_MouseClientX >= renderX && g_MouseClientX < renderX + renderWidth &&
                    g_MouseClientY >= renderY && g_MouseClientY < renderY + renderHeight)
                {
                    io.MousePos.x = (g_MouseClientX - renderX) / scale;
                    io.MousePos.y = (g_MouseClientY - renderY) / scale;
                }
            }
        }
    }

    for (int index = 0; index < 5; ++index)
        io.MouseDown[index] = g_MouseButtons[index];

    io.MouseWheel += g_MouseWheel;
    io.MouseWheelH += g_MouseWheelH;
    g_MouseWheel = 0.0f;
    g_MouseWheelH = 0.0f;
}

std::uint16_t BuildGameInputPulse(std::uint16_t buttons, std::uint16_t previousButtons,
                                  bool eighthFrameRepeat, bool sampled)
{
    if (!sampled)
        return 0;

    std::uint16_t pulse = 0;
    static constexpr std::uint16_t repeatedButtons[] = {
        TH_BUTTON_UP, TH_BUTTON_DOWN, TH_BUTTON_LEFT, TH_BUTTON_RIGHT,
    };
    for (const std::uint16_t button : repeatedButtons)
    {
        if ((buttons & button) != 0 && (((previousButtons & button) == 0) || eighthFrameRepeat))
            pulse |= button;
    }

    static constexpr std::uint16_t edgeButtons[] = {
        TH_BUTTON_SELECTMENU, TH_BUTTON_RETURNMENU, TH_BUTTON_FOCUS,
    };
    for (const std::uint16_t button : edgeButtons)
    {
        if ((buttons & button) != 0 && (previousButtons & button) == 0)
            pulse |= button;
    }
    return pulse;
}
}

void ProcessEvent(const SDL_Event &event)
{
    if (!g_Initialized)
        return;

    auto mouseButtonIndex = [](Uint8 button) -> int {
        switch (button)
        {
        case SDL_BUTTON_LEFT: return 0;
        case SDL_BUTTON_RIGHT: return 1;
        case SDL_BUTTON_MIDDLE: return 2;
        case SDL_BUTTON_X1: return 3;
        case SDL_BUTTON_X2: return 4;
        default: return -1;
        }
    };

    switch (event.type)
    {
    case SDL_EVENT_MOUSE_MOTION:
        if (!g_ProcessingBridgeMouseEvent && event.motion.which == SDL_TOUCH_MOUSEID) break;
        g_MouseClientX = event.motion.x;
        g_MouseClientY = event.motion.y;
        g_MousePositionValid = true;
        g_MousePositionSource = g_ProcessingBridgeMouseEvent ? MousePositionSource::Bridge :
            event.motion.which == SDL_TOUCH_MOUSEID ? MousePositionSource::Touch : MousePositionSource::Window;
        break;
    case SDL_EVENT_MOUSE_BUTTON_DOWN:
    case SDL_EVENT_MOUSE_BUTTON_UP:
    {
        if (!g_ProcessingBridgeMouseEvent && event.button.which == SDL_TOUCH_MOUSEID) break;
        const int index = mouseButtonIndex(event.button.button);
        g_MouseClientX = event.button.x;
        g_MouseClientY = event.button.y;
        g_MousePositionValid = true;
        g_MousePositionSource = g_ProcessingBridgeMouseEvent ? MousePositionSource::Bridge :
            event.button.which == SDL_TOUCH_MOUSEID ? MousePositionSource::Touch : MousePositionSource::Window;
        if (index >= 0)
            g_MouseButtons[index] = event.type == SDL_EVENT_MOUSE_BUTTON_DOWN;
        bool anyDown = false;
        for (const bool down : g_MouseButtons)
            anyDown = anyDown || down;
        // Match the original Win32 backend's SetCapture/ReleaseCapture. SDL's
        // auto-capture normally does this too, but requesting it explicitly
        // keeps drag/release semantics deterministic across platforms.
        SDL_CaptureMouse(anyDown);
        break;
    }
    case SDL_EVENT_MOUSE_WHEEL:
        g_MouseWheel += event.wheel.y;
        g_MouseWheelH += event.wheel.x;
        break;
    case SDL_EVENT_WINDOW_FOCUS_LOST:
    case SDL_EVENT_WILL_ENTER_BACKGROUND:
    case SDL_EVENT_DID_ENTER_BACKGROUND:
        CancelLogicalPointers();
        for (bool &down : g_MouseButtons)
            down = false;
        g_MousePositionValid = false;
        g_MousePositionSource = MousePositionSource::None;
        SDL_CaptureMouse(false);
        break;
    default:
        break;
    }
}

void CancelLogicalPointers()
{
    g_PracticePointers.reset();
    g_PrimaryTouchActive = false;
    g_PointerEdges.clear();
    for (auto& down : g_MouseButtons) down = false;
    g_MousePositionValid = false;
}

bool RouteTouchPointer(unsigned type, std::int64_t id, float x, float y, bool logical, float* gameDownX, float* gameDownY)
{
    if (!g_Initialized || type > 3) return false;
    if (type == 3) {
        const bool owned = g_PracticePointers.cancel(id);
        if (owned && g_PrimaryTouchActive && id == g_PrimaryTouchId) {
            g_PrimaryTouchActive = false;
            g_PointerEdges.clear();
            g_MouseButtons[0] = false;
            g_MousePositionValid = false;
        }
        return owned;
    }
    if (!std::isfinite(x) || !std::isfinite(y)) return false;
    if (logical) { x *= 640.f; y *= 480.f; }
    else {
        int width=0,height=0; SDL_GetWindowSize(g_GameWindow.window,&width,&height);
        const float scale=std::min(float(width)/640.f,float(height)/480.f);
        if (!(scale>0)) return false;
        x=(x*width-(width-640.f*scale)*.5f)/scale;
        y=(y*height-(height-480.f*scale)*.5f)/scale;
    }
    bool hit = ImGui::IsPopupOpen(nullptr, ImGuiPopupFlags_AnyPopupId | ImGuiPopupFlags_AnyPopupLevel);
    if (type == 0) {
        for (auto* window : ImGui::GetCurrentContext()->Windows)
            if (window->Active && !window->Hidden && !(window->Flags & ImGuiWindowFlags_NoMouseInputs) &&
                window->OuterRectClipped.Contains({x,y})) { hit=true; break; }
        if (g_PrimaryTouchActive && id == g_PrimaryTouchId) {
            CancelLogicalPointers();
        }
    }
    using Route=eagler::thprac::PracticePointer::TouchRoute;
    const auto decision=g_PracticePointers.route_touch(type,id,hit,type==0&&eagler::thprac::mobile::passive_pointer(x,y),x,y);
    if(decision.route==Route::Pending)return true;
    if(decision.route==Route::Tap){ProcessLogicalPointer(1,decision.x,decision.y);ProcessLogicalPointer(2,x,y);return true;}
    if(decision.route==Route::BeginGame){
        float nx=decision.x/640.f,ny=decision.y/480.f;
        if(!logical){int width=0,height=0;SDL_GetWindowSize(g_GameWindow.window,&width,&height);const float scale=std::min(float(width)/640.f,float(height)/480.f);if(width>0&&height>0){nx=(decision.x*scale+(width-640.f*scale)*.5f)/width;ny=(decision.y*scale+(height-480.f*scale)*.5f)/height;}}
        if(gameDownX)*gameDownX=nx;if(gameDownY)*gameDownY=ny;return false;
    }
    if(decision.route==Route::Game)return false;
    if (type == 0 && !g_PrimaryTouchActive) { g_PrimaryTouchActive=true; g_PrimaryTouchId=id; }
    if (g_PrimaryTouchActive && id == g_PrimaryTouchId) {
        ProcessLogicalPointer(type==0?1:type==2?2:0,x,y);
        if (type==2) g_PrimaryTouchActive=false;
    }
    return true;
}

void ProcessLogicalPointer(int type, float x, float y)
{
    if (!g_Initialized || !std::isfinite(x) || !std::isfinite(y)) return;
    if (type == 1 || type == 2) {
        if (g_PointerEdges.size() >= 64) { CancelLogicalPointers(); return; }
        g_PointerEdges.push_back({type,x,y});
    }
    SDL_Event event = {};
    if (type == 0)
    {
        event.type = SDL_EVENT_MOUSE_MOTION;
        event.motion.x = x;
        event.motion.y = y;
    }
    else if (type == 1 || type == 2)
    {
        event.type = type == 1 ? SDL_EVENT_MOUSE_BUTTON_DOWN : SDL_EVENT_MOUSE_BUTTON_UP;
        event.button.button = SDL_BUTTON_LEFT;
        event.button.x = x;
        event.button.y = y;
    }
    else
    {
        return;
    }
    g_ProcessingBridgeMouseEvent = true;
    ProcessEvent(event);
    g_ProcessingBridgeMouseEvent = false;
}

bool ConsumeScreenshot() { return g_Initialized && THPrac::TH06::ConsumeScreenshot(); }
bool RedrawWholeFrame() { return g_Initialized && THPrac::TH06::RedrawWholeFrame(); }

double Interval()
{
    return THPrac::Sdl::interval;
}

void Render(std::uint16_t buttons, bool updated, float delta)
{
    if (!g_Initialized) {
#ifdef __EMSCRIPTEN__
        if (!EM_ASM_INT({return !!Module.eaglerOptions?.thpracEnabled;})) return;
#endif
        if (!THPrac::TH06::THGuiCreate(int(DetectLocale()))) return;
        g_Initialized = THPrac::Sdl::enabled = true;
    }
    if (updated) {
        ImGui::GetIO().DeltaTime = std::max(delta, 0.001f);
        THPrac::TH06::THGuiUpdate(buttons, g_LastFrameInput,
            BuildGameInputPulse(buttons, g_LastFrameInput, g_IsEigthFrameOfHeldInput != 0, true));
    }
    if (const auto* data = ImGui::GetDrawData())
        static_cast<GlesGraphics *>(g_GfxBackend)->RenderImGui(data);
}

void Shutdown()
{
    if (!g_Initialized) return;
    CancelLogicalPointers();
    THPrac::TH06::THGuiClose();
    g_Initialized = THPrac::Sdl::enabled = false;
}

void SampleInput()
{
    ApplyMouseInput();
    eagler::thprac::sdl_keyboard_frame(ImGui::GetIO());
}

} // namespace ThpracImGui

namespace THPrac {
ImTextureID ReadImage(const char* name, const unsigned char* data, size_t length, ImVec2* size)
{
    auto* renderer = dynamic_cast<GlesGraphics*>(g_GfxBackend);
    if (!renderer) return nullptr;
    auto* image = name ? IMG_Load(name) : nullptr;
    if (!image && data && length)
        image = IMG_Load_IO(SDL_IOFromConstMem(data, length), true);
    if (!image) return nullptr;
    auto* rgba = SDL_ConvertSurface(image, SDL_PIXELFORMAT_RGBA32);
    SDL_DestroySurface(image);
    if (!rgba) return nullptr;
    size_t stride = size_t(rgba->w) * 4;
    std::vector<unsigned char> pixels(stride * rgba->h);
    for (int y = 0; y < rgba->h; ++y)
        std::memcpy(pixels.data() + y * stride, static_cast<const unsigned char*>(rgba->pixels) +
                    size_t(y) * rgba->pitch, stride);
    auto texture = renderer->CreateImGuiTexture(rgba->w, rgba->h, pixels.data());
    if (size) *size = {float(rgba->w), float(rgba->h)};
    SDL_DestroySurface(rgba);
    return reinterpret_cast<ImTextureID>(uintptr_t(texture));
}

void ReleaseImage(ImTextureID texture)
{
    if (auto* renderer = dynamic_cast<GlesGraphics*>(g_GfxBackend))
        renderer->ReleaseImGuiTexture(u32(uintptr_t(texture)));
}

#ifdef _WIN32
std::wstring LauncherGetDataDir() { return std::filesystem::u8path(FileSystem::GetPrefPath("")).wstring(); }
#else
std::string LauncherGetDataDir() { return FileSystem::GetPrefPath(""); }
#endif
namespace Gui {
const char* LocaleFontPath()
{
    static const auto font = FileSystem::GetBasePath("unifont.otf");
    return font.c_str();
}
void ImplWin32UpdateMousePos(bool) { ThpracImGui::SampleInput(); }
}
}


#ifdef __EMSCRIPTEN__
extern "C" EMSCRIPTEN_KEEPALIVE void TouhouThpracMouseEvent(std::int32_t type, float x, float y)
{
    ThpracImGui::ProcessLogicalPointer(type, x, y);
}
#endif

#endif
