// Compare identical HUD frames in a private GLES window. The game and thprac
// are not simulated here. A sentinel context checks restoration on every frame.
#include <eagler/input/NativeTouch.hpp>
#include <eagler/overlay/ChatHud.hpp>
#include <eagler/overlay/SdlImGuiOverlay.hpp>
#ifndef PROBE_BASELINE
#include "input/TouchLayer.hpp"
#include "overlay/ImGuiHost.hpp"
#endif
#include <GLES3/gl3.h>
#include <GLES2/gl2ext.h>
#include <imgui_impl_opengl3.h>
#include <nlohmann/json.hpp>
#include <algorithm>
#include <iostream>
#include <stdexcept>

using namespace eagler;
using Json = nlohmann::json;
void SubmitOverlayDrawData(ImDrawData* data);
namespace {
SDL_Window* window;
SDL_GLContext gl;
overlay::SdlImGuiOverlay panel;
overlay::ChatHud chat;
bool combined, expanded;
overlay::ChatComposer composer;
ImVec2 sendButton;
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

void check(bool value, const char* what) {
    if (!value) throw std::runtime_error(std::string(what)+" | "+SDL_GetError());
}

void createWindow() {
    window = SDL_CreateWindow("Overlay probe", 960, 540, SDL_WINDOW_OPENGL | SDL_WINDOW_HIDDEN);
    check(window != nullptr, "window");
    gl = SDL_GL_CreateContext(window);
    check(gl != nullptr, "GLES context");
    SDL_GL_SetSwapInterval(0);
}

void destroyWindow() {
    SDL_GL_DestroyContext(gl);
    SDL_DestroyWindow(window);
}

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
    glViewport(0,0,960,540);
    glClearColor(.05f,.1f,.2f,1.f);
    glClear(GL_COLOR_BUFFER_BIT);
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

void clickChat(ImGuiContext* previous, float x, float y) {
    for(auto type : {SDL_EVENT_MOUSE_MOTION, SDL_EVENT_MOUSE_BUTTON_DOWN, SDL_EVENT_MOUSE_BUTTON_UP}) {
        SDL_Event event{};
        event.type=type;
        if (type==SDL_EVENT_MOUSE_MOTION) {
            event.motion.windowID=SDL_GetWindowID(window);
            event.motion.x=x;
            event.motion.y=y;
        } else {
            event.button.windowID=SDL_GetWindowID(window);
            event.button.button=SDL_BUTTON_LEFT;
            event.button.x=x;
            event.button.y=y;
        }
        panel.HandleEvent(event);
        frame(previous);
    }
}

void exerciseSettings(ImGuiContext* previous) {
    touch::SetCallbacks(preferences,preview,nullptr);
    touch::SetGameState(false,true,false);
    frame(previous);
    const bool practice=touch::PracticePanelsVisible();
    finger(SDL_EVENT_FINGER_DOWN,3,903,235);
    finger(SDL_EVENT_FINGER_UP,3,903,235);
    check(practice!=touch::PracticePanelsVisible(),"practice toggle");
    touch::SetGameState(false,true,true);
    finger(SDL_EVENT_FINGER_DOWN,3,34,34);
    check(touch::KeyDown(27),"practice escape");
    finger(SDL_EVENT_FINGER_UP,3,34,34);
    touch::SetGameState(false,true,false);
    finger(SDL_EVENT_FINGER_DOWN,4,934,78);
    finger(SDL_EVENT_FINGER_UP,4,934,78);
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
    touch::Cancel();
    frame(previous);
    check(musicLevel==last && changes==2,"cancel volume");
    SDL_Event key{};
    key.type=SDL_EVENT_KEY_DOWN;
    key.key.windowID=SDL_GetWindowID(window);
    key.key.key=SDLK_ESCAPE;
    key.key.scancode=SDL_SCANCODE_ESCAPE;
    touch::ProcessEvent(key,nullptr);
    key.type=SDL_EVENT_KEY_UP;
    touch::ProcessEvent(key,nullptr);
    frame(previous);
    check(!touch::CapturesInput() && touch::KeyAllowed(SDL_SCANCODE_ESCAPE),"close touch settings");
    touch::SetCallbacks(nullptr,nullptr,nullptr);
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
    // A hidden window cannot receive OS composition. Exercise committed UTF-8
    // in the actual composer and test SDL IME ownership separately.
    pending="等一下";
    frame(previous);
    clickChat(previous,sendButton.x+5,sendButton.y+5);
    check(sent=="等一下" && touch::Sample().joystickX>0,"chat during movement");
    finger(SDL_EVENT_FINGER_DOWN,2,102,268);
    check(touch::Sample().focus && touch::Sample().joystickX > 0,"second contact");
    finger(SDL_EVENT_FINGER_UP,2,102,268);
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

void capture(const char* file) {
    auto* surface = SDL_CreateSurface(960,540,SDL_PIXELFORMAT_RGBA32);
    check(surface != nullptr,"surface");
    glReadPixels(0,0,960,540,GL_RGBA,GL_UNSIGNED_BYTE,surface->pixels);
    SDL_FlipSurface(surface, SDL_FLIP_VERTICAL);
    check(SDL_SaveBMP(surface,file),"screenshot");
    SDL_DestroySurface(surface);
}
}

void ImGui_ImplOpenGL3_RenderDrawData(ImDrawData* data) {
    auto* atlas = ImGui::GetIO().Fonts;
    check(data && data->TotalVtxCount && atlas->TexID,"empty draw");
    check(glIsTexture(static_cast<GLuint>(reinterpret_cast<std::uintptr_t>(atlas->TexID))),"invalid atlas");
    submissions.push_back({ImGui::GetCurrentContext(),atlas->TexID,
                           atlas->TexWidth,atlas->TexHeight,data->TotalVtxCount});
    SubmitOverlayDrawData(data);
}

int main(int argc, char** argv) try {
    check(argc==5,"probe separate|combined touch.json font.otf frame.bmp");
    combined = std::string(argv[1])=="combined";
    SDL_SetHint(SDL_HINT_OPENGL_ES_DRIVER,"1");
    auto begin = SDL_GetTicksNS();
    check(SDL_Init(SDL_INIT_VIDEO),"SDL");
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_PROFILE_MASK,SDL_GL_CONTEXT_PROFILE_ES);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION,3);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION,0);
    createWindow();
    auto* previous = ImGui::CreateContext();
    check(touch::Configure(argv[2]),"touch");
    openPanel(argv[3]);
    frame(previous);
    glFinish();
    Json result{{"renderer",reinterpret_cast<const char*>(glGetString(GL_RENDERER))},
                {"coldNs",SDL_GetTicksNS()-begin},{"mode",argv[1]}};
    for (const auto& draw : submissions)
        result["atlases"].push_back({draw.width,draw.height,draw.vertices});
    begin = SDL_GetTicksNS();
    expanded = true;
    frame(previous);
    glFinish();
    result["expandNs"] = SDL_GetTicksNS()-begin;
    capture(argv[4]);
    const auto timer = SDL_GL_ExtensionSupported("GL_EXT_disjoint_timer_query")
        ? reinterpret_cast<PFNGLGETQUERYOBJECTUI64VEXTPROC>(SDL_GL_GetProcAddress("glGetQueryObjectui64vEXT"))
        : nullptr;
    GLuint query = 0;
    if (timer) glGenQueries(1,&query);
    // Isolated submissions, not presentation latency. The synchronous fence
    // fixes queue depth and makes extension availability explicit in the data.
    result["gpuTimer"] = query != 0;
    result["columns"] = {"cpuSubmitNs","finishWaitNs","gpuElapsedNs"};
    for (int i=0;i<160;++i) {
        if (query) glBeginQuery(GL_TIME_ELAPSED_EXT,query);
        begin = SDL_GetTicksNS();
        frame(previous);
        const auto submitted=SDL_GetTicksNS();
        if (query) glEndQuery(GL_TIME_ELAPSED_EXT);
        glFinish();
        const auto finished=SDL_GetTicksNS();
        Json gpu = nullptr;
        if (query) {
            GLuint64 elapsed = 0;
            timer(query,GL_QUERY_RESULT,&elapsed);
            GLint disjoint = 0;
            glGetIntegerv(GL_GPU_DISJOINT_EXT,&disjoint);
            if (!disjoint && elapsed) gpu = elapsed;
        }
        if(i>=40) result["framesNs"].push_back({submitted-begin,finished-submitted,gpu});
    }
    if (query) glDeleteQueries(1,&query);
    expanded=false;
    result["inputToDrawNs"]=controls(previous);
    result["controls"]=true;
    result["chatCommitted"]=sent;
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
        openPanel(argv[3]);
    }
    destroyWindow();
    createWindow();
    openPanel(argv[3]);
    frame(previous);
    glFinish();
    result["recreated"]=true;
#endif
    touch::Shutdown();
    panel.Close();
    check(ImGui::GetCurrentContext()==previous,"teardown restored wrong context");
    ImGui::DestroyContext(previous);
    destroyWindow();
    SDL_Quit();
    std::cout<<result.dump()<<'\n';
    return 0;
} catch (const std::exception& e) {
    std::cerr<<e.what()<<'\n';
    return 1;
}
