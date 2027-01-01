#define SDL_MAIN_USE_CALLBACKS
#include <SDL3/SDL.h>
#include <SDL3/SDL_main.h>
#include <eagler/input/SdlCallbackInput.hpp>
#include <eagler/input/SdlWindowInput.hpp>
#include <eagler/input/TouchController.hpp>
#include <eagler/presentation/LauncherPresentation.hpp>

#include "Assets.hpp"
#include "Audio.hpp"
#include "Save.hpp"
#include <algorithm>
#include <ctime>

namespace th143 {
namespace {
using eagler::io::callbackLaunch;
touhou::input::TouchController gestures;
int lastMusic=100,lastEffects=80;

void volume(int music,int effects,bool) {
    lastMusic=music;
    lastEffects=effects;
    boot_host_config(music,effects);
}

touhou::input::TouchState touchState() {
    touhou::input::TouchState s;
    if(!stage_unpaused()) return s;
    const auto player=stage_player();
    s.context=1; s.instance=stage_preview_state()[4];
    s.ready=player.active&&stage_replay_mode()!=2;
    s.x=player.x; s.y=player.y; s.fast=player.fast; s.slow=player.slow;
    s.min_x=-184; s.max_x=184; s.min_y=32; s.max_y=432;
    return s;
}

void pointer(int type,int id,float x,float y) {
    gestures.pointer(type,id,x,y,SDL_GetTicks(),touchState(),false);
}

struct Input {
    uint32_t held=0,previous=0;
    unsigned ages[4]{};
    void reset() {
        *this={};
        gestures.reset();
        eagler::input::Keyboard().Clear();
        eagler::touch::Cancel();
    }
    uint32_t sample() {
        const bool replay=stage_replay_mode()==2;
        eagler::touch::SetReplayMode(replay);
        eagler::touch::SyncControls(gestures);
        bool captured=eagler::touch::CapturesInput();
        auto* key=eagler::input::GameplayKeys(captured);
        int pad=captured?0:std::max(0,eagler::input::GameplayPad(-1));
        bool slow=key[SDL_SCANCODE_LSHIFT]||key[SDL_SCANCODE_RSHIFT]||(pad&4);
        bool arrow=key[SDL_SCANCODE_UP]||key[SDL_SCANCODE_DOWN]||key[SDL_SCANCODE_LEFT]||
                   key[SDL_SCANCODE_RIGHT]||(pad&240);
        auto touch=gestures.sample(touchState(),SDL_GetTicks(),slow,arrow);
        if(!replay&&touch.motion&&!captured) {
            const auto player=stage_player();
            if(touch.motion==2) stage_host_motion(touch.x,touch.y,2);
            else stage_host_motion(touch.x-player.x,touch.y-player.y,0);
        }
        auto down=[&](int vk) { return !captured&&(touch.keys[vk]||eagler::touch::KeyDown(vk)); };
        held=0;
        if(key[SDL_SCANCODE_UP]||down(38)||(pad&16)) held|=1;
        if(key[SDL_SCANCODE_DOWN]||down(40)||(pad&32)) held|=2;
        if(key[SDL_SCANCODE_Z]||key[SDL_SCANCODE_RETURN]||down(90)||(pad&513)) held|=4;
        if(key[SDL_SCANCODE_LEFT]||down(37)||(pad&64)) held|=16;
        if(key[SDL_SCANCODE_RIGHT]||down(39)||(pad&128)) held|=32;
        if(slow||down(16)) held|=64;
        if(key[SDL_SCANCODE_X]||down(88)||(pad&2)) held|=128;
        if(key[SDL_SCANCODE_ESCAPE]||down(27)||(pad&8)) held|=1024;
        if(key[SDL_SCANCODE_LCTRL]||key[SDL_SCANCODE_RCTRL]||down(17)||(pad&256)) held|=2048;
        if(key[SDL_SCANCODE_SPACE]||down(32)) held|=4096;
        uint32_t buttons=held;
        if(key[SDL_SCANCODE_R]||(pad&2048)) buttons|=512;
        uint32_t rising=buttons&~previous;
        previous=buttons;
        uint32_t pressed=rising&(4|512|2048);
        if(rising&128) pressed|=8;
        if(rising&1024) pressed|=boot_state()->screen==11?256:8;
        // Match the Web menu's 26-tick delay and 8-tick repeat.
        constexpr int directions[]{1,2,16,32};
        for(int i=0;i<4;i++) {
            if(!(held&directions[i])) ages[i]=0;
            else if(++ages[i]==1||ages[i]>=26) {
                pressed|=directions[i];
                if(ages[i]>=26) ages[i]-=8;
            }
        }
        return pressed;
    }
};

struct Session {
    eagler::presentation::LauncherPresentation launch;
    Resources resources{readFile(callbackLaunch.Resource("fonts/codepages.bin"),1024*1024)};
    Renderer renderer;
    Assets assets{resources,renderer};
    Save save{resources,callbackLaunch.save};
    Audio audio;
    Input input;
    uint64_t last=0,fpsStart=0;
    double pending=0;
    int request=0,run=0,presents=0;
    int capture=0,preview=0,selection=-1,selectionRevision=-1;
    std::map<int,Bytes> previews;
    float fps=60;
    bool suspended=false;

