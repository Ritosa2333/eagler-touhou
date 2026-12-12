// Use the existing preview hook between the game's blit and swap. Scripted
// inputs go only to the HUD. The original replay still drives the game.
#include "Scenario.hpp"
#include <fstream>

extern "C" const unsigned* eagler_replay_state();

namespace th10::desktop {
namespace {
using namespace overlay_probe;
nlohmann::json result;
const char* font;
const char* output;
bool active;
void fail(const std::exception& error) {
    SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Overlay replay probe: %s",error.what());
    SDL_Event quit{};
    quit.type=SDL_EVENT_QUIT;
    SDL_PushEvent(&quit);
    active=false;
}

const char* required(const char* name) {
    const auto* value=SDL_getenv(name);
    check(value && *value,name);
    return value;
}
}

void open_chat_preview(SDL_Window* window) try {
    const auto* mode=required("EAGLER_OVERLAY_MODE");
#ifdef PROBE_BASELINE
    check(*mode=='A',"baseline requires mode A");
#else
    check(*mode=='B' || *mode=='C',"current host requires mode B or C");
#endif
    output=required("EAGLER_OVERLAY_OUTPUT");
    font=required("EAGLER_TH10_CHAT_PREVIEW_FONT");
    check(SDL_SetWindowSize(window,960,540),"probe window size");
    check(SDL_SyncWindow(window),"probe window sync");
    int w=0,h=0;
    check(SDL_GetWindowSizeInPixels(window,&w,&h) && w==960 && h==540,"probe drawable size");
    const auto start=SDL_GetTicksNS();
    overlay_probe::open(window,required("EAGLER_OVERLAY_LAYOUT"),font,*mode=='C');
    result={{"mode",mode},{"openNs",SDL_GetTicksNS()-start}};
    active=true;
} catch (const std::exception& e) { fail(e); }

void draw_chat_preview() try {
    if (!active) return;
    const auto cursor=eagler_replay_state()[0];
    if (cursor==600 || cursor==1200) settings(cursor==600);
    const auto start=SDL_GetTicksNS();
    draw(cursor>=60);
    const auto duration=SDL_GetTicksNS()-start;
    if (cursor==120) describe(result);
    if (cursor==800) {
        if (auto* path=SDL_getenv("EAGLER_OVERLAY_CAPTURE")) capture(path);
    }
    if (cursor==1500) exercise(result,font);
    if (cursor>0) result["submissions"].push_back({cursor,duration});
} catch (const std::exception& e) { fail(e); }

bool chat_preview_event(const SDL_Event&) { return false; }

void close_chat_preview() {
    overlay_probe::close();
    if (!active) return;
    active=false;
    std::ofstream file(output);
    check(bool(file<<result.dump()<<std::endl),"write replay probe");
}
}
