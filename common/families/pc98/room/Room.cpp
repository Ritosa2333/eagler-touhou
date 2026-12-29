#include "Room.hpp"
#include "Spectator.hpp"
#include <eagler/netplay/CooperativeRoomLaunch.hpp>
#include <eagler/netplay/FrameDriver.hpp>
#include <eagler/netplay/RoomHost.hpp>
#include <eagler/netplay/RoomRestart.hpp>
#include <eagler/presentation/SdlGameViewport.hpp>
#include <eagler/netplay/SessionChannel.hpp>
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <stdexcept>

namespace eagler::pc98 {
namespace {
using namespace Netplay;
using Json=nlohmann::json;
using Setup=netplay::CooperativeRoomLaunch;
constexpr unsigned maxSlots=16;

std::string Product(unsigned title) { return "th0"+std::to_string(title)+"mp"; }
std::string Generation(unsigned title,const char* target) {
#ifdef __ANDROID__
    return io::ReadAndroidRoomRuntime((Product(title)+"-room-runtime.json").c_str()).runtimeGeneration;
#else
    return io::ReadDesktopNativeRuntime(Product(title),target).runtimeGeneration;
#endif
}

FrameInput ToFrame(unsigned title,std::uint64_t value) {
    const auto axis=[](unsigned raw){ return float(int(raw&16383u)-(raw&8192u?16384:0)); };
    FrameInput input;
    if (title==1) {
        input.buttons=std::uint16_t(value);
        if (value&(1ull<<30)) {
            input.x=axis(unsigned(value>>16));
            input.analogMode=value&(1ull<<31)?AnalogMode::DirectTouchBegin:AnalogMode::DirectTouchDelta;
        }
    } else {
        input.buttons=std::uint16_t((value&4095)|((value>>40&15)<<12));
        input.x=axis(unsigned(value>>12));
        input.y=axis(unsigned(value>>26));
        if (value&(1ull<<44)) input.analogMode=AnalogMode::DirectTouchBegin;
        else if (input.x || input.y) input.analogMode=AnalogMode::DirectTouchDelta;
    }
    return input;
}

std::uint64_t FromFrame(unsigned title,const FrameInput& input) {
    const auto axis=[](float v) {
        if (!(v>=-8192 && v<=8191) || int(v)!=v) throw std::runtime_error("Invalid PC-98 touch coordinate");
        return std::uint64_t(int(v)&16383);
    };
    const bool begin=input.analogMode==AnalogMode::DirectTouchBegin;
    const bool touch=begin || input.analogMode==AnalogMode::DirectTouchDelta;
    if (!IsValidFrameInput(input) || (!touch && input.analogMode!=AnalogMode::None) || input.unlimited || input.touchUsed || input.touchBomb)
        throw std::runtime_error("Invalid PC-98 input mode");
    if (title==1) return input.buttons|(touch?((1ull<<30)|(std::uint64_t(begin)<<31)|(axis(input.x)<<16)):0);
    return (input.buttons&4095)|(std::uint64_t(input.buttons>>12)<<40)|(axis(input.x)<<12)|
        (axis(input.y)<<26)|(std::uint64_t(begin)<<44);
}

RoomRules RulesFor(unsigned title,const Setup& launch,const Json& settings) {
    if (title==3 && launch.count!=2) throw std::runtime_error("TH03 requires two players");
    RoomRules rules{title,launch.count,launch.seat,launch.seed,launch.difficulty};
    rules.loadouts=launch.loadouts;
    if (title==2) {
        for (auto shot:rules.loadouts) if (shot>2) throw std::runtime_error("Invalid TH02 shot");
        rules.bombs=3;
        rules.challenge=launch.challenge;
        rules.keepBullets=launch.keepBullets;
        rules.restrictSpeed=settings.value("disableCheatMovement",false);
    }
    if (settings.contains("initialSpares")) rules.spares=Setup::Number(settings.at("initialSpares"),9);
    if (settings.contains("initialBombs")) rules.bombs=Setup::Number(settings.at("initialBombs"),9);
    rules.spectator=launch.spectator;
    if (title==1 && settings.contains("ballCount")) {
        rules.balls=Setup::Number(settings.at("ballCount"),9);
        if (!rules.balls || rules.balls==5 || rules.balls==7) throw std::runtime_error("Invalid TH01 ball count");
    }
    rules.focus=!settings.value("disableFocus",title==3);
    rules.rapid=settings.value("rapidFire",true);
    rules.hitboxes=settings.value("showHitboxes",false);
    return rules;
}

std::string Header(const Setup& launch,const RoomRules& rules) {
    return Json{{"game","0"+std::to_string(rules.title)},{"players",rules.players},
        {"runtimeGeneration",launch.generation},{"session",launch.session},{"difficulty",rules.difficulty},
        {"ballCount",rules.balls},{"loadouts",rules.loadouts},{"seed",rules.seed},{"mode",launch.mode},
        {"delay",launch.delay},{"focus",rules.focus},{"rapidFire",rules.rapid},{"hitboxes",rules.hitboxes},
        {"restrictSpeed",rules.restrictSpeed},{"challenge",rules.challenge},{"keepBullets",rules.keepBullets},
        {"spares",rules.spares},{"bombs",rules.bombs},{"spectatorInputOnly",true}}.dump();
}
}

struct Room::Impl {
    Setup launch;
    RoomRules rules;
    netplay::RoomHost host;
    std::string code;
    netplay::RoomRestart restart;
    NativeStagePeerTransport transport;
    SessionChannel channel;
    SessionGate gate;
    RollbackCore core;
    FrameDriver::Timeline timeline;
    Spectator spectators;
    std::array<RoomFrame,maxSlots> rows{};
    std::array<bool,maxSlots> snapshots{};
    unsigned confirmed=0,capture=0,corrections=0;
    bool trace=SDL_getenv("EAGLER_PC98_ROOM_TRACE")!=nullptr;
    bool restartHeld=false,declineHeld=false;
    bool started=false;

