#pragma once
#include <algorithm>
#include "../game/GameApplication.hpp"
#include "../game/AnmText.hpp"
#include <map>
#include "ResourceManager.hpp"
#include "../../../portable/input/MotionTrack.hpp"
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
#include "../multiplayer/ReplayArchive.hpp"
#endif
namespace th08 {
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
namespace multiplayer {class AudioEvents;}
#endif
struct BrowserTexture {u32 handle,width,height,format,pitch;uintptr_t data;u32 size,revision;};
#if defined(__wasm32__)
static_assert(sizeof(BrowserTexture)==8*sizeof(u32));
static_assert(offsetof(BrowserTexture,data)==5*sizeof(u32));
#endif
class GameAudioManager;
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
namespace multiplayer {class TextureJournal;class RollbackDriver;}
#endif
class BrowserRuntime:public ApplicationPlatform {
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    friend class multiplayer::WorldJournal;
    friend class multiplayer::TextureJournal;
    friend class multiplayer::RollbackDriver;
    bool correction_present_suppressed=false;
    bool correction_visual_suppressed=false;
    bool discard_network_shutdown_writes=false;
    Netplay::FrameInput device_motion{};
    std::unique_ptr<multiplayer::RollbackDriver> multiplayer_driver;
    u32 multiplayer_logic_frame=0;
    GameConfiguration replay_boot_configuration{};
    std::vector<u8> replay_boot_score;
    std::map<std::string,std::vector<u8>> replay_shadow_files;
    bool replay_viewer=false,replay_menu_opened=false,replay_finished=false;
    std::string replay_request;
    u32 replay_requested_stage=0,replay_seek_target=0;
#endif
    struct Graphics:SpriteBackend {
        BrowserRuntime& r;explicit Graphics(BrowserRuntime& r):r(r){}
#ifdef TH_NATIVE_PLATFORM
        PipelineState& pipeline()override;
#else
        void stage_state(u32,u32)override;void render_state(u32,u32)override;
#endif
        void bind_texture(u32)override;void destination_blend(BlendParameter)override;void write_depth(bool)override;
        void triangles(const SpriteVertex*,u32)override;void transform(MatrixParameter,const Matrix4&)override;
        void set_viewport(const Viewport&)override;void texture_factor(u32)override;
        void vertex_format(VertexFormat)override{};void draw(Primitive,VertexFormat,const void*,u32)override;
        void clear_target(u32,u32,float,u32)override;
    } graphics{*this};
    ResourceManager resources_;std::map<std::string,TexturePixels> images;
#ifdef TH_NATIVE_PLATFORM
    std::map<std::string,u64> image_use;u64 cache_clock=0;
    std::vector<u16> warm_glyphs;
#endif
    std::map<i32,u32> surfaces;
    BrowserTexture texture_result{};bool captured=false,prepared=false;
    InputController input;ControllerSnapshot pad;u8 keys[256]{};
    u32 back=0;JapaneseFonts fonts;std::unique_ptr<AnmText> text;
    std::unique_ptr<GameAudioManager> audio;
#ifdef TH_NATIVE_PLATFORM
    bool volumesLoaded=false;
#endif
    void flush();void readback(u32);
    bool capture(u32,const TextureRect&,const TextureRect&,bool triangle);
    struct PendingCapture {u32 target=0;TextureRect source{},destination{};bool triangle=false;} pending_capture;
    bool capture_failed=false;void finish_capture();
    bool visual_suppressed=false;
public:
    GameApplication app;
    bool room_preview=false;
    touhou::input::MotionTrack motion;
    bool player_motion(const PlayerMovementState&,float,const FrameTiming&,float&,float&)override;
    void begin_motion(i32 stage,bool initial,bool replay,bool record)override{motion.begin(stage,initial,replay,record);}
    bool load_motion(const u8* data,u32 size)override{return motion.load(data,size,8);}
    i32 replay_touch_points(ReplayTouchPoint*,i32)override;
    bool cheat_movement_used()const override{
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
        if(app.session.multiplayer_session.configured){
            if(app.session.multiplayer_cheat_movement_used)return true;
            for(const auto& seat:app.game.roster.seats)if(seat.player&&seat.player->status().unlimited_movement_used)return true;
            return false;
        }
#endif
        return motion.cheat_movement_used;
    }
    BrowserRuntime();~BrowserRuntime();
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    multiplayer::ReplayArchive replay_archive;
    bool prepare_replay(const u8*,u32,u32 stage);
    bool begin_replay_recording();
    bool set_replay_viewer();
    bool ReplayViewer()const{return replay_viewer;}
    bool ReplayFinished()const{return replay_finished;}
    bool ReplaySeeking()const{return replay_archive.Playing()&&replay_archive.Cursor()<replay_seek_target;}
    u32 ReplaySeekTarget()const{return replay_seek_target;}
    const char* ReplayRequest()const{return replay_request.c_str();}
    u32 ReplayRequestedStage()const{return replay_requested_stage;}
    void exit_replay(){if(app.session.netplay.Playback())replay_finished=true;}
    bool request_multiplayer_replay(const char*,u32)override;
    bool save_multiplayer_replay(i32,const char*)override;
    bool save_confirmed_multiplayer_replay(i32,const char*);
    bool export_multiplayer_replay(std::vector<u8>& out){return replay_archive.Encode(out);}
    bool logical_frame_advanced()const{return !app.session.netplay.Configured()||app.session.netplay.Retired()||app.session.network_frame_open;}
    bool finish_network_frame();
    bool connect_network(const char* relay);
    bool connect_spectator(const char* relay,const char* id);
    bool pump_network(bool capture_follows=false);
    bool flush_network_inputs();
    multiplayer::RollbackDriver* network_driver(){return multiplayer_driver.get();}
    void return_to_room();
    void begin_room_run(){
        // A retained room reuses this runtime. In-game restarts keep the same
        // recording and advance its generation without configuring a new run.
        replay_archive={};
        discard_network_shutdown_writes=false;
    }
    void set_device_motion(i32 mode,float x,float y,bool touch,bool bomb){
        device_motion={};device_motion.touchUsed=touch;device_motion.touchBomb=bomb;
        if(mode==1||mode==2){device_motion.analogMode=Netplay::AnalogMode::DirectTouch;device_motion.x=x;device_motion.y=y;device_motion.unlimited=mode==2;}
    }
    void set_device_touch_delta(i32 mode,float x,float y,bool begin,bool touch,bool bomb){
        device_motion={};device_motion.touchUsed=touch;device_motion.touchBomb=bomb;
        device_motion.analogMode=begin?Netplay::AnalogMode::DirectTouchBegin:Netplay::AnalogMode::DirectTouchDelta;
        device_motion.x=x;device_motion.y=y;device_motion.unlimited=mode==2;
    }
    Netplay::FrameInput device_sample(u16 buttons)const{auto result=device_motion;result.buttons=buttons;result.touchBomb=result.touchBomb&&(buttons&2);return result;}
    bool bind_audio_events(multiplayer::AudioEvents*);
    bool commit_audio_events(multiplayer::AudioEvents&,u32 confirmed,u32 simulated);
    void begin_multiplayer_clock(){multiplayer_logic_frame=0;app.statistics.state={};}
#endif
    static std::string path(const char*);
    bool put(const char*,const u8*,u32);bool put_archive(const u8*,u32);bool put_font(i32,const u8*,u32);
    bool mount_archive(std::unique_ptr<ArchiveSource> source){return !prepared&&resources_.mount_archive(std::move(source));}
    bool put_image(const char*,u32,u32,const u8*,u32);bool initialize();bool step(bool render=true,double callback_start_ms=-1);
    bool prepare_loading();bool draw_loading(bool advance);
    const std::vector<ArchiveEntry>& resources()const{return resources_.contents();}
    bool native_fonts();
    u32 native_font_steps();bool native_font_step(u32);
    const std::vector<u8>& file(const char*);const BrowserTexture* texture(u32);u32 backbuffer()const{return back;}
    i32 status(i32)const;
    bool audio_tick(u32 now);
    void suppress_visual_draw(bool value){visual_suppressed=value;}
    bool visual_draw_suppressed()const{return visual_suppressed
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
        ||correction_visual_suppressed
#endif
        ;}
    bool visual_capture_pending()const{return pending_capture.target!=0;}
    u8* keyboard_state(){return keys;}
    // Browsers have no DirectInput joystick, so the pad takes TH08's joyGetPosEx
    // branch, as the TH06 and TH10 ports do. That branch triggers a direction
    // past a quarter of the axis range (half of full tilt), the original's square
    // dead zone (issue #166); the DirectInput branch's pad_x/pad_y of 600/1000
    // made it 60%. x and y arrive in -1000..1000.
    void controller_state(i32 x,i32 y,const u8* b,u32 n,bool available){
        pad={};pad.x=x;pad.y=y;pad.available=available;if(b)std::memcpy(pad.buttons,b,std::min<u32>(128,n));
        pad.direct=false;
        const auto legacy=[](i32 v){return u32((std::clamp(v,-1000,1000)+1000)*65535/2000);};
        pad.x=i32(legacy(x));pad.y=i32(legacy(y));
        for(u32 i=0;i<32;++i)if(pad.buttons[i]&128)pad.legacy_buttons|=1u<<i;
        InputController::bindings(pad,app.title.context.controller_state);
    }
#ifndef __EMSCRIPTEN__
    void cancel_controller(){
        input.focus_conflict=0;
        controller_state(0,0,nullptr,0,false);
    }
    bool controller_active()const{
        // Rebinding sees even unassigned buttons. Use the game's axis dead zone
        // without advancing the live shot-slow timer before input capture.
        return pad.legacy_buttons||InputController{}.controller(0,pad,app.session.display_config);
    }
#endif
    std::vector<u8> read(const char*)override;std::vector<u8> read_prefix(const char*,u32)override;
    bool write(const char*,const u8*,u32)override;std::vector<std::string> user_replays()override;
    void calendar(char[6],char[20])override;u32 milliseconds()override;u64 performance_counter()override;
    u32 presentation_milliseconds()override;
    u16 poll_input()override;void begin_frame()override;bool present()override;void reset_device()override;void discard_graphics()override;
    bool load_surface(i32,const char*)override;void release_surface(i32)override;bool has_surface(i32)override;
    void draw_surface(i32,i32,i32)override;void capture_screen(i32)override;bool capture_pending()override{return captured;}
    bool capture_arcade(const AnmLoadedSprite&)override;bool capture_texture(const TextureCaptureRequest&)override;
    void sound(i32,i32,float,bool)override;bool draw(AnmVm&,TextAlignment,u32,u32,const char*)override;
    void begin(bool)override;void rectangle(const OverlayRect&,u32)override;
    bool play_music(i32,i32)override;void load_music(i32,const char*)override;void play_audio(const char*,i32)override;
    void stop_audio()override;void fade_music(float)override;void menu_music(MenuMusic,float)override;
    void midi_reset()override;void start_bgm()override;void process_sounds()override;void update_audio_fades()override;
    void apply_volume(const GameConfiguration&)override;void replay_error()override;

};
}
