#pragma once

#include "RoomChoice.hpp"
#ifndef __EMSCRIPTEN__
#include <eagler/input/LauncherGamepad.hpp>
#include <eagler/input/LauncherKeyboard.hpp>
#endif
#include <SDL3/SDL.h>
#include <algorithm>

namespace eagler::overlay::detail {

class RoomWaitPanel {
    struct Text {
        const char *question, *wait, *end, *sending, *failed;
    };
    static constexpr Text labels[]{
        {"将结束全队本局", "继续等待", "确认退出", "正在通知全队…", "未收到确认，请重试"},
        {"End this run for everyone?", "Keep waiting", "End for all", "Notifying the team…", "No reply. Please retry."},
        {"全員のプレイを終了しますか？", "待機を続ける", "終了する", "全員に通知中…", "応答なし。再試行してください"}
    };
    enum class State { Waiting, Asking, Confirmed, Sending, Failed };
    State state = State::Waiting;
    RoomChoice controls;
    int language = 0;

#ifndef __EMSCRIPTEN__
    bool captureDevices = false;
    std::uint16_t lastPad = 0;
#endif
    void ReleaseDevices() {
#ifndef __EMSCRIPTEN__
        if (std::exchange(captureDevices,false)) input::Gamepads().CaptureMenu(false);
#endif
    }
    void Choose(int choice) {
        if (!Asking() || choice < 0) return;
        state = choice == 1 ? State::Confirmed : State::Waiting;
        ReleaseDevices();
        controls.Disarm();
    }

public:
    static void AppendGlyphs(std::string& glyphs) {
        for (auto& t : labels)
            for (auto text : {t.question,t.wait,t.end,t.sending,t.failed}) glyphs += text;
    }
    bool Asking() const { return state == State::Asking; }
    bool Pending() const { return state == State::Confirmed || state == State::Sending; }
    bool HasNotice() const { return Pending() || state == State::Failed; }
    const char* Notice(const char* waiting) const {
        const auto& t = labels[language];
        return Pending() ? t.sending : state == State::Failed ? t.failed : waiting;
    }
    void Ask(int locale, [[maybe_unused]] bool hasMenuMapper) {
        if (Pending() || Asking()) return;
        language = locale;
        state = State::Asking;
        controls.Disarm();
#ifndef __EMSCRIPTEN__
        // Some titles do not sample gameplay devices while the world is
        // stalled. In those titles the HUD owns the devices until dismissal.
        if (!hasMenuMapper) {
            int count = 0;
            const auto* held = input::GameWindowKeyboardState(&count);
            for (int i = 1; held && i < count; ++i)
                if (held[i]) input::Keyboard().CaptureTextKey(static_cast<SDL_Scancode>(i));
            captureDevices = true;
            lastPad = 0;
            input::Gamepads().CaptureMenu(true);
        }
#endif
    }
    void CancelInput() {
        ReleaseDevices();
        controls.CancelInput();
        if (Asking()) state = State::Waiting;
    }
    // Recovery dismisses an unanswered question. A request already sent to
    // the room remains that run's responsibility until it gets a reply.
    void Resume() {
        ReleaseDevices();
        controls.Disarm();
        if (state != State::Sending) state = State::Waiting;
    }
    bool Take() {
        if (state != State::Confirmed) return false;
        state = State::Sending;
        return true;
    }
    void Resolve(bool delivered) {
        if (state == State::Sending) state = delivered ? State::Waiting : State::Failed;
    }
    void Navigate(std::uint16_t held, std::uint16_t edge, RoomMenuBindings keys) {
        Choose(controls.Navigate(held,edge,keys,0));
    }
    // Titles without a menu action mapper deliver SDL events. Only a fresh
    // down event can operate a visible choice, never key repeat or release.
    void KeyDown(SDL_Scancode key) {
#ifndef __EMSCRIPTEN__
        key = input::Keyboard().MappedScancode(key);
#endif
        constexpr RoomMenuBindings keys{1,2,4,8,16,32};
        std::uint16_t action;
        switch (key) {
        case SDL_SCANCODE_UP: case SDL_SCANCODE_LEFT: action = keys.left; break;
        case SDL_SCANCODE_DOWN: case SDL_SCANCODE_RIGHT: action = keys.right; break;
        case SDL_SCANCODE_Z: case SDL_SCANCODE_RETURN: case SDL_SCANCODE_KP_ENTER:
        case SDL_SCANCODE_SPACE: action = keys.confirm; break;
        case SDL_SCANCODE_X: case SDL_SCANCODE_ESCAPE: action = keys.cancel; break;
        default: return;
        }
        Navigate(0,0,keys);
        Navigate(action,action,keys);
    }
    bool BeginPointer(float x, float y) {
        return Asking() && controls.BeginPointer(x,y);
    }
    bool UpdatePointer(float x, float y, bool up, bool cancelled = false) {
        if (!controls.Captured()) return false;
        Choose(controls.UpdatePointer(x,y,up,cancelled));
        return true;
    }
    void Draw(HudRect canvas, float scale, ImFont* face) {
#ifndef __EMSCRIPTEN__
        if (captureDevices) {
            constexpr RoomMenuBindings keys{0x10,0x20,0x40,0x80,0x201,0x0a};
            const std::uint16_t pad = input::Gamepads().MenuButtons();
            Navigate(pad,pad & ~std::exchange(lastPad,pad),keys);
            if (!Asking()) return;
        }
#endif
        if (!face) face = ImGui::GetFont();
        const float unit = std::min({scale,(canvas.max.x-canvas.min.x)/348,(canvas.max.y-canvas.min.y)/116});
        if (unit <= 0) return;
        const auto& t = labels[language];
        const float x = (canvas.min.x+canvas.max.x)*.5f;
        const float y = (canvas.min.y+canvas.max.y)*.5f;
        auto& draw = *ImGui::GetForegroundDrawList();
        draw.AddRectFilled(canvas.min,canvas.max,IM_COL32(0,0,0,120));
        draw.AddRectFilled({x-166*unit,y-54*unit},{x+166*unit,y+54*unit},IM_COL32(19,22,30,250),7*unit);
        const auto extent = face->CalcTextSizeA(20,FLT_MAX,0,t.question);
        draw.AddText(face,20*unit,{x-extent.x*.5f*unit,y-35*unit},IM_COL32(255,238,185,255),t.question);
        controls.Draw(face,x,y+4*unit,unit,t.wait,t.end);
    }
};

}