    void open() {
        if(!launch.Ok()) throw std::runtime_error("Launcher open receipt failed");
        auto meta=resources.metadata("open",nullptr,readFile(callbackLaunch.archive));
        assets.prepare(meta);
        stage_seed(uint32_t(std::time(nullptr)));
        boot_start();
        boot_host_config(lastMusic,lastEffects);
        stage_host_options(callbackLaunch.hitbox);
        save.open();
        audio.open(resources,meta);
        if(!SDL_CreateDirectory(callbackLaunch.save.c_str())) throw std::runtime_error(SDL_GetError());
        boot_resources_ready();
        last=fpsStart=SDL_GetTicksNS();
    }

    void start() {
        save.suspend();
        auto& s=*boot_state();
        int day=s.page,scene=s.scene;
        const bool replay=s.request==2;
        if(replay) save.restoreReplay(boot_replay_save_state()[4],day,scene);
        int story=replay?0:boot_story_mode(day,scene);
        stage_story_mode(story);
        auto banks=resources.metadata("scene",{{"day",day},{"scene",scene},{"story",story!=0}});
        for(auto& entry:banks) assets.bank(entry);
        auto stage=resources.binary("stage"),script=resources.binary("story");
        if(!stage_load_data(stage.data(),uint32_t(stage.size()))||!stage_load_story(script.data(),int(script.size())))
            throw std::runtime_error("Invalid TH143 scene data");
        stage_camera_ready(assets.cameraReady());
        if(replay) {
            auto body=resources.binary("body");
            if(!stage_replay_load(body.data(),int(body.size()))) throw std::runtime_error("Invalid TH143 replay body");
        } else {
            stage_replay_clear();
            save.select(day,scene);
        }
        if(!stage_start(day,scene)) throw std::runtime_error("TH143 scene initialization failed");
        input.reset();
        pending=0;
        last=SDL_GetTicksNS();
    }

    void selectPreview() {
        const auto& s=*boot_state();
        if(s.screen!=9||s.selected<1) { selection=-1; return; }
        int day=s.page,scene=s.selected-1,key=day*10+scene;
        if(selection==key&&selectionRevision==boot_preview_revision()) return;
        selection=key;
        selectionRevision=boot_preview_revision();
        if(!save.hasCleared(day,scene)) {
            boot_preview_available(day,scene,0);
            return;
        }
        auto it=previews.find(key);
        if(it==previews.end()) {
            try {
                auto image=resources.loadPreview(callbackLaunch.save,day,scene);
                if(!image.empty()) it=previews.emplace(key,std::move(image)).first;
            } catch(const std::exception& e) { SDL_Log("TH143 preview skipped: %s",e.what()); }
        }
        if(it!=previews.end()) renderer.upload(1002,288,336,it->second.data());
        boot_preview_available(day,scene,it!=previews.end());
    }

