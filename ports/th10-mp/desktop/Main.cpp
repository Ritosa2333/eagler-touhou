#include <eagler/input/SdlWindowInput.hpp>
#include <eagler/io/OutputPath.hpp>
#include <eagler/io/NativeRuntime.hpp>
#include <eagler/netplay/NativeLobby.hpp>
#include <eagler/netplay/CooperativeRoomLaunch.hpp>
#include <eagler/presentation/SdlPresentationPacer.hpp>
#ifndef __ANDROID__
#define SDL_MAIN_HANDLED
#include <eagler/input/LauncherKeyboard.hpp>
#include <eagler/presentation/SdlFullscreen.hpp>
#endif
#include <SDL3/SDL.h>
#include <SDL3/SDL_main.h>
#include <nlohmann/json.hpp>

#include "Host.hpp"
#include "RoomArchive.hpp"
#include "../web/cpp/platform/Application.hpp"
#include "../web/cpp/sdl/HostPaths.hpp"
#include <eagler/netplay/RoomHost.hpp>
#include <eagler/netplay/RoomRestart.hpp>
#include <eagler/overlay/RoomChat.hpp>
#include <eagler/overlay/RoomRestartVote.hpp>
#include <array>
#include <eagler/overlay/NativeRoomLink.hpp>
#include <eagler/presentation/SdlSwapInterval.hpp>
#ifdef __ANDROID__
#include "TouchHost.hpp"
#include <eagler/presentation/SdlAndroidLifecycle.hpp>
#endif
#ifdef EAGLER_NATIVE_TOUCH
#include <eagler/audio/LauncherVolume.hpp>
#include <eagler/input/NativeTouch.hpp>
#endif

#include <charconv>
#include <algorithm>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <string_view>
#include <stdexcept>
#include <vector>

using th10::u32;
using th10::browser::Application;
extern "C" {
Application* sdl_game_open(u32 chinese,u32 seed);
void sdl_game_close();
void sdl_music_enabled(u32 enabled);
void sdl_ogg_decode_mode(u32 full);
void application_touch_display(Application*,int);
#ifdef EAGLER_NATIVE_TOUCH
void set_touch_volume(int music,int effects,bool committed);
#endif
void sdl_keys_clear();
#ifdef __ANDROID__
void sdl_loop_pause(u32);
#endif
void sdl_loop_start(Application* app);
void sdl_loop_stop();
int sdl_loop_tick(Application* app,double seconds,u32 milliseconds);
bool sdl_desktop_frame();
const char* sdl_error();
const char* sdl_audio_open_error();
u32 sdl_room_preview(Application* app);
u32 sdl_room_preview_ready(Application* app);
u32 sdl_room_return(Application* app);
u32 multiplayer_configure(Application* app,const u32* words,u32 count);
u32 multiplayer_connect(Application* app,const char* relay);
u32 multiplayer_spectator_connect(Application* app,const char* relay,const char* viewer);
u32 multiplayer_spectator_result(Application* app,const th10::u8* bytes,u32 size);
const char* multiplayer_spectator_playback_state(Application* app);
int multiplayer_spectator_playback_control(Application* app,const char* run,const char* action,u32 frame);
const char* multiplayer_error_detail(Application* app);
int eagler_replay_ready();
int eagler_replay_open(const char* path,u32 stage);
const u32* eagler_replay_state();
int eagler_replay_step(u32 frame);
void sdl_audio_pump();
const char* eagler_replay_error();
const u32* multiplayer_replay_gameplay_debug(Application* app);
}

