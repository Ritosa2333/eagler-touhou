#include "Scenario.hpp"
#include <eagler/input/NativeTouch.hpp>
#include <eagler/overlay/ChatHud.hpp>
#include <eagler/overlay/SdlImGuiOverlay.hpp>
#ifndef PROBE_BASELINE
#include "input/TouchLayer.hpp"
#include <eagler/input/SdlWindowInput.hpp>
#include "overlay/ImGuiHost.hpp"
#endif
#include <GLES3/gl3.h>
#include <imgui_impl_opengl3.h>
#include <algorithm>
#include <stdexcept>

using namespace eagler;
using Json = nlohmann::json;
void SubmitOverlayDrawData(ImDrawData* data);
namespace overlay_probe {
void check(bool value, const char* what) {
    if (!value) throw std::runtime_error(std::string(what)+" | "+SDL_GetError());
}

namespace {
SDL_Window* window;
overlay::SdlImGuiOverlay panel;
overlay::ChatHud chat;
bool combined, expanded, routed;
overlay::ChatComposer composer;
ImVec2 sendButton;
// Default joystick controls in the 960x540 probe window. The comparison
// build predates the move of Focus and Practice into the right-hand group.
#ifdef PROBE_BASELINE
const ImVec2 focusButton{102,268}, practiceButton{903,235};
#else
const ImVec2 focusButton{794,270}, practiceButton{846,204};
#endif
std::string sent;
const char* pending;
int previews, changes, musicLevel, effectsLevel;
void preview(int music, int effects) {
    ++previews;
    musicLevel=music;
    effectsLevel=effects;
}
void preferences(int music, int effects, bool) {
    ++changes;
    musicLevel=music;
    effectsLevel=effects;
}
struct Submission {
    ImGuiContext* context;
    ImTextureID texture;
    int width, height, vertices;
};
std::vector<Submission> submissions;

void contents() {
#ifndef PROBE_BASELINE
    if (combined) check(touch::detail::DrawControls(window), "composed controls");
#endif
    static const std::vector<overlay::ChatHudMessage> messages{
        {"P2","等一下"}, {"P1","跟着我"}, {"P2","我开 Bomb"}, {"P1","继续吧"},
        {"P2","分开走"}, {"P1","测试聊天"}, {"P2","最后一局吧"},
    };
    if (pending) {
        ImGui::GetIO().AddInputCharactersUTF8(pending);
        pending=nullptr;
    }
    chat.Draw({{160,30},{800,510}},784,485,1,messages,panel.BoldFont(),expanded,
        [](float width, float scale) {
            const auto action=composer.Draw(width,scale,true,9,
                [](unsigned) -> std::string_view { return "继续吧"; });
            if (!action.text.empty()) sent=action.text;
            sendButton=ImGui::GetItemRectMin();
        });
}

void frame(ImGuiContext* previous) {
    submissions.clear();
    if (!combined) touch::Render(window);
#ifdef PROBE_BASELINE
    panel.Draw(contents);
#else
    panel.Draw(contents,combined ? touch::detail::PreparePanelInput : nullptr);
#endif
    check(ImGui::GetCurrentContext() == previous, "nested context lost");
    check(submissions.size() == (combined ? 1u : 2u), "wrong draw count");
    if (!combined) {
        check(submissions[0].context != submissions[1].context, "context alias");
        check(submissions[0].texture != submissions[1].texture, "font texture alias");
    }
    check(glGetError()==GL_NO_ERROR,"draw");
}

void finger(SDL_EventType type, SDL_FingerID id, float x, float y) {
    SDL_Event event{};
    event.type = type;
    event.tfinger.windowID = SDL_GetWindowID(window);
    event.tfinger.touchID = 1;
    event.tfinger.fingerID = id;
    event.tfinger.x = x / 960.f;
    event.tfinger.y = y / 540.f;
    touch::ProcessEvent(event,nullptr);
}

SDL_Event mouseEvent(SDL_EventType type, float x, float y) {
    SDL_Event event{};
    event.type=type;
    if (type==SDL_EVENT_MOUSE_MOTION) {
        event.motion.windowID=SDL_GetWindowID(window);
        event.motion.x=x;
        event.motion.y=y;
    } else {
        event.button.windowID=SDL_GetWindowID(window);
        event.button.button=SDL_BUTTON_LEFT;
        event.button.down=type==SDL_EVENT_MOUSE_BUTTON_DOWN;
        event.button.x=x;
        event.button.y=y;
    }
    return event;
}

void clickChat(ImGuiContext* previous, float x, float y) {
    for(auto type : {SDL_EVENT_MOUSE_MOTION, SDL_EVENT_MOUSE_BUTTON_DOWN, SDL_EVENT_MOUSE_BUTTON_UP}) {
        panel.HandleEvent(mouseEvent(type,x,y));
        frame(previous);
    }
}

#ifndef PROBE_BASELINE
void exerciseSliderTiming(ImGuiContext* previous, int music, int effects) {
    // Both sliders were just released at x=851. Start on the music knob so
    // that losing the last motion would also suppress the change callback.
    const auto draw = [&] { frame(previous); };
    auto mouse = [](SDL_EventType type, float x) {
        check(touch::ProcessEvent(mouseEvent(type,x,134),nullptr),"slider mouse routing");
    };
    int endpoint = -1;
    for (int gaps : {2,1,0}) {
        touch::SetVolumes(music,effects);
        const int before = changes;
        mouse(SDL_EVENT_MOUSE_BUTTON_DOWN,851);
        if (gaps >= 1) draw();
        mouse(SDL_EVENT_MOUSE_MOTION,840);
        mouse(SDL_EVENT_MOUSE_MOTION,826);
        if (gaps == 2) draw();
        mouse(SDL_EVENT_MOUSE_BUTTON_UP,826);
        for (int i=0;i<4;++i) draw();
        if (gaps == 2) endpoint = musicLevel;
        check(endpoint < music && musicLevel == endpoint && effectsLevel == effects &&
              changes == before+1,"slider endpoint and single commit");
    }
    const int before = changes;
    finger(SDL_EVENT_FINGER_DOWN,7,851,178);
    finger(SDL_EVENT_FINGER_MOTION,7,826,178);
    finger(SDL_EVENT_FINGER_UP,7,826,178);
    for (int i=0;i<4;++i) draw();
    check(changes == before+1 && effectsLevel == endpoint && musicLevel == endpoint,
          "adjacent touch slider endpoint");
    mouse(SDL_EVENT_MOUSE_BUTTON_DOWN,851);
    mouse(SDL_EVENT_MOUSE_MOTION,826);
    mouse(SDL_EVENT_MOUSE_BUTTON_UP,826);
    draw();
    check(musicLevel == music,"preview before focus loss");
    SDL_Event loss{};
    loss.type = SDL_EVENT_WINDOW_FOCUS_LOST;
    loss.window.windowID = SDL_GetWindowID(window);
    touch::ProcessEvent(loss,nullptr);
    for (int i=0;i<3;++i) draw();
    check(changes == before+1 && musicLevel == endpoint && effectsLevel == endpoint,
          "focus loss clears pending drag and release");
    mouse(SDL_EVENT_MOUSE_BUTTON_DOWN,851);
    mouse(SDL_EVENT_MOUSE_BUTTON_UP,851);
    draw();
    draw();
    check(changes == before+2 && musicLevel == music && effectsLevel == endpoint,
          "short click after cancellation");
    touch::SetVolumes(music,effects);
}
#endif

void openSettings() {
    finger(SDL_EVENT_FINGER_DOWN,4,934,78);
    finger(SDL_EVENT_FINGER_UP,4,934,78);
}

void exerciseSettings(ImGuiContext* previous) {
    touch::SetCallbacks(preferences,preview,[]{});
    touch::SetGameState(false,true,false);
    frame(previous);
    const bool practice=touch::PracticePanelsVisible();
    finger(SDL_EVENT_FINGER_DOWN,3,practiceButton.x,practiceButton.y);
    finger(SDL_EVENT_FINGER_UP,3,practiceButton.x,practiceButton.y);
    check(practice!=touch::PracticePanelsVisible(),"practice toggle");
    touch::SetGameState(false,true,true);
    finger(SDL_EVENT_FINGER_DOWN,3,34,34);
    check(touch::KeyDown(27),"practice escape");
    finger(SDL_EVENT_FINGER_UP,3,34,34);
    touch::SetGameState(false,true,false);
    settings(true);
    frame(previous);
    check(touch::CapturesInput(),"open touch settings");
    for (int y : {134,178}) {
        finger(SDL_EVENT_FINGER_DOWN,5,826,float(y));
        frame(previous);
        finger(SDL_EVENT_FINGER_MOTION,5,851,float(y));
        frame(previous);
        finger(SDL_EVENT_FINGER_UP,5,851,float(y));
        frame(previous);
    }
    check(previews>=2 && changes==2 && musicLevel>0 && musicLevel<100 &&
          effectsLevel>0 && effectsLevel<100,"preview/commit volume");
    const auto last=musicLevel;
    finger(SDL_EVENT_FINGER_DOWN,6,820,134);
    frame(previous);
    check(musicLevel!=last,"volume drag");
    check(changes==2,"preview leaves committed volumes intact");
    touch::Cancel();
    frame(previous);
    check(musicLevel==last && changes==2,"cancel volume");
#ifndef PROBE_BASELINE
    int music=0, effects=0;
    check(touch::GetVolumes(music,effects) && music==last && effects==effectsLevel,"cancel leaves volumes intact");
    touch::SetVolumes(0,100);
    touch::SetVolumes(0,100);
    check(musicLevel==0 && effectsLevel==100 && changes==3,"menu volumes reach host once");
    touch::SetVolumes(music,effects);
    exerciseSliderTiming(previous,music,effects);
#endif
    settings(false);
    frame(previous);
    check(!touch::CapturesInput() && touch::KeyAllowed(SDL_SCANCODE_ESCAPE),"close touch settings");
    touch::SetCallbacks(nullptr,nullptr,[]{});
}

Uint64 controls(ImGuiContext* previous) {
    const auto start = SDL_GetTicksNS();
    finger(SDL_EVENT_FINGER_DOWN,1,82,458);
    finger(SDL_EVENT_FINGER_MOTION,1,117,458);
    check(touch::Sample().joystickX > 0,"held movement");
    expanded = true;
    frame(previous);
    glFinish();
    const auto drawn = SDL_GetTicksNS();
    check(touch::Sample().joystickX > 0,"opening chat released joystick");
    clickChat(previous,sendButton.x-45,sendButton.y+7);
    check(composer.editing,"chat input focus");
    // A focused real window must route SDL editing and commit events to its
    // own composer. Hidden probes can only exercise the committed text.
    frame(previous);
    if (SDL_TextInputActive(window)) {
        SDL_Event event{};
        event.type=SDL_EVENT_TEXT_EDITING;
        event.edit.windowID=SDL_GetWindowID(window);
        event.edit.text="deng";
        check(panel.HandleEvent(event),"preedit routing");
        event.type=SDL_EVENT_TEXT_INPUT;
        event.text.text="等一下";
        event.text.windowID=SDL_GetWindowID(window)+1;
        check(!panel.HandleEvent(event),"foreign text");
        event.text.windowID=SDL_GetWindowID(window);
        check(panel.HandleEvent(event),"commit routing");
        routed=true;
    } else {
        pending="等一下";
    }
    frame(previous);
    clickChat(previous,sendButton.x+5,sendButton.y+5);
    check(sent=="等一下" && touch::Sample().joystickX>0,"chat during movement");
    finger(SDL_EVENT_FINGER_DOWN,2,focusButton.x,focusButton.y);
    check(touch::Sample().focus && touch::Sample().joystickX > 0,"second contact");
    finger(SDL_EVENT_FINGER_UP,2,focusButton.x,focusButton.y);
    check(!touch::Sample().focus && touch::Sample().joystickX > 0,"contact ownership");
    SDL_Event loss{};
    loss.type = SDL_EVENT_WINDOW_FOCUS_LOST;
    loss.window.windowID = SDL_GetWindowID(window);
    touch::ProcessEvent(loss,nullptr);
    panel.HandleEvent(loss);
    check(!touch::Sample().focus && touch::Sample().joystickX == 0,"lost focus");
    return drawn - start;
}

#ifndef PROBE_BASELINE
void textOwnership() {
    overlay::detail::WindowBinding one, two;
    check(one.Bind(window) && two.Bind(window),"bind text owners");
    one.TextInput(true);
    check(one.OwnsText() && SDL_TextInputActive(window),"start IME");
    SDL_StopTextInput(window);
    check(!one.OwnsText(),"stale text owner");
    one.TextInput(true);
    check(one.OwnsText(),"IME resume");
    two.TextInput(true);
    one.TextInput(false);
    panel.SuspendInput();
    check(two.OwnsText() && SDL_TextInputActive(window),"IME transfer");
    two.TextInput(false);
    check(!SDL_TextInputActive(window),"release IME");
}
#endif

void openPanel(const char* font) {
#ifndef PROBE_BASELINE
    if (combined) {
        check(panel.Open(window,font,"",true,touch::detail::AddControlFonts),"compose");
        return;
    }
#endif
    check(panel.Open(window,font,"",true),"panel");
}

}

void capture(const char* file) {
    auto* surface = SDL_CreateSurface(960,540,SDL_PIXELFORMAT_RGBA32);
    check(surface != nullptr,"surface");
    GLint saved = 0;
    glGetIntegerv(GL_READ_FRAMEBUFFER_BINDING, &saved);
    glBindFramebuffer(GL_READ_FRAMEBUFFER, 0);
    glReadPixels(0,0,960,540,GL_RGBA,GL_UNSIGNED_BYTE,surface->pixels);
    glBindFramebuffer(GL_READ_FRAMEBUFFER, static_cast<GLuint>(saved));
    SDL_FlipSurface(surface, SDL_FLIP_VERTICAL);
    check(SDL_SaveBMP(surface,file),"screenshot");
    SDL_DestroySurface(surface);
}

void open(SDL_Window* owner, const char* layout, const char* font, bool merge) {
    window=owner;
    combined=merge;
    routed=false;
    previews=changes=musicLevel=effectsLevel=0;
    sent.clear();
    check(touch::Configure(layout),"touch");
    touch::SetCallbacks(nullptr,nullptr,[]{}); // Simulate a rotation-capable host.
    openPanel(font);
}

void draw(bool showChat) {
    expanded=showChat;
    frame(ImGui::GetCurrentContext());
}

void settings(bool visible) {
    if (touch::CapturesInput()==visible) return;
    if (visible) openSettings();
    else {
        SDL_Event key{};
        key.type=SDL_EVENT_KEY_DOWN;
        key.key.windowID=SDL_GetWindowID(window);
        key.key.key=SDLK_ESCAPE;
        key.key.scancode=SDL_SCANCODE_ESCAPE;
        touch::ProcessEvent(key,nullptr);
        key.type=SDL_EVENT_KEY_UP;
        touch::ProcessEvent(key,nullptr);
    }
    check(touch::CapturesInput()==visible,"settings state");
}

void describe(Json& result) {
    result["renderer"]=reinterpret_cast<const char*>(glGetString(GL_RENDERER));
    for (const auto& draw : submissions)
        result["atlases"].push_back({draw.width,draw.height,draw.vertices});
}

void exercise(Json& result, const char* font) {
    auto* previous=ImGui::GetCurrentContext();
    expanded=false;
    result["inputToDrawNs"]=controls(previous);
    result["controls"]=true;
    result["chatCommitted"]=sent;
    result["sdlTextEvents"]=routed;
    exerciseSettings(previous);
    result["volume"]={musicLevel,effectsLevel,previews,changes};
    result["practiceToggle"]=true;
#ifndef PROBE_BASELINE
    textOwnership();
    result["textOwnership"]=true;
    if (!combined) {
        const auto touchTexture=submissions[0].texture;
        panel.Close();
        submissions.clear();
        touch::Render(window);
        check(submissions.size()==1 && submissions[0].texture==touchTexture,"chat retired touch");
        openPanel(font);
    }
#endif
}

#ifndef PROBE_BASELINE
void checkIsolation(SDL_WindowID other) {
    finger(SDL_EVENT_FINGER_DOWN,1,82,458);
    finger(SDL_EVENT_FINGER_MOTION,1,117,458);
    check(touch::Sample().joystickX>0,"primary contact");
    SDL_Event loss{};
    loss.type=SDL_EVENT_WINDOW_FOCUS_LOST;
    loss.window.windowID=other;
    check(!input::IsGameWindowEvent(loss),"foreign focus routed to game");
    SDL_Event close=loss;
    close.type=SDL_EVENT_WINDOW_CLOSE_REQUESTED;
    check(!input::IsGameWindowEvent(close),"foreign close routed to game");
    close.window.windowID=SDL_GetWindowID(window);
    check(input::IsGameWindowEvent(close),"local close ignored");
    SDL_Event press{};
    press.type=SDL_EVENT_MOUSE_BUTTON_DOWN;
    press.button.windowID=other;
    check(!input::IsGameWindowEvent(press),"foreign pointer routed to practice");
    press.button.windowID=SDL_GetWindowID(window);
    check(input::IsGameWindowEvent(press),"local pointer lost");
    touch::ProcessEvent(loss,nullptr);
    check(touch::Sample().joystickX>0,"foreign focus loss cancelled movement");
    finger(SDL_EVENT_FINGER_CANCELED,1,117,458);
    check(touch::Sample().joystickX==0,"local contact cancellation");
    finger(SDL_EVENT_FINGER_DOWN,1,82,458);
    finger(SDL_EVENT_FINGER_MOTION,1,117,458);
    check(touch::Sample().joystickX>0,"contact before background");
    SDL_Event background{};
    background.type=SDL_EVENT_WILL_ENTER_BACKGROUND;
    check(input::IsGameWindowEvent(background) && input::CancelsPointerInput(background),"global background ignored");
    touch::ProcessEvent(background,nullptr);
    check(touch::Sample().joystickX==0,"background left movement active");
    settings(true);
    SDL_Event key{};
    key.type=SDL_EVENT_KEY_DOWN;
    key.key.key=SDLK_ESCAPE;
    key.key.scancode=SDL_SCANCODE_ESCAPE;
    key.key.windowID=other;
    check(!touch::ProcessEvent(key,nullptr) && touch::CapturesInput(),"foreign escape closed settings");
    settings(false);
    finger(SDL_EVENT_FINGER_DOWN,1,82,458);
    finger(SDL_EVENT_FINGER_MOTION,1,117,458);
    check(touch::Sample().joystickX>0,"contact before resize");
    check(SDL_SetWindowSize(window,720,540) && SDL_SyncWindow(window),"resize");
    draw(false);
    check(touch::Sample().joystickX==0,"resize left movement active");
    check(SDL_SetWindowSize(window,960,540) && SDL_SyncWindow(window),"restore size");
    draw(false);
}

void recreate(SDL_Window* owner, const char* font) {
    window=owner;
    openPanel(font);
    draw(false);
    glFinish();
}
#endif

void close() {
    auto* previous=ImGui::GetCurrentContext();
    touch::Shutdown();
    panel.Close();
    check(ImGui::GetCurrentContext()==previous,"teardown restored wrong context");
    window=nullptr;
}
}

void ImGui_ImplOpenGL3_RenderDrawData(ImDrawData* data) {
    using namespace overlay_probe;
    auto* atlas = ImGui::GetIO().Fonts;
    check(data && data->TotalVtxCount && atlas->TexID,"empty draw");
    check(glIsTexture(static_cast<GLuint>(reinterpret_cast<std::uintptr_t>(atlas->TexID))),"invalid atlas");
    submissions.push_back({ImGui::GetCurrentContext(),atlas->TexID,
                           atlas->TexWidth,atlas->TexHeight,data->TotalVtxCount});
    SubmitOverlayDrawData(data);
}