    void suspend(bool paused) {
        if(suspended==paused) return;
        suspended=paused;
        input.reset();
        audio.suspend(paused);
        if(paused) save.flush(true);
        last=fpsStart=SDL_GetTicksNS();
        presents=0;
        pending=0;
    }

    SDL_AppResult iterate(SDL_Window* window) {
        if(suspended) { SDL_Delay(20); return SDL_APP_CONTINUE; }
        uint64_t now=SDL_GetTicksNS();
        pending=std::min(.1,pending+(now-last)*1.e-9);
        last=now;
        boot_progress_clock(now*1.e-9,stage_unpaused());
        stage_replay_clock(double(std::time(nullptr)));
        stage_replay_fps(fps);
        const int photo=stage_camera_state()[4];
        int steps=0;
        while(steps<48) {
            const bool fast=stage_replay_mode()==2&&stage_unpaused()&&(input.held&2048);
            double duration=1./(fast?480:60);
            if(pending<duration) break;
            pending-=duration;
            ++steps;
            save.beforeTick();
            auto pressed=input.sample();
            stage_input(input.held);
            boot_step(pressed);
            save.afterTick();
            auto& state=*boot_state();
            if(state.screen==10) return SDL_APP_SUCCESS;
            if(state.bgm!=lastMusic||state.se!=lastEffects) {
                lastMusic=state.bgm;
                lastEffects=state.se;
                eagler::audio::launcherVolume.Commit(lastMusic,lastEffects);
            }
            if(state.requestSerial!=request) {
                request=state.requestSerial;
                start();
                break;
            }
            // The shutter samples this exact simulated tick, even while
            // catching up or fast-forwarding a replay.
            if(stage_camera_state()[4]!=photo||stage_preview_state()[3]!=capture) break;
        }
        audio.tick();
        if(!steps&&callbackLaunch.limit60) { SDL_Delay(1); return SDL_APP_CONTINUE; }
        if(now-fpsStart>=1000000000) {
            fps=float(presents*1.e9/(now-fpsStart));
            fpsStart=now;
            presents=0;
        }
        if(steps) ++presents;
        auto* snapshot=stage_preview_state();
        if(snapshot[4]!=run) { run=snapshot[4]; renderer.resetScene(); }
        if(snapshot[3]!=capture) { capture=snapshot[3]; renderer.requestPreview(); }
        selectPreview();
        const int screen=boot_state()->screen;
        const bool stage=screen==11;
        boot_fps(fps,stage);
        const int count=boot_commands();
        int w=0,h=0;
        if(!SDL_GetWindowSizeInPixels(window,&w,&h)) throw std::runtime_error(SDL_GetError());
        renderer.draw(boot_draw_buffer(),count,w,h,stage,[&](int key){assets.texture(key);});
        if(snapshot[0]!=preview) {
            preview=snapshot[0];
            auto image=renderer.previewPixels();
            // recordClear advances this serial only after ECL 1004 on a live run.
            if(!image.empty()) {
                const int day=snapshot[1],scene=snapshot[2];
                try { resources.savePreview(callbackLaunch.save,day,scene,image); }
                catch(const std::exception& e) { SDL_Log("TH143 preview save failed: %s",e.what()); }
                previews[day*10+scene]=std::move(image);
            }
            selection=-1;
        }
        eagler::touch::Render(window);
        if(!eagler::touch::Healthy()||!SDL_GL_SwapWindow(window)) throw std::runtime_error(SDL_GetError());
        if(screen!=0&&count>0&&w>0&&h>0) launch.Presented();
        if(!launch.Ok()) throw std::runtime_error("Launcher first frame receipt failed");
        return SDL_APP_CONTINUE;
    }
};

struct App {
    SDL_Window* window=nullptr;
    SDL_GLContext context=nullptr;
    std::unique_ptr<Session> session;
    bool ready=false;
    ~App() {
        session.reset();
        eagler::input::ShutdownCallbackInput();
        if(context) SDL_GL_DestroyContext(context);
        if(window) SDL_DestroyWindow(window);
    }
};

SDL_AppResult fail(const std::exception& error) {
    SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"TH143: %s",error.what());
    return SDL_APP_FAILURE;
}
}
}