namespace th10::desktop {
namespace {
namespace fs=std::filesystem;

#ifdef __ANDROID__
eagler::presentation::SdlAndroidLifecycle android_lifecycle;
bool pump_android_lifecycle(){
    return android_lifecycle.Pump([](bool paused){
        sdl_keys_clear();
        sdl_loop_pause(paused);
    });
}
#endif

bool graphics_ok(){
#ifdef EAGLER_NATIVE_TOUCH
    if(!eagler::touch::Healthy())return false;
#endif
    if(const char* error=sdl_error();*error){
        std::fprintf(stderr,"%s\n",error);
        return false;
    }
    return true;
}
using Json=nlohmann::json;
constexpr char replayName[]="replay/th10_native.rpy";
struct Options {
    fs::path content,save,room,replay,timing,archive,touchConfig;
    std::string roomJson;
    u32 stage=0; // Omitted stage selects the first recorded stage.
    bool music=true,chinese=false,uncapped=false,decode_full=false;
    bool limit=false,no_vsync=false,always_hitbox=false,fullscreen=false;
} options;
#ifndef __ANDROID__
eagler::presentation::SdlFullscreen fullscreen;
bool toggle_fullscreen(){
    auto* window=SDL_GL_GetCurrentWindow();
    fullscreen.Remember(window);
    return fullscreen.Toggle(window)!=eagler::presentation::SdlFullscreen::Change::Failed &&
        fullscreen.Sync(window) && eagler::presentation::ConfigureSwapSynchronization(options.no_vsync);
}
#endif
struct Room {
    std::vector<u32> words;
    std::string relay,viewer;
    std::string lobbyClient, handoffTicket;
    std::unique_ptr<Netplay::NativeLobby> lobby;
    std::unique_ptr<eagler::netplay::RoomHost> roomHost;
    std::unique_ptr<eagler::netplay::RoomRestart> restart;
    std::optional<ArchiveDigest> initialArchive;

    bool connect(Application* app) const {
        return multiplayer_configure(app,words.data(),u32(words.size()))&&
            (viewer.empty()?multiplayer_connect(app,relay.c_str()):multiplayer_spectator_connect(app,relay.c_str(),viewer.c_str()));
    }

    bool reusable(const Application& app,const eagler::io::NativeRuntime& installed) const {
        // This process keeps its initial DATA stream, font tables and loaded
        // program. Reopening the installation path could select another build.
        const auto& runtime=app.state.netplay_runtime;
        const auto& archive=app.files.resources;
        return app.startup&&!app.error&&!app.stopped&&archive.stream&&archive.entries&&
            restart->Loaded(installed.runtimeGeneration)&&runtime.Configured()&&!runtime.Retired()&&
            !runtime.Playback()&&runtime.CanStart()&&runtime.Setup().playerCount==restart->Players()&&
            initialArchive&&room_archive_digest(app.files)==initialArchive;
    }

    void vote(Application& app,const eagler::io::NativeRuntime& installed) {
        auto& runtime=app.state.netplay_runtime;
        auto& intent=app.state.room_restart;
        auto* lobby=roomHost->OwnsRoom()?roomHost->Connection():nullptr;
        if(!runtime.Correcting()&&!runtime.HasRollbackRequest()&&intent.Take(runtime.ConfirmedFrame())&&
           lobby&&restart->CanRequest()&&reusable(app,installed))
            lobby->Send({{"type","restart-request"},{"serial",restart->Serial()}});
        const auto& state=restart->Prompt();
        eagler::overlay::RoomRestartVote prompt{state.id,state.status,state.accepted,
            restart->Players(),state.deadline,lobby&&state.canVote};
#ifdef EAGLER_NATIVE_TOUCH
        prompt.locale=eagler::touch::Locale();
#endif
        eagler::overlay::SetRoomRestartVote(std::move(prompt));
        const auto answer=eagler::overlay::TakeRoomRestartBallot();
        if(lobby&&answer&&restart->MayVote(answer->id,SDL_GetTicks()))
            lobby->Send({{"type","restart-vote"},{"serial",restart->Serial()},{"id",answer->id},
                         {"accept",answer->accept&&reusable(app,installed)}});
    }

