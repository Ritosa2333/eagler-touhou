#pragma once

#include "Host.hpp"
#include "Content.hpp"
#include <eagler/overlay/RoomWaitDecision.hpp>
#include <eagler/presentation/SdlGameViewport.hpp>
#include <SDL3_ttf/SDL_ttf.h>
#include <utility>

namespace eagler::pc98 {

// The PC-98 host uses an SDL renderer and samples the first local pad on
// every tick, independently of the seat assigned by the launcher.
class WaitMenu final : public RoomControls {
    overlay::RoomWaitDecision decision_;
    static constexpr SDL_FRect leave{458,344,166,44}, keep{100,208,210,46}, end{330,208,210,46};
    static constexpr const char* waiting[]{
        "等待其他玩家输入，恢复后自动继续", "Waiting for other players", "他のプレイヤーの入力を待っています"};
    static constexpr const char* exitLabel[]{"退出本局", "Exit run", "終了する"};
    int locale_=1;
    bool waiting_=false,right_=false,neutral_=false,padCaptured_=false;
    unsigned previous_=0;
    std::bitset<SDL_SCANCODE_COUNT> captured_;
    int pressed_=-1;
    SDL_FingerID finger_=0;
    bool touch_=false;
    std::string fonts_;
    TTF_Font* font_=nullptr;
    bool tried_=false,ttf_=false;

    void Open() {
        if (decision_.Ask(locale_)) {
            neutral_=right_=false;
            pressed_=-1;
        }
    }

    int Hit(float x,float y) const {
        const SDL_FPoint point{x,y};
        if (decision_.Asking()) {
            if (SDL_PointInRectFloat(&point,&keep)) return 0;
            if (SDL_PointInRectFloat(&point,&end)) return 1;
        } else if (!decision_.Pending() && waiting_ && SDL_PointInRectFloat(&point,&leave)) return 2;
        return -1;
    }

    void OpenFont() {
        if (tried_) return;
        tried_=true;
        if (!(ttf_=TTF_Init())) return;
        auto load=[&](const std::filesystem::path& path){
            const auto bytes=path.u8string();
            if (!font_) font_=TTF_OpenFont(reinterpret_cast<const char*>(bytes.c_str()),18);
        };
        if (!fonts_.empty()) {
            const auto dir=Utf8Path(fonts_);
            load(dir/"unifont.otf");
            load(dir/"../unifont.otf");
        }
        if (const char* base=SDL_GetBasePath()) load(Utf8Path(base)/"unifont.otf");
        if (!font_) SDL_ClearError();
    }

    void Text(SDL_Renderer* renderer,const char* label,const char* fallback,float x,float y) const {
        SDL_SetRenderDrawColor(renderer,255,255,255,255);
        if (font_) {
            if (auto* surface=TTF_RenderText_Blended(font_,label,0,{255,255,255,255})) {
                const SDL_FRect rect{x-surface->w*.5f,y-surface->h*.5f,float(surface->w),float(surface->h)};
                auto* texture=SDL_CreateTextureFromSurface(renderer,surface);
                SDL_DestroySurface(surface);
                if (texture) {
                    const bool drawn=SDL_RenderTexture(renderer,texture,nullptr,&rect);
                    SDL_DestroyTexture(texture);
                    if (drawn) return;
                }
            }
        }
        SDL_RenderDebugText(renderer,x-4*SDL_strlen(fallback),y-4,fallback);
    }

public:
    ~WaitMenu() {
        if (font_) TTF_CloseFont(font_);
        if (ttf_) TTF_Quit();
    }
    void Configure(const Options& options) {
        locale_=options.language=="ja" || options.language=="jp" ? 2 :
                options.language.starts_with("zh") ? 0 : 1;
        fonts_=options.fonts;
    }
    void NewRun() {
        decision_={};
        waiting_=false;
        CancelInput();
    }
    void SetWaiting(bool waiting) {
        if (waiting_ && !waiting) {
            decision_.Resume();
            pressed_=-1;
        }
        waiting_=waiting;
    }
    bool Visible() const { return waiting_ || decision_.HasNotice(); }
    bool Pending() const { return decision_.Pending(); }
    bool Take() { return decision_.Take(); }
    void Resolve(bool received) { decision_.Resolve(received); }
    void CancelInput() override {
        pressed_=-1;
        neutral_=false;
        decision_.CancelInput();
    }
    bool Pointer(SDL_Window* window,const SDL_Event& event) override {
        if (!Visible() && pressed_<0) return false;
        const auto type=event.type;
        const bool touch=type==SDL_EVENT_FINGER_DOWN || type==SDL_EVENT_FINGER_UP || type==SDL_EVENT_FINGER_MOTION;
        const bool mouse=type==SDL_EVENT_MOUSE_MOTION;
        if (!touch && !mouse && type!=SDL_EVENT_MOUSE_BUTTON_DOWN && type!=SDL_EVENT_MOUSE_BUTTON_UP) return false;
        if (!touch && (mouse ? event.motion.which : event.button.which)==SDL_TOUCH_MOUSEID) return false;
        if (!touch && !mouse && event.button.button!=SDL_BUTTON_LEFT) return false;
        const bool down=type==SDL_EVENT_FINGER_DOWN || type==SDL_EVENT_MOUSE_BUTTON_DOWN;
        const bool up=type==SDL_EVENT_FINGER_UP || type==SDL_EVENT_MOUSE_BUTTON_UP;
        float x,y;
        if (touch) {
            const auto view=presentation::SdlGameViewport(window);
            x=view.TouchX(event.tfinger.x)*640;
            y=view.TouchY(event.tfinger.y)*400;
        } else {
            x=mouse ? event.motion.x : event.button.x;
            y=mouse ? event.motion.y : event.button.y;
            if (!presentation::GamePointer(window,x,y)) return false;
            y*=400.f/480.f;
        }
        const int hit=Hit(x,y);
        if (down && pressed_<0 && hit>=0) {
            pressed_=hit;
            touch_=touch;
            if (touch) finger_=event.tfinger.fingerID;
            return true;
        }
        // A finger already driving the game must still deliver its release.
        // Ignore new gameplay presses on the dialog, preserving the vote strip.
        if (pressed_<0 || touch!=touch_ || (touch && finger_!=event.tfinger.fingerID))
            return down && decision_.Asking() && y>60;
        if (up || pressed_!=hit) {
            const int choice=std::exchange(pressed_,-1);
            if (up && hit==choice) {
                if (choice==2) Open();
                else decision_.Choose(choice);
            }
        }
        return true;
    }