SDL_AppResult SDL_AppInit(void** opaque,int argc,char** argv) {
    using namespace th143;
    try {
        if(!callbackLaunch.Parse(argc,argv)||callbackLaunch.launcherRoom||callbackLaunch.generation||callbackLaunch.roomJson)
            return SDL_APP_FAILURE;
        if(!SDL_Init(SDL_INIT_VIDEO|SDL_INIT_GAMEPAD)) throw std::runtime_error(SDL_GetError());
        auto app=std::make_unique<App>();
        if(!eagler::input::InitializeCallbackInput<volume>()) throw std::runtime_error(SDL_GetError());
        gestures.begin_session();
        SDL_GL_SetAttribute(SDL_GL_CONTEXT_PROFILE_MASK,SDL_GL_CONTEXT_PROFILE_ES);
        SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION,3);
        SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION,0);
        app->window=SDL_CreateWindow("TH143",960,720,SDL_WINDOW_OPENGL|SDL_WINDOW_RESIZABLE|SDL_WINDOW_HIGH_PIXEL_DENSITY);
        if(!app->window) throw std::runtime_error(SDL_GetError());
        app->context=SDL_GL_CreateContext(app->window);
        if(!app->context) throw std::runtime_error(SDL_GetError());
        SDL_GL_SetSwapInterval(callbackLaunch.noVsync?0:1);
        app->session=std::make_unique<Session>();
        app->session->open();
        app->ready=true;
        *opaque=app.release();
        return SDL_APP_CONTINUE;
    } catch(const std::exception& error) { return fail(error); }
}

SDL_AppResult SDL_AppEvent(void* opaque,SDL_Event* event) {
    using namespace th143;
    if(event->type==SDL_EVENT_QUIT) return SDL_APP_SUCCESS;
    if(event->type==SDL_EVENT_WINDOW_CLOSE_REQUESTED)
        return eagler::input::IsGameWindowEvent(*event)?SDL_APP_SUCCESS:SDL_APP_CONTINUE;
    auto* app=static_cast<App*>(opaque);
    if(!app||!app->ready) return SDL_APP_CONTINUE;
    try {
        eagler::input::CallbackEvent(*event,pointer);
        if(event->type==SDL_EVENT_WILL_ENTER_BACKGROUND||event->type==SDL_EVENT_WINDOW_MINIMIZED)
            app->session->suspend(true);
        if(event->type==SDL_EVENT_DID_ENTER_FOREGROUND||event->type==SDL_EVENT_WINDOW_RESTORED)
            app->session->suspend(false);
        if(event->type==SDL_EVENT_WINDOW_FOCUS_LOST) app->session->input.reset();
        return SDL_APP_CONTINUE;
    } catch(const std::exception& error) { return fail(error); }
}

SDL_AppResult SDL_AppIterate(void* opaque) {
    auto& app=*static_cast<th143::App*>(opaque);
    try { return app.session->iterate(app.window); }
    catch(const std::exception& error) { return th143::fail(error); }
}

void SDL_AppQuit(void* opaque,SDL_AppResult) {
    std::unique_ptr<th143::App> app(static_cast<th143::App*>(opaque));
    if(app&&app->ready) {
        try { app->session->save.flush(true); }
        catch(const std::exception& error) { th143::fail(error); }
    }
}