    Impl(unsigned title,const Json& data,const std::string& generation)
        : launch(data,Product(title),title==2?4:3),rules(RulesFor(title,launch,data.at("room"))),
          host(Product(title),launch.relay,launch.client,launch.run),code(data.at("code").get<std::string>()),
          restart(code,generation,launch.client,launch.run,rules.players,rules.seat,rules.spectator),
          transport(Product(title),{true,false}),channel(transport),spectators(Header(launch,rules)) {
        if (launch.generation!=generation) throw std::runtime_error("PC-98 requires the prepared Runtime generation");
    }

    void Begin() {
        const unsigned title=rules.title;
        if (rules.spectator) {
            spectators.Join(launch.relay,launch.client);
            return;
        }
        CoreConfig config{};
        config.playerCount=std::uint8_t(rules.players);
        config.localPlayer=std::uint8_t(rules.seat);
        config.sessionId=launch.session[0]|(std::uint64_t(launch.session[1])<<32);
        config.inputDelay=std::uint8_t(launch.delay);
        config.allowPrediction=launch.mode==0;
        config.predictAnalog=false;
        config.recheckPredictionFrontier=true;
        config.maxRollbackFrames=title==3?16:title==2?6:8;
        config.predictableButtons=title==1?15:title==2?0x41f:13935;
        config.directionButtons=title==2?15:3;
        config.maxDirectionPredictionFrames=title==1?6:title==2?2:16;
        // Bind every seat to the installed generation and negotiated room
        // rules, independent of display language, local saves or audio level.
        const auto abi=io::RoomSessionIdentity(Header(launch,rules))[1];
        const SessionConfig session{config.sessionId,rules.seed,abi,title,config.playerCount,config.localPlayer};
        if (!gate.Reset(session) || !core.Reset(config) || !channel.BeginSession(session,SDL_GetTicks()) ||
            !transport.Connect(launch.relay.c_str(),config.localPlayer,config.playerCount,true))
            throw std::runtime_error("Cannot start PC-98 room: "+transport.LastError());
    }

    void Restart(bool accept=true) {
        if (!host.OwnsRoom() || !host.Connection() || rules.spectator) return;
        if (!restart.Vote().empty())
            host.Connection()->Send({{"type","restart-vote"},{"serial",launch.run},{"id",restart.Vote()},{"accept",accept}});
        else if (accept) host.Connection()->Send({{"type","restart-request"},{"serial",launch.run}});
    }