    void Filter(Input& input) override {
        constexpr unsigned left=1,right=2,yes=4,no=8,open=16;
        auto* pad=input.pads[0];
        const auto button=[&](SDL_GamepadButton b){return pad && SDL_GetGamepadButton(pad,b);};
        const int x=pad ? SDL_GetGamepadAxis(pad,SDL_GAMEPAD_AXIS_LEFTX) : 0;
        const int y=pad ? SDL_GetGamepadAxis(pad,SDL_GAMEPAD_AXIS_LEFTY) : 0;
        unsigned held=0;
        if (x < -16384 || y < -16384 || button(SDL_GAMEPAD_BUTTON_DPAD_LEFT) || button(SDL_GAMEPAD_BUTTON_DPAD_UP)) held|=left;
        if (x > 16384 || y > 16384 || button(SDL_GAMEPAD_BUTTON_DPAD_RIGHT) || button(SDL_GAMEPAD_BUTTON_DPAD_DOWN)) held|=right;
        if (button(SDL_GAMEPAD_BUTTON_SOUTH)) held|=yes;
        if (button(SDL_GAMEPAD_BUTTON_EAST)) held|=no;
        if (button(SDL_GAMEPAD_BUTTON_START)) held|=open;
        const unsigned padKeys=held;
        if (input.keys[SDL_SCANCODE_RIGHT] || input.keys[SDL_SCANCODE_DOWN]) held|=right;
        if (input.keys[SDL_SCANCODE_LEFT] || input.keys[SDL_SCANCODE_UP]) held|=left;
        if (input.keys[SDL_SCANCODE_Z]) held|=yes;
        if (input.keys[SDL_SCANCODE_X]) held|=no;
        if (input.keys[SDL_SCANCODE_ESCAPE]) held|=open;
        const unsigned edge=held & ~std::exchange(previous_,held);
        if (waiting_ && (edge & open)) Open();
        captured_&=input.keys;
        if (!padKeys) padCaptured_=false;
        if (decision_.Asking() || decision_.Pending()) {
            for (auto key:{SDL_SCANCODE_UP,SDL_SCANCODE_DOWN,SDL_SCANCODE_LEFT,SDL_SCANCODE_RIGHT,
                           SDL_SCANCODE_Z,SDL_SCANCODE_X,SDL_SCANCODE_ESCAPE})
                if (input.keys[key]) captured_.set(key);
            padCaptured_=padKeys!=0;
            if (!held) neutral_=true;
            if (neutral_ && decision_.Asking()) {
                if (edge & (left|right)) {
                    if (bool(held & left)!=bool(held & right)) right_=held & right;
                } else if (edge & no) decision_.Choose(0);
                else if (edge & yes) decision_.Choose(right_);
            }
        }
        input.keys&=~captured_;
        if (padCaptured_) input.pads[0]=nullptr;
    }

    void Draw(SDL_Renderer* renderer) {
        OpenFont();
        auto rect=[&](SDL_FRect box,bool selected=false) {
            SDL_SetRenderDrawColor(renderer,22,16,33,255);
            SDL_RenderFillRect(renderer,&box);
            SDL_SetRenderDrawColor(renderer,selected?255:128,selected?241:145,selected?180:160,255);
            SDL_RenderRect(renderer,&box);
        };
        const auto& english=overlay::RoomWaitDecision::labels[1];
        if (decision_.Asking()) {
            const auto& t=decision_.Labels();
            rect({84,138,472,132});
            Text(renderer,t.question,english.question,320,172);
            rect(keep,!right_);
            rect(end,right_);
            Text(renderer,t.wait,english.wait,205,231);
            Text(renderer,t.end,english.end,435,231);
        } else {
            rect({8,336,624,60});
            Text(renderer,decision_.Notice(waiting[locale_]),
                decision_.Pending()?"Notifying the team...":decision_.HasNotice()?english.failed:waiting[1],230,366);
            if (!decision_.Pending()) {
                rect(leave,true);
                Text(renderer,exitLabel[locale_],exitLabel[1],541,366);
            }
        }
    }
};
}