    bool begin_next(Application& app,u32 previous,const eagler::io::NativeRuntime& installed) {
        if(!reusable(app,installed))return false;
        const auto key=relay.find("?run=")!=relay.npos?relay.find("?run="):relay.find("&run=");
        if(key==relay.npos)return false;
        const auto end=relay.find('&',key+5);
        if(relay.substr(key+5,end-(key+5))!=std::to_string(previous))return false;
        const auto next=std::to_string(restart->Serial());
        relay.replace(key+5,end-(key+5),next);
        const auto session=eagler::io::RoomSessionIdentity("th10mp:th10mp-"+restart->Code()+":"+next);
        words[5]=session[0];
        words[6]=session[1];
        sdl_loop_stop();
        if(!sdl_room_return(&app))return false;
        app.state.room_restart={true};
        sdl_keys_clear();
        eagler::overlay::SetRoomRestartVote({});
        sdl_loop_start(&app);
        return true;
    }
};
struct Sample {
    int screen;
    u32 frame;
    double work;
    bool active;
    u32 gameplay_hash=0;
};
std::vector<Sample> samples;
Application* activeApp=nullptr;
SDL_Scancode command=SDL_SCANCODE_UNKNOWN;
bool closing=false,finished=false;
int exitCode=0;

bool parse(int argc,char** argv){
    for(int i=1;i<argc;++i){
        const std::string_view key(argv[i]);
        if(key=="--no-music"){options.music=false;continue;}
        if(key=="--ogg-full"){options.decode_full=true;continue;}
        if(key=="--always-hitbox"){options.always_hitbox=true;continue;}
        if(key=="--no-vsync"){options.no_vsync=true;continue;}
        if(key=="--limit-presentation-to-60"){options.limit=true;continue;}
        if(key=="--uncapped"){options.uncapped=true;continue;}
#ifndef __ANDROID__
        if(key=="--fullscreen"){options.fullscreen=true;continue;}
        if(key=="--launcher-room"&&options.roomJson.empty()){
            options.roomJson=eagler::netplay::RoomHost::ReadLaunch();
            continue;
        }
#endif
        if(i+1==argc)return false;
        const std::string_view value(argv[++i]);
        if(key=="--content")options.content=fs::u8path(value);
        else if(key=="--archive")options.archive=fs::u8path(value);
        else if(key=="--save")options.save=fs::u8path(value);
        else if(key=="--room")options.room=fs::u8path(value);
#ifdef __ANDROID__
        else if(key=="--room-json")options.roomJson=value;
#endif
#ifdef EAGLER_NATIVE_TOUCH
        else if(key=="--touch-config")options.touchConfig=fs::u8path(value);
#endif
        else if(key=="--replay")options.replay=fs::u8path(value);
        else if(key=="--frame-times")options.timing=fs::u8path(value);
        else if(key=="--save-language"&&(value=="jp"||value=="chs"))options.chinese=value=="chs";
        else if(key=="--stage"){
            const auto end=value.data()+value.size();
            const auto parsed=std::from_chars(value.data(),end,options.stage);
            if(parsed.ec!=std::errc{}||parsed.ptr!=end||options.stage<1||options.stage>7)return false;
        }else return false;
    }
#ifndef __ANDROID__
    // Standalone desktop runs historically default to 60. Launcher rooms
    // carry the same explicit limit flag as Android.
    if(options.roomJson.empty())options.limit=true;
#endif
    if(eagler::io::OutputAliasesInput(options.timing,
                                    {options.replay, options.room, options.archive, options.touchConfig})){
        std::fputs("Frame-time output refers to an input file\n",stderr);
        return false;
    }
    return !options.content.empty()&&(options.room.empty()||options.roomJson.empty())&&
        ((options.room.empty()&&options.roomJson.empty())||options.replay.empty())&&
        (!options.replay.empty()||(!options.uncapped&&options.stage<=1));
}

Json pack_room_setup(const Json& launch, const eagler::io::NativeRuntime& installed) {
    const eagler::netplay::CooperativeRoomLaunch room(launch,"th10mp");
    const auto mode=room.mode==1 ? 1u : 0u;
    std::vector<u32> words{room.challenge?5u:mode?4u:3u,room.count,room.seat,room.difficulty,
        room.seed,room.session[0],room.session[1],room.delay};
    for (auto loadout:room.loadouts) {
        words.push_back(loadout/3);
        words.push_back(loadout%3);
    }
    if (mode || room.challenge) {
        words.insert(words.end(),{mode,u32(room.automatic),room.reserve});
        words.insert(words.end(),installed.build.begin(),installed.build.end());
    }
    if (room.challenge) words.push_back(room.keepBullets?3u:1u);
    auto setup=room.Setup(std::move(words));
    setup["code"]=launch.at("code");
    return setup;
}

Json read_room(const eagler::io::NativeRuntime& installed){
    if (!options.roomJson.empty()) {
        if (options.roomJson.size()>32*1024) throw std::runtime_error("Room setup is too large");
        return pack_room_setup(Json::parse(options.roomJson),installed);
    }
    std::ifstream file(options.room,std::ios::binary|std::ios::ate);
    const auto size=file.tellg();
    if(size<=0||size>std::streamoff(32*1024))throw std::runtime_error("Room setup is missing or too large");
    file.seekg(0);
    return Json::parse(file);
}

Room load_room(const eagler::io::NativeRuntime& installed){
    const auto data=read_room(installed);
    if(data.value("runtimeGeneration",std::string{})!=installed.runtimeGeneration)
        throw std::runtime_error("th10 room requires the prepared Runtime generation");
    Room room;
    const auto& words=data.at("setup");
    if(!words.is_array()||words.size()>22)throw std::runtime_error("Invalid room setup");
    for(const auto& word:words){
        if(!word.is_number_unsigned()||word.get<std::uint64_t>()>UINT32_MAX)throw std::runtime_error("Invalid room setup word");
        room.words.push_back(word.get<u32>());
    }
    multiplayer::SessionSetup setup;
    if(!multiplayer::DecodeSessionSetup(setup,room.words.data(),room.words.size())||!setup.sessionId)
        throw std::runtime_error("Invalid room gameplay settings");
    if(setup.version>=4&&!std::equal(setup.build,setup.build+4,installed.build.begin()))
        throw std::runtime_error("th10 room requires the prepared Runtime build");
    room.relay=data.at("relay").get<std::string>();
    room.viewer=data.value("spectator",std::string{});
    if (!options.roomJson.empty()) {
        room.roomHost=std::make_unique<eagler::netplay::RoomHost>(
            "th10mp",room.relay,data.at("lobbyClientId").get<std::string>(),data.at("run").get<u32>());
        room.restart=std::make_unique<eagler::netplay::RoomRestart>(data.at("code").get<std::string>(),
            installed.runtimeGeneration,data.at("lobbyClientId").get<std::string>(),data.at("run").get<u32>(),
            setup.playerCount,setup.localPlayer,!room.viewer.empty());
    }
    if (data.contains("roomHandoffTicket")) {
        room.handoffTicket=data.at("roomHandoffTicket").get<std::string>();
        room.lobbyClient=data.at("lobbyClientId").get<std::string>();
        if (room.handoffTicket.empty() || room.lobbyClient.empty())
            throw std::runtime_error("Room handoff parameters are incomplete");
    }
    if((room.relay.rfind("ws://",0)!=0&&room.relay.rfind("wss://",0)!=0)||
       (!room.viewer.empty()&&(room.viewer.size()<8||room.viewer.size()>64||
        room.viewer.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-")!=std::string::npos)))
        throw std::runtime_error("Invalid room relay or viewer identity");
    return room;
}

bool save_paths(){
    if(options.save.empty()){
        char* path=SDL_GetPrefPath("EaglerTouhou","th10-mp");
        if(!path)return false;
        options.save=fs::u8path(path);
        SDL_free(path);
    }
    return SDL_CreateDirectory((options.save/(options.chinese?"chs":"jp")/"replay").u8string().c_str());
}

bool active_gameplay(const Application& app){
    const auto* world=app.world;
    return app.value.screen==7&&world&&!world->loading&&world->actors.session&&
        !(world->actors.session->session_flags&0x74)&&!app.multiplayer_waiting;
}

u32 replay_gameplay_hash(Application* app){
    const auto* words=multiplayer_replay_gameplay_debug(app);u32 hash=2166136261u;
    // Hash the existing portable gameplay diagnostic words in Wasm byte order.
    for(u32 i=0;i<108;++i)for(u32 shift=0;shift<32;shift+=8)
        hash=(hash^((words[i]>>shift)&255u))*16777619u;
    return hash;
}

bool write_samples(){
    if(options.timing.empty())return true;
    if(eagler::io::OutputAliasesInput(options.timing,{options.replay,options.room,options.archive}))return false;
    std::ofstream file(options.timing);
    file<<"screen,frame,work_ms,active_gameplay,gameplay_hash\n";
    for(const auto& row:samples)file<<row.screen<<','<<row.frame<<','<<row.work<<','<<row.active<<','<<row.gameplay_hash<<'\n';
    file.close();
    return bool(file);
}

void spectator_command(Application* app,SDL_Scancode key){
    if(!app->state.netplay_runtime.Spectator()||
       (key!=SDL_SCANCODE_SPACE&&key!=SDL_SCANCODE_END&&key!=SDL_SCANCODE_LEFT&&key!=SDL_SCANCODE_RIGHT))return;
    const char* state=multiplayer_spectator_playback_state(app);
    if(!state)return;
    const auto row=Json::parse(state,nullptr,false);
    if(!row.is_object()||!row.contains("run"))return;
    const auto run=row["run"].get<std::string>();
    const auto frame=row.value("position",0u);
    const char* action="seek";
    auto target=frame;
    if(key==SDL_SCANCODE_SPACE)action=row.value("paused",false)?"play":"pause";
    else if(key==SDL_SCANCODE_END)action="live";
    else if(key==SDL_SCANCODE_LEFT)target=std::max(row.value("min",0u),frame>300?frame-300:0);
    else target=std::min(row.value("edge",0u),frame+300);
    if(multiplayer_spectator_playback_control(app,run.c_str(),action,target)&&!options.timing.empty()){
        const auto& playback=app->state.netplay_runtime.StagePlaybackController();
        std::printf("TH10_VIEW %s position=%u target=%u paused=%d following=%d\n",
            action,playback.Position(),playback.Target(),playback.Paused(),playback.Following());
    }
}

int run_live(Application* app,Room* room,const eagler::io::NativeRuntime& installed){
    bool join=room!=nullptr;
    app->state.room_restart.managed=room&&room->roomHost;
    if(join&&!sdl_room_preview(app))return 1;
    if(room&&room->roomHost){
        room->initialArchive=room_archive_digest(app->files);
        eagler::overlay::AttachNativeRoomChat(*room->roomHost,(options.content/"unifont.otf").u8string(),eagler::overlay::RoomChatLayout::Cooperative);
    }
    Uint64 nextLinkSample = 0;
    std::array<eagler::overlay::NativeRoomLink,3> linkHistory{};
    eagler::presentation::SdlPresentationPacer pacer(SDL_GL_GetCurrentWindow(),options.limit);
    sdl_loop_start(app);
    while(!closing){
#ifdef __ANDROID__
        if(!pump_android_lifecycle())return 1;
#endif
        const auto now=SDL_GetTicksNS();
        if(room&&room->roomHost){
            const u32 serial=room->restart->Serial();
            room->roomHost->Pump(app->state.netplay_runtime.CanStart(),room->restart.get());
            if(room->restart->Serial()!=serial){
                if(!room->begin_next(*app,serial,installed)){
                    room->roomHost->Finish();
                    return 1;
                }
                join=true;
                finished=false;
                command=SDL_SCANCODE_UNKNOWN;
                nextLinkSample=0;
                linkHistory={};
                eagler::overlay::ClearRoomPeerLinks();
            }
            room->vote(*app,installed);
        }
        if(room&&room->roomHost&&now>=nextLinkSample){
            const auto& runtime=app->state.netplay_runtime;
            if(runtime.NetworkEnabled()&&!runtime.Spectator()){
                const auto& setup=runtime.Setup();
                for(std::uint8_t seat=0;seat<setup.playerCount&&seat<linkHistory.size();++seat){
                    if(seat==setup.localPlayer)continue;
                    const auto link=runtime.Transport().LinkStatus(seat);
                    eagler::overlay::SetRoomPeerLink(seat,linkHistory[seat].Observe(link),link.lossPermille);
                }
                nextLinkSample=now+500*SDL_NS_PER_MS;
            }
        }
#ifdef __ANDROID__
        // The suspended callback still pumps the network and room handoff.
        if(android_lifecycle.IsPaused())SDL_Delay(10);
        else pacer.Wait();
#else
        pacer.Wait();
#endif
        const bool alive=sdl_desktop_frame();
        if(!graphics_ok())return 1;
        if(!alive)break;
        if(closing)break;
        if(room&&!app->room_preview&&!app->state.netplay_runtime.Spectator()&&
           app->state.netplay_runtime.CalibrationStatus()[1]==unsigned(Netplay::AdonisStartup::Stage::Unavailable)+1){
            std::fputs("Network timing measurement could not complete. Return to the lobby and retry.\n",stderr);
            finished=true;
        }
        std::vector<th10::u8> replay;
        if(app->state.netplay_runtime.TakeSpectatorReplay(replay)&&
           !multiplayer_spectator_result(app,replay.data(),u32(replay.size())))
            std::fputs("Cannot open the final spectator replay\n",stderr);
        const auto action=command;
        command=SDL_SCANCODE_UNKNOWN;
        if(room&&app->error==-5&&app->state.netplay_runtime.Transport().Disconnected()){
            app->error=0;
            finished=true;
            exitCode=0;
            std::puts("TH10_PEER_LEFT");
        }
        if(app->error)break;
        if(finished||action==SDL_SCANCODE_F9
            ||eagler::overlay::TakeRoomReturnRequest()
        ){
            if(!room)break;
            if(room->roomHost)break;
            sdl_loop_stop();
            if(!sdl_room_return(app))return 1;
            finished=false;
            join=false;
            sdl_loop_start(app);
            std::puts("TH10_ROOM_RETURN");
        }else if(action==SDL_SCANCODE_F5&&room&&app->room_preview){
            try{
                auto nextRoom=load_room(installed);
                nextRoom.initialArchive=room->initialArchive;
                if (room->lobby && nextRoom.relay == room->relay) {
                    nextRoom.lobby=std::move(room->lobby);
                    nextRoom.handoffTicket.clear();
                }
                *room=std::move(nextRoom);
                join=true;
            }catch(const std::exception& error){
                std::fprintf(stderr,"Cannot reload the room: %s\n",error.what());
            }
        }else spectator_command(app,action);
        if(join&&sdl_room_preview_ready(app)){
            if(!room->connect(app)){
                std::fprintf(stderr,"Cannot connect th10 room: %s\n",multiplayer_error_detail(app));
                if(room->roomHost)room->roomHost->Finish();
                return 1;
            }
            join=false;
            std::puts("TH10_ROOM_CONNECT");
        }
        if (room && app->state.netplay_runtime.CanStart() && !room->handoffTicket.empty()) {
            try {
                room->lobby = Netplay::NativeLobby::AdoptGameRoom("th10mp",room->relay,
                    room->lobbyClient,std::exchange(room->handoffTicket,{}));
            } catch (const std::exception&) {
                std::fputs("Room chat connection handoff failed\n",stderr);
            }
        }
    }
    if(room&&room->roomHost)room->roomHost->Finish();
    if(app->error){
        const char* audio=sdl_audio_open_error();
        std::fprintf(stderr,"th10 runtime error %d: %s\n",app->error,*audio?audio:multiplayer_error_detail(app));
        return 1;
    }
    return exitCode;
}

int run_replay(Application* app){
    // The title loader waits on wall time, as it does in the browser.
    eagler::presentation::SdlPresentationPacer startup(SDL_GL_GetCurrentWindow(),true);
    for(unsigned ticks=0;!eagler_replay_ready();){
#ifdef __ANDROID__
        if(!pump_android_lifecycle())return 1;
        if(android_lifecycle.IsPaused()){
            if(SDL_HasEvent(SDL_EVENT_QUIT))return 1;
            SDL_Delay(10);
            continue;
        }
#endif
        if(ticks++==1800){
            SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Replay title preparation timed out");
            return 1;
        }
        startup.Wait();
        if(closing||sdl_loop_tick(app,1./60.,17)||!graphics_ok()){
            if(const char* error=sdl_audio_open_error();*error)std::fprintf(stderr,"%s\n",error);
            return 1;
        }
    }
    const auto path=std::string("/")+replayName;
    if(!eagler_replay_open(path.c_str(),options.stage)){
        std::fprintf(stderr,"%s\n",eagler_replay_error());
        return 1;
    }
    constexpr Uint64 interval=SDL_NS_PER_SECOND/60;
    auto next=SDL_GetTicksNS();
    for(unsigned i=0;i<400000&&!closing;){
#ifdef __ANDROID__
        if(!pump_android_lifecycle())return 1;
#endif
        if(!options.uncapped){
            const auto now=SDL_GetTicksNS();
            if(now<next)SDL_DelayPrecise(next-now);
            next=(now>next+interval?now:next)+interval;
        }
        SDL_Event event;
        while(SDL_PollEvent(&event)){
            if(eagler::input::IsGameWindowEvent(event))handle_event(event);
        }
        if(closing)break;
#ifdef __ANDROID__
        if(android_lifecycle.IsPaused()){
            SDL_Delay(10);
            continue;
        }
#endif
        const auto began=SDL_GetTicksNS();
        const bool stepped=eagler_replay_step(i++);
        sdl_audio_pump();
        if(!graphics_ok())return 1;
        const auto* state=eagler_replay_state();
        if(!options.timing.empty())samples.push_back({app->value.screen,state[0],
            double(SDL_GetTicksNS()-began)/SDL_NS_PER_MS,active_gameplay(*app),replay_gameplay_hash(app)});
        if(state[2]&&state[0]==state[1]){
            std::printf("TH10_REPLAY_END cursor=%u frames=%u\n",state[0],state[1]);
            return 0;
        }
        if(!stepped)break;
    }
    std::fprintf(stderr,"%s\n",eagler_replay_error());
    return 1;
}
}

bool limit_presentation(){
    return options.limit;
}
bool handle_event(const SDL_Event& event){
#ifdef TH10_MP_CHAT_PREVIEW
    if(chat_preview_event(event))return true;
#endif
#ifndef __ANDROID__
    if(event.type==SDL_EVENT_WINDOW_MOVED||event.type==SDL_EVENT_WINDOW_RESIZED)
        fullscreen.Remember(SDL_GL_GetCurrentWindow());
    if(eagler::input::Keyboard().FullscreenShortcut(event)){
        if(event.type==SDL_EVENT_KEY_DOWN&&!event.key.repeat&&!toggle_fullscreen())
            SDL_LogError(SDL_LOG_CATEGORY_APPLICATION,"Cannot toggle fullscreen: %s",SDL_GetError());
        return true;
    }
#endif
    if(event.type==SDL_EVENT_QUIT||event.type==SDL_EVENT_WINDOW_CLOSE_REQUESTED)closing=true;
    if(event.type==SDL_EVENT_KEY_DOWN&&!event.key.repeat)command=event.key.scancode;
    return false;
}
void frame_finished(int result,double milliseconds){
    const auto& runtime=activeApp->state.netplay_runtime;
    const auto& playback=runtime.StagePlaybackController();
    const bool viewer=runtime.Spectator();
    const auto frame=viewer?playback.Position():runtime.LastSimulatedFrame();
    const bool gameplay=active_gameplay(*activeApp)&&(!viewer||(!playback.Paused()&&!playback.Seeking()));
    if(!options.timing.empty()){
        // Frame progress stops before the local post-game menus. Report each
        // transition once so a stalled network cannot look like Game Over.
        static int lastResult=-1;
        const auto* menu=runtime.NetworkEnabled()&&runtime.Retired()&&!runtime.ReadOnly()&&activeApp->world
            ?activeApp->world->actors.results:nullptr;
        const int state=menu?menu->state:-1;
        if(state!=lastResult){
            if(state==6)std::printf("TH10_ROOM_RESULTS %u\n",frame);
            if(state==8)std::printf("TH10_ROOM_EXIT_MENU %u %d\n",frame,int(menu->menu.selected));
            lastResult=state;
        }
        const auto previous=samples.empty()?Netplay::INVALID_FRAME:samples.back().frame;
        const bool advanced=previous!=frame;
        samples.push_back({activeApp->value.screen,frame,milliseconds,gameplay&&advanced});
        if(frame!=Netplay::INVALID_FRAME&&frame/120!=previous/120&&
           ((viewer&&playback.Initialized())||gameplay))
            std::printf("TH10_ROOM_FRAME %u %u\n",frame,viewer?playback.Edge():runtime.ConfirmedThroughAllRemotes());
    }
    if(result){finished=true;if(result==2)exitCode=1;}
}
bool chinese_saves(){return options.chinese;}
std::string replay_source(const std::string& name){return name==replayName?options.replay.u8string():std::string{};}
}

namespace th10 {
std::string sdl_host_path(const char* path){
    const std::string_view name(path);
    if(name.empty()||name.front()!='/')return path;
    if(name=="/game/th10.dat"&&!desktop::options.archive.empty())return desktop::options.archive.u8string();
#ifndef __ANDROID__
    if(!desktop::options.archive.empty()&&name.substr(0,7)=="/fonts/")
        return (desktop::options.content/std::filesystem::u8path(name.substr(7))).u8string();
#endif
    constexpr std::string_view prefix="/savesth10-multiplayer/";
    const bool save=name.substr(0,prefix.size())==prefix;
    const auto& root=save?desktop::options.save:desktop::options.content;
    return (root/std::filesystem::u8path(name.substr(save?prefix.size():1))).u8string();
}
}

static int app_main(int argc,char** argv){
    using namespace th10::desktop;
    std::setvbuf(stdout,nullptr,_IONBF,0);
#ifndef __ANDROID__
    if(argc==2&&std::string_view(argv[1])=="--room-generation"){
        try{
            const auto installed=eagler::io::ReadDesktopNativeRuntime("th10mp",EAGLER_NATIVE_TARGET);
            return std::puts(installed.runtimeGeneration.c_str())<0?1:0;
        }catch(const std::exception& error){
            std::fprintf(stderr,"%s\n",error.what());
            return 1;
        }
    }
#endif
    const bool help=argc==2&&std::string_view(argv[1])=="--help";
    try{
        if(help||!parse(argc,argv)){
            std::fputs("th10-mp --content DIR [--save DIR] [--no-music] [--ogg-full] [--frame-times CSV]\n"
#ifndef __ANDROID__
                       "        [--fullscreen] [--no-vsync]\n"
#endif
                       "        [--room JSON | --replay FILE [--stage 1..7] [--uncapped]]\n",help?stdout:stderr);
            return help?0:2;
        }
#ifdef __ANDROID__
        const auto installed=eagler::io::ReadAndroidRoomRuntime("th10mp-room-runtime.json");
#else
        const auto installed=eagler::io::ReadDesktopNativeRuntime("th10mp",EAGLER_NATIVE_TARGET);
#endif
        if(installed.OutputAliases(options.timing))throw std::runtime_error("Frame-time output refers to a Runtime input");
        Room room;
        const bool hasRoom=!options.room.empty()||!options.roomJson.empty();
        if(hasRoom)room=load_room(installed);
        if(!save_paths())throw std::runtime_error(SDL_GetError());
#ifdef EAGLER_NATIVE_TOUCH
#ifdef __ANDROID__
        initialize_android_touch(set_touch_volume);
#endif
        if(!eagler::touch::Configure(options.touchConfig.u8string().c_str()))
            throw std::runtime_error("Invalid touch configuration");
#ifndef __ANDROID__
        eagler::audio::LauncherVolume::BindTouch<set_touch_volume>();
#endif
        eagler::touch::SetReplayMode(!options.replay.empty());
#endif
#ifdef __ANDROID__
        if(!android_lifecycle.Start())
            throw std::runtime_error(SDL_GetError());
#endif
        SDL_SetHint(SDL_HINT_OPENGL_ES_DRIVER,"1");
        sdl_music_enabled(options.music);
        sdl_ogg_decode_mode(options.decode_full);
        const u32 seed=room.words.empty()?u32(SDL_GetPerformanceCounter())&65535u:room.words[4];
        activeApp=sdl_game_open(0,seed);
        int result=1;
        bool ready=activeApp!=nullptr;
#ifndef __ANDROID__
        if(ready&&options.fullscreen)ready=toggle_fullscreen();
#endif
        if(ready&&!options.fullscreen&&options.no_vsync)ready=eagler::presentation::ConfigureSwapSynchronization(true);
        if(ready)application_touch_display(activeApp,options.always_hitbox?1:0);
        if(ready){
            SDL_SetWindowTitle(SDL_GL_GetCurrentWindow(),"th10-mp | Eagler Touhou");
#ifdef TH10_MP_CHAT_PREVIEW
            if(options.roomJson.empty())open_chat_preview(SDL_GL_GetCurrentWindow());
#endif
            result=options.replay.empty()?run_live(activeApp,hasRoom?&room:nullptr,installed):run_replay(activeApp);
        }else std::fprintf(stderr,"Cannot open th10-mp: %s\n",SDL_GetError());
#ifdef __ANDROID__
        android_lifecycle.Stop();
#endif
        sdl_loop_stop();
        eagler::overlay::DetachRoomChat();
#ifdef TH10_MP_CHAT_PREVIEW
        close_chat_preview();
#endif
        sdl_game_close();
        SDL_Quit();
        if(!write_samples())throw std::runtime_error("Cannot save frame timings");
        return result;
    }catch(const std::exception& error){
        std::fprintf(stderr,"%s\n",error.what());
        return 1;
    }
}

#ifdef __ANDROID__
int main(int argc,char** argv){return app_main(argc,argv);}
#else
int main(int argc,char** argv){return SDL_RunApp(argc,argv,app_main,nullptr);}
#endif