    void NewRun(RoomGame& game) {
        transport.Close();
        channel.Clear();
        timeline={};
        for (unsigned slot=0;slot<maxSlots;++slot) if (snapshots[slot]) game.Release(slot);
        snapshots={};
        rows={};
        confirmed=capture=corrections=0;
        started=false;
        auto& url=launch.relay;
        auto key=url.find("?run=");
        if (key==url.npos) key=url.find("&run=");
        if (key==url.npos) throw std::runtime_error("Missing PC-98 room run");
        key+=5;
        const auto end=url.find('&',key);
        if (url.substr(key,end-key)!=std::to_string(launch.run)) throw std::runtime_error("Unexpected PC-98 room run");
        launch.run=restart.Serial();
        url.replace(key,end-key,std::to_string(launch.run));
        const auto product=Product(rules.title);
        launch.session=io::RoomSessionIdentity(product+":"+product+"-"+code+":"+std::to_string(launch.run));
        spectators=Spectator(Header(launch,rules));
        game.Restart();
        Begin();
        if (trace) {
            std::printf("PC98_ROOM_RESTARTED %u\n",launch.run);
            std::fflush(stdout);
        }
    }

    void Publish(RoomGame& game) {
        const auto through=timeline.ConfirmedPrefix(core);
        if (through==INVALID_FRAME) return;
        while (confirmed<=through) {
            const unsigned slot=confirmed%maxSlots;
            const auto& row=rows[slot];
            if (row.frame!=confirmed) throw std::runtime_error("Missing confirmed PC-98 frame");
            game.Publish(row,true);
            if (row.restart) Restart();
            if (!rules.seat) spectators.Queue(row);
            if (snapshots[slot]) game.Release(slot);
            snapshots[slot]=false;
            ++confirmed;
            if (trace && !(confirmed%30)) {
                std::printf("PC98_ROOM_COMMITTED %u corrections=%u\n",confirmed,corrections);
                std::fflush(stdout);
            }
        }
        core.DiscardSimulatedBefore(confirmed);
    }

    bool Tick(RoomGame& game,std::uint64_t input,const Input& controls) {
        host.Pump(false);
        if (host.AdoptRestart(restart)) {
            NewRun(game);
            return true;
        }
        if (rules.spectator) {
            const auto before=spectators.Watched();
            const auto running=spectators.Watch(game,rules.players);
            if (trace && before/30!=spectators.Watched()/30) {
                std::printf("PC98_ROOM_WATCHED %u\n",spectators.Watched());
                std::fflush(stdout);
            }
            host.Pump(spectators.Ready());
            return running;
        }
        transport.Pump();
        if (started && (transport.Disconnected() || transport.PeerDisconnected())) return restart.Countdown();
        const auto now=SDL_GetTicks();
        if (!channel.Pump(gate,core,now,started))
            throw std::runtime_error("PC-98 session failed "+std::to_string(unsigned(channel.Error()))+" "+transport.LastError());
        host.Pump(gate.CanStart());
        if (!gate.CanStart()) return true;
        started=true;
        const bool accept=controls.keys[SDL_SCANCODE_F5],decline=controls.keys[SDL_SCANCODE_F6];
        if (accept && !restartHeld) Restart();
        if (decline && !declineHeld) Restart(false);
        restartHeld=accept;
        declineHeld=decline;
        if (capture<=timeline.LiveFrame(core)) {
            if (!core.ScheduleLocalInput(capture,ToFrame(rules.title,input)) ||
                !channel.LocalCaptured(core,capture,now)) throw std::runtime_error("Cannot queue PC-98 input");
            ++capture;
        }
        if (core.HasRollbackRequest()) {
            const unsigned frame=core.RollbackFrame(),slot=frame%maxSlots;
            if (frame<confirmed || !snapshots[slot] || rows[slot].frame!=frame ||
                !timeline.Rewind(core,frame,1)) throw std::runtime_error("No matching PC-98 rollback checkpoint");
            game.Restore(slot);
            for (unsigned at=frame;at<timeline.ReplayEnd();++at) {
                const auto index=at%maxSlots;
                if (snapshots[index]) game.Release(index);
                snapshots[index]=false;
            }
            ++corrections;
        }
        Publish(game);
        for (unsigned budget=0;budget<5;++budget) {
            const auto frame=timeline.Next(core);
            const auto decision=timeline.Prepare(core,frame);
            if (!decision.canAdvance) break;
            const auto slot=frame%maxSlots;
            auto& row=rows[slot];
            row=RoomFrame{frame};
            for (unsigned seat=0;seat<rules.players;++seat) row.inputs[seat]=FromFrame(rules.title,decision.inputs[seat]);
            const bool speculative=decision.predictedMask || frame>confirmed;
            if (speculative) {
                if (!game.CanPredict(row) || !game.Capture(slot)) break;
                snapshots[slot]=true;
            }
            const bool replay=timeline.Replaying();
            if (!game.Step(row,speculative,replay)) {
                if (!speculative) return false;
                game.Restore(slot);
                game.Release(slot);
                snapshots[slot]=false;
                break;
            }
            if (!timeline.Finish(core,frame,decision)) throw std::runtime_error("PC-98 frame commit failed");
            if (replay && timeline.Next(core)==timeline.ReplayEnd() && !timeline.FinishCorrection(core))
                throw std::runtime_error("PC-98 correction incomplete");
            Publish(game);
            if (!replay) break;
        }
        if (!rules.seat) spectators.Publish(transport,rules.players);
        return true;
    }

