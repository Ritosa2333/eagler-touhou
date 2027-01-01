#include "Room.hpp"
#include "Spectator.hpp"
#include <eagler/netplay/CooperativeRoomLaunch.hpp>
#include "Session.hpp"
#include "WaitMenu.hpp"
#include <eagler/netplay/RoomHost.hpp>
#include <eagler/netplay/RoomRestart.hpp>
#include <eagler/presentation/SdlGameViewport.hpp>
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <stdexcept>
#include <string_view>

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
    if (title==4) {
        for (auto shot:rules.loadouts) if (shot>3) throw std::runtime_error("Invalid TH04 loadout");
        if (rules.spares>5 || rules.bombs>2 || launch.keepBullets)
            throw std::runtime_error("Unsupported TH04 launch settings");
        rules.challenge=launch.challenge;
    }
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

std::string Header(const Setup& launch,const RoomRules& rules,bool japanese) {
    auto header=Json{{"game","0"+std::to_string(rules.title)},{"players",rules.players},
        {"runtimeGeneration",launch.generation},{"session",launch.session},{"difficulty",rules.difficulty},
        {"ballCount",rules.balls},{"loadouts",rules.loadouts},{"seed",rules.seed},{"mode",launch.mode},
        {"delay",launch.delay},{"focus",rules.focus},{"rapidFire",rules.rapid},{"hitboxes",rules.hitboxes},
        {"restrictSpeed",rules.restrictSpeed},{"challenge",rules.challenge},{"keepBullets",rules.keepBullets},
        {"spares",rules.spares},{"bombs",rules.bombs},{"spectatorInputOnly",true}};
    // These two disk editions contain different original files. Keep
    // language-independent titles on their existing negotiated identity.
    if (rules.title==4) header["disk"]=japanese?"jp":"zh";
    return header.dump();
}
}

struct Room::Impl {
    Setup launch;
    RoomRules rules;
    bool japanese;
    netplay::RoomHost host;
    std::string code;
    netplay::RoomRestart restart;
    NativeStagePeerTransport transport;
    Session session;
    Spectator spectators;
    std::array<RoomFrame,maxSlots> rows{};
    std::array<bool,maxSlots> snapshots{};
    std::array<unsigned,maxSlots> checksums{};
    unsigned confirmed=0,corrections=0;
    bool trace=SDL_getenv("EAGLER_PC98_ROOM_TRACE")!=nullptr;
    bool restartHeld=false,declineHeld=false;
    bool started=false;
    WaitMenu menu;
    bool handoff=false,canWait=false;

    Impl(unsigned title,const Json& data,const std::string& generation,bool jp)
        : launch(data,Product(title),(title==2 || title==4)?4:3),rules(RulesFor(title,launch,data.at("room"))),japanese(jp),
          host(Product(title),launch.relay,launch.client,launch.run),code(data.at("code").get<std::string>()),
          restart(code,generation,launch.client,launch.run,rules.players,rules.seat,rules.spectator),
          transport(Product(title),{true,false}),session(transport),spectators(Header(launch,rules,japanese)) {
        if (launch.generation!=generation) throw std::runtime_error("PC-98 requires the prepared Runtime generation");
    }

    void Begin() {
        if (rules.spectator) {
            spectators.Join(launch.relay,launch.client);
            return;
        }
        // Bind every seat to the installed generation and negotiated room
        // rules, independent of display language, local saves or audio level.
        const auto abi=io::RoomSessionIdentity(Header(launch,rules,japanese))[1];
        RoomCapabilities capabilities{true,false};
        capabilities.waitOnInputLoss=handoff;
        if (!session.Begin(rules,launch.session,abi,launch.mode,launch.delay,SDL_GetTicks(),handoff) ||
            !transport.Connect(launch.relay.c_str(),rules.seat,rules.players,true,capabilities))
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
        session.Clear();
        menu.NewRun();
        canWait=false;
        for (unsigned slot=0;slot<maxSlots;++slot) if (snapshots[slot]) game.Release(slot);
        snapshots={};
        rows={};
        confirmed=corrections=0;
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
        spectators=Spectator(Header(launch,rules,japanese));
        game.Restart();
        Begin();
        if (trace) {
            std::printf("PC98_ROOM_RESTARTED %u\n",launch.run);
            std::fflush(stdout);
        }
    }