    ~Impl() {
        if (!rules.spectator && !rules.seat && started) {
            try {
                spectators.Publish(transport,rules.players,true);
                transport.StopSpectators(true);
            } catch (const std::exception& error) { SDL_Log("%s",error.what()); }
        }
        transport.Close();
        host.Finish();
    }
};

Room::Room(std::unique_ptr<Impl> impl):impl_(std::move(impl)) {}
Room::~Room()=default;
int Room::PrintGeneration(unsigned title,const char* target) {
    try { return std::puts(Generation(title,target).c_str())<0?1:0; }
    catch (const std::exception& error) { std::fprintf(stderr,"%s\n",error.what()); return 1; }
}
bool Room::Prepare(const Options& options,unsigned title,const char* target,std::unique_ptr<Room>& room) try {
#ifdef __ANDROID__
    if (options.roomJson.empty()) return true;
    const auto& text=options.roomJson;
#else
    if (!options.launcherRoom) return true;
    const auto text=netplay::RoomHost::ReadLaunch();
#endif
    if (text.size()>32*1024) throw std::runtime_error("PC-98 room setup too large");
    const auto generation=Generation(title,target);
    room.reset(new Room(std::make_unique<Impl>(title,Json::parse(text),generation)));
    return true;
} catch (const std::exception& error) {
    std::fprintf(stderr,"%s\n",error.what());
    return false;
}
void Room::Connect() { impl_->Begin(); }
const RoomRules& Room::Rules() const { return impl_->rules; }
bool Room::Advance(RoomGame& game,std::uint64_t input,const Input& controls) {
    return impl_->Tick(game,input,controls);
}
bool Room::Pointer(int type,float x,float y) {
    if (impl_->restart.Vote().empty() || y<0 || y>.15f || x<.15f || x>.85f) return false;
    if (type==0) impl_->Restart(x<.5f);
    return true;
}
void Room::Overlay(SDL_Renderer* renderer) const {
    const auto& vote=impl_->restart;
    if (vote.Vote().empty() && !vote.Countdown()) return;
    const auto view=presentation::SdlGameViewport(SDL_GetRenderWindow(renderer));
    const SDL_Rect viewport{view.x,view.y,view.width,view.height};
    SDL_SetRenderViewport(renderer,&viewport);
    SDL_SetRenderScale(renderer,view.width/640.f,view.height/400.f);
    const SDL_FRect banner{96,0,448,60};
    SDL_SetRenderDrawColor(renderer,22,16,33,255);
    SDL_RenderFillRect(renderer,&banner);
    SDL_SetRenderDrawColor(renderer,255,255,255,255);
    if (vote.Countdown()) SDL_RenderDebugText(renderer,248,24,"Restarting...");
    else {
        SDL_RenderDebugText(renderer,136,24,"F5  Restart");
        SDL_RenderDebugText(renderer,394,24,"F6  Decline");
    }
    SDL_SetRenderScale(renderer,1,1);
    SDL_SetRenderViewport(renderer,nullptr);
}
}