    void Publish(RoomGame& game) {
        const auto through=session.Confirmed();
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
                std::printf("PC98_ROOM_COMMITTED %u corrections=%u hash=%u\n",confirmed,corrections,checksums[slot]);
                std::fflush(stdout);
            }
        }
        session.Discard(confirmed);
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
        if (handoff && !canWait && host.CanAbandon(launch.run))
            canWait=session.EnableRoomWaiting(launch.session);
        if (canWait) {
            if (const auto delivered=host.PollAbandon(menu.Take())) {
                menu.Resolve(*delivered);
                if (*delivered) return false;
            }
            if (menu.Pending()) return true;
        }
        transport.Pump();
        if (started && (transport.Disconnected() || transport.PeerDisconnected())) return restart.Countdown();
        const auto now=SDL_GetTicks();
        if (!session.Pump(now))
            throw std::runtime_error("PC-98 session failed "+std::to_string(session.Error())+" "+transport.LastError());
        host.Pump(session.Ready());
        if (canWait) menu.SetWaiting(session.Waiting());
        if (!session.Ready()) return true;
        started=true;
        const bool accept=controls.keys[SDL_SCANCODE_F5],decline=controls.keys[SDL_SCANCODE_F6];
        if (accept && !restartHeld) Restart();
        if (decline && !declineHeld) Restart(false);
        restartHeld=accept;
        declineHeld=decline;
        if (session.NeedsInput() && !session.Capture(input,now))
            throw std::runtime_error("Cannot queue PC-98 input");
        if (session.Correction()!=INVALID_FRAME) {
            const unsigned frame=session.Correction(),slot=frame%maxSlots;
            if (frame<confirmed || !snapshots[slot] || rows[slot].frame!=frame ||
                !session.Rewind(frame)) throw std::runtime_error("No matching PC-98 rollback checkpoint");
            game.Restore(slot);
            for (unsigned at=frame;at<session.ReplayEnd();++at) {
                const auto index=at%maxSlots;
                if (snapshots[index]) game.Release(index);
                snapshots[index]=false;
            }
            ++corrections;
        }
        Publish(game);
        for (unsigned budget=0;budget<5;++budget) {
            const auto frame=session.Next();
            // A full rollback window owns every slot. Even a waiting prepare
            // resets its output, so keep drafts out of the confirmed history.
            if (frame-confirmed>=maxSlots) break;
            const auto slot=frame%maxSlots;
            RoomFrame row{};
            const auto action=session.Prepare(row);
            if (action==Session::Action::Wait) break;
            if (action==Session::Action::Invalid) throw std::runtime_error("Invalid PC-98 input");
            const bool speculative=session.Predicted() || frame>confirmed;
            if (speculative) {
                if (!game.CanPredict(row) || !game.Capture(slot)) break;
                snapshots[slot]=true;
            }
            const bool replay=session.Replaying();
            if (!game.Step(row,speculative,replay)) {
                if (!speculative) return false;
                game.Restore(slot);
                game.Release(slot);
                snapshots[slot]=false;
                break;
            }
            if (trace && !((frame+1)%30)) checksums[slot]=game.Checksum();
            if (!session.Finish(frame)) throw std::runtime_error("PC-98 frame commit failed");
            rows[slot]=row;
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
bool Room::Prepare(Options& options,unsigned title,const char* target,std::unique_ptr<Room>& room) try {
#ifdef __ANDROID__
    if (options.roomJson.empty()) return true;
    const auto& text=options.roomJson;
#else
    if (!options.launcherRoom) return true;
    const auto text=netplay::RoomHost::ReadLaunch();
#endif
    if (text.size()>32*1024) throw std::runtime_error("PC-98 room setup too large");
    const auto generation=Generation(title,target);
    room.reset(new Room(std::make_unique<Impl>(title,Json::parse(text),generation,
                                             options.language=="ja" || options.language=="jp")));
    auto& state=*room->impl_;
    // The launcher pins this game connection to an instance. The lobby
    // must still confirm ownership, the run and explicit departure support.
    const auto& url=state.launch.relay;
    constexpr std::string_view field="roomInstance=";
    const auto begin=url.find(field);
    if (!state.rules.spectator && begin!=url.npos && begin && (url[begin-1]=='?' || url[begin-1]=='&') &&
        begin+field.size()<url.size() && url[begin+field.size()]!='&') {
        state.handoff=true;
        state.menu.Configure(options);
        options.roomControls=&state.menu;
    }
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
    const bool showVote=!vote.Vote().empty() || vote.Countdown();
    if (!showVote && !impl_->menu.Visible()) return;
    const auto view=presentation::SdlGameViewport(SDL_GetRenderWindow(renderer));
    const SDL_Rect viewport{view.x,view.y,view.width,view.height};
    SDL_SetRenderViewport(renderer,&viewport);
    SDL_SetRenderScale(renderer,view.width/640.f,view.height/400.f);
    if (showVote) {
        const SDL_FRect banner{96,0,448,60};
        SDL_SetRenderDrawColor(renderer,22,16,33,255);
        SDL_RenderFillRect(renderer,&banner);
        SDL_SetRenderDrawColor(renderer,255,255,255,255);
        if (vote.Countdown()) SDL_RenderDebugText(renderer,248,24,"Restarting...");
        else {
            SDL_RenderDebugText(renderer,136,24,"F5  Restart");
            SDL_RenderDebugText(renderer,394,24,"F6  Decline");
        }
    }
    if (impl_->menu.Visible()) impl_->menu.Draw(renderer);
    SDL_SetRenderScale(renderer,1,1);
    SDL_SetRenderViewport(renderer,nullptr);
}
}
