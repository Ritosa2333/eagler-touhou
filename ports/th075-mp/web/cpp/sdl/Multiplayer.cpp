#if TH075_MULTIPLAYER
#include <eagler/netplay/RoomRestartVote.hpp>
#include <eagler/netplay/SpectatorStagePublisher.hpp>
#include <eagler/netplay/SpectatorStagePlayback.hpp>
#include <eagler/netplay/SpectatorStageScalars.hpp>
#include "Multiplayer.hpp"
#ifdef EAGLER_WEB_ROOM_HUD
#include <eagler/overlay/RoomChat.hpp>
#endif
#include "Application.hpp"
#include "RollbackState.hpp"
#include "../multiplayer/DelaySession.hpp"
#include "../multiplayer/RollbackAudio.hpp"
#include "../netplay/NetplayTransportConfig.hpp"
#include <eagler/netplay/BrowserPeerTransport.hpp>
#include <emscripten.h>
#include <deque>
#include <string>

namespace th075::sdl {extern std::unique_ptr<Application> app;BattleSystemInput sample();}
namespace th075::sdl::multiplayer {
using u64=std::uint64_t;
namespace {
Netplay::BrowserPeerTransport transport{Netplay::TransportConfig::Profile};
std::unique_ptr<th075::multiplayer::DelaySession> session;
Netplay::SessionConfig contract;
Netplay::SpectatorStagePublisher spectatorPublisher;
Netplay::SpectatorStagePlayback spectatorPlayback{Netplay::SpectatorStagePlayback::RestoreMode::Stage};
u32 spectatorFrame=0,spectatorSourceStart=0,spectatorSegmentStart=0,spectatorStage=0;
bool spectatorMatchActive=false,spectatorEndSent=false;
std::array<ControlCounts,2> counts;
std::array<i32,2> cancel{};
std::array<u32,64> status{};
std::array<u32,32> calibration{};
u32 seed=0,frame=0,restarts=0,first=0,other=0,firstCards=0,otherCards=0,difficulty=0;
u32 completedMatches=0;
constexpr u32 unsetFrame=Netplay::INVALID_FRAME;
std::array<u32,5> matchReport{unsetFrame,0,0}; // Start, confirmed frame count, winner + 1.
u32 savedReplays=0,spectatorRound=0,spectatorCurrentMatch=0;
std::vector<std::array<u32,3>> spectatorMarks;
bool inGameSelection=false;
bool enabled=false,spectator=false,restartPending=false,finishing=false,finished=false,saved=false;
bool timingSent=false,timingReceived=false,spectatorStopped=false;
bool connectionEnded=false;

std::string failure;
std::vector<u8> timingBytes;
std::deque<std::vector<u8>> spectatorOutput;
u64 finishAt=0,lastCaptureAt=0;
std::array<u32,8> confirmedActors{};u32 confirmedReplayFrame=0;
u32 confirmedCheckpoint=Netplay::INVALID_FRAME,confirmedDigest=0;
u32 digest=0,rollbackCount=0,resimulated=0,resimTarget=0;
struct History {
 u32 frame,digestBefore,digestAfter;std::array<ControlCounts,2> counts;std::array<i32,2> cancel;
 std::unique_ptr<RollbackState> state;std::vector<Application::RollbackSound> sounds;
 u32 replayFrame=0;std::array<u32,8> actors{};
 bool startsMatch=false,startsSpectator=false,endsSpectator=false,restarted=false;
 std::vector<u8> initializer;
};
std::deque<History> history;
th075::multiplayer::RollbackAudio<Application::RollbackSound> rollbackAudio;
void play_sound(const Application::RollbackSound& sound){if(sound.character)app->audio.character_sound(sound.side,sound.id);else app->audio.sound(sound.id);}
void stop_sound(const Application::RollbackSound& sound){app->audio.stop_sound(sound.character?u8(sound.side+1):0,sound.id);}

void put(std::vector<u8>& b,u64 v,unsigned n){for(unsigned i=0;i<n;++i)b.push_back(u8(v>>(i*8)));}
bool fail(const char* text){failure=text;if(app)app->error=failure;return false;}
bool save_match_replay(){
    if(spectator||saved||!app->battle||!app->has_multiplayer_recording())return true;
    if(!app->save_multiplayer_replay())return false;
    saved=true;++savedReplays;
    return true;
}
template<class Codec> bool match_choices(Codec& codec,GameSelection& selected,SelectionSettings& settings){
 return codec.Values(selected.mode,selected.activePlayer,selected.background,selected.difficulty)&&
  codec.Array(selected.character)&&codec.Array(selected.firstSpell)&&codec.Array(selected.secondSpell)&&
  codec.Array(selected.alternatePalette)&&codec.Array(settings.handicap)&&codec.Array(settings.easyCommands);
}
std::vector<u8> match_initializer(){
 Netplay::SpectatorScalars::Writer out;
 out.Values(frame,app->frame,app->now,app->scene_started_at(),restarts,completedMatches,app->multiplayer_load_seed());
 match_choices(out,app->selection,app->playerSettings);
 for(unsigned side=0;side<2;++side)out.Values(counts[side].horizontal,counts[side].vertical,cancel[side]),out.Array(counts[side].buttons);
 return out.Good()?out.Bytes():std::vector<u8>{};
}
bool restore_match(const Netplay::SpectatorStageEvent& event){
 if(event.schema!=1||event.game!='P'||event.sessionId!=contract.sessionId||event.gameplayAbi!=contract.gameplayAbi||event.playerCount!=2)return false;
 Netplay::SpectatorScalars::Reader in(event.state);
 u32 source,appFrame,now,sceneStart,restartCount,completed,loadSeed;GameSelection selected;SelectionSettings settings;
 std::array<ControlCounts,2> initialCounts{};std::array<i32,2> initialCancel{};
 if(!in.Values(source,appFrame,now,sceneStart,restartCount,completed,loadSeed)||!match_choices(in,selected,settings))return false;
 for(unsigned side=0;side<2;++side)if(!in.Values(initialCounts[side].horizontal,initialCounts[side].vertical,initialCancel[side])||!in.Array(initialCounts[side].buttons))return false;
 if(!in.Done()||selected.mode!=GameMode::VersusCpu||selected.activePlayer>1||selected.difficulty>3)return false;
 for(unsigned side=0;side<2;++side)if(selected.character[side]>10||selected.firstSpell[side]>2||selected.secondSpell[side]>2||selected.alternatePalette[side]>1||settings.handicap[side]>4||settings.easyCommands[side]>1)return false;
 BackgroundKind background;if(!choose_background(selected.background,true,background))return false;
 app->spectatorReplica=true;app->selection=selected;app->playerSettings=settings;
 if(!app->start_multiplayer_battle(loadSeed))return false;
 app->restore_multiplayer_clock(appFrame,now,sceneStart);
 counts=initialCounts;cancel=initialCancel;restarts=restartCount;completedMatches=completed;
 spectatorRound=0;spectatorCurrentMatch=event.stage;
 spectatorSourceStart=source;spectatorSegmentStart=event.frame;frame=source;
 digest=0;finished=finishing=false;return true;
}
u32 world_digest(){
    u32 hash=2166136261u;
    const auto word=[&](u32 v){for(unsigned i=0;i<4;++i){hash^=u8(v>>(i*8));hash*=16777619u;}};
    const auto number=[&](float v){u32 b;std::memcpy(&b,&v,4);word(b);};
    word(frame);word(restarts);
    if(inGameSelection){
        const auto& selected=app->selection;
        word(completedMatches);word(app->current_scene());word(selected.background);
        for(unsigned side=0;side<2;++side){
            word(selected.character[side]);word(selected.firstSpell[side]);word(selected.secondSpell[side]);
            word(selected.alternatePalette[side]);word(app->playerSettings.handicap[side]);word(app->playerSettings.easyCommands[side]);
        }
    }
    if(!app->battle)return hash;
    auto& b=app->battle->simulation;
    number(b.story.camera.x);number(b.story.camera.y);number(b.story.camera.span);
    word(b.replay.random.state);word(unsigned(b.rules.phase));word(b.rules.countdown);
    word(app->battle->progress.paused);word(app->battle->progress.pauseChoice);word(app->battle->progress.pauseFade);word(app->battle->timing.replayFrame);
    for(unsigned side=0;side<2;++side){
        auto& a=b.characters[side]->actor;
        number(a.motion.x);number(a.motion.y);number(a.motion.velocityX);number(a.motion.velocityY);
        word(a.motion.facing);word(a.animation.cursor.action);word(a.animation.cursor.index);word(a.animation.cursor.elapsed);
        word(a.combat.health);word(a.combat.spellPhase);word(a.combat.spellCharge);word(a.combat.freeze);word(a.score);
        word(a.controls.current.held());for(const auto v:a.controls.history.frames)word(v);
        for(u8 layer=0;layer<4;++layer){word(b.objects[side].size(layer));for(u32 n=0;n<b.objects[side].size(layer);++n){
            auto& o=b.objects[side].get(layer,n);word(o.animation.cursor.action);word(o.animation.cursor.index);word(o.animation.cursor.elapsed);
            number(o.motion.x);number(o.motion.y);number(o.motion.velocityX);number(o.motion.velocityY);word(o.alive);word(o.hits);
        }}
    }
    for(u8 layer=0;layer<2;++layer){word(b.effects.size(layer));for(u32 n=0;n<b.effects.size(layer);++n){
        auto& e=b.effects.get(layer,n);word(e.cursor.action);word(e.cursor.index);word(e.cursor.elapsed);word(e.age);
        number(e.motion.x);number(e.motion.y);number(e.scale[0]);number(e.scale[1]);word(e.alpha);word(e.alive);
    }}
    return hash;
}
void remember_state(){
    status.fill(0);status[0]=1;status[1]=finished?5:!failure.empty()?7:connectionEnded||transport.Disconnected()?4:
        spectator?(timingReceived?3:1):session&&session->Ready()?3:1;
    status[2]=frame;status[3]=session?session->Confirmed():frame;status[4]=spectator;
    status[5]=contract.localPlayer;status[6]=session?session->Delay():timingBytes.size()==40?timingBytes[6]:0;
    status[7]=digest;status[8]=restarts;
    status[48]=rollbackCount;status[49]=resimulated;status[50]=u32(history.size());status[51]=session?session->PredictionLimit():0;status[52]=session?session->Mode():timingBytes.size()==40?timingBytes[5]:1;status[53]=confirmedCheckpoint;status[54]=confirmedDigest;status[55]=confirmedReplayFrame;std::copy(confirmedActors.begin(),confirmedActors.end(),status.begin()+56);
    if(app&&app->battle){auto& b=*app->battle;status[9]=unsigned(b.simulation.rules.phase);status[10]=b.progress.paused;
        status[11]=b.simulation.replay.random.state;status[12]=b.timing.replayFrame;status[13]=u32(b.progress.pauseChoice);status[14]=b.progress.pauseFade;status[15]=finishing;
        for(unsigned side=0;side<2;++side){auto& a=b.simulation.characters[side]->actor;auto at=16+side*16;
            std::memcpy(&status[at],&a.motion.x,4);std::memcpy(&status[at+1],&a.motion.y,4);
            status[at+2]=u32(a.combat.health);status[at+3]=u32(a.animation.cursor.action);status[at+4]=a.controls.current.held();
            status[at+5]=b.simulation.objects[side].size(0)+b.simulation.objects[side].size(1);status[at+6]=a.score;
        }
    }
}
void stop_spectators(){spectatorStopped=true;spectatorOutput.clear();transport.StopSpectators();}
void publish_timing(){
    if(timingSent||spectator||contract.localPlayer||!session||!session->Ready())return;
    const auto& s=session->Startup();const auto& a=s.ReportFor(0);const auto& b=s.ReportFor(1);
    timingBytes={'E','P','T','M',1,u8(session->Mode()),u8(session->Delay()),u8(session->PredictionLimit())};
    put(timingBytes,s.Selected().fullDelay,4);put(timingBytes,seed,4);put(timingBytes,contract.sessionId,8);
    put(timingBytes,std::max(a.p95Us,b.p95Us),4);put(timingBytes,a.lost+b.lost,4);
    put(timingBytes,EM_ASM_INT({return !!Module.eaglerOptions?.netplayInputDelayAuto;}),4);
    put(timingBytes,std::min(a.received,b.received),4);
    timingSent=true;
    transport.BeginSpectatorSession(contract.sessionId,seed);
    if(!spectatorPublisher.Reset('P',2,contract.sessionId,contract.gameplayAbi))stop_spectators();
}
void upload(){
    if(spectator||contract.localPlayer||spectatorStopped)return;
    if(transport.SpectatorState()<0){stop_spectators();return;}
    // The upload lane is optional: it can never stop either player's world.
    for(unsigned n=0;n<32&&!spectatorOutput.empty();++n){const auto& bytes=spectatorOutput.front();
        if(!transport.SendSpectator(bytes.data(),bytes.size()))break;
        spectatorOutput.pop_front();
    }
    if(spectatorOutput.size()>4096)stop_spectators();
    if(finishing&&!spectatorStopped&&!spectatorEndSent&&spectatorOutput.empty()){
        spectatorEndSent=spectatorPublisher.Finish(spectatorFrame,[&](const auto& bytes){return transport.SendSpectator(bytes.data(),bytes.size());});
    }
}
bool receive_spectator(){
 std::vector<u8> bytes;
 for(unsigned n=0;n<256&&transport.Poll(&bytes);++n){
  Netplay::SpectatorStageEvent event;
  if(Netplay::DecodeSpectatorStageEvent(bytes.data(),bytes.size(),&event)){
   if(event.game!='P'||event.sessionId!=contract.sessionId||event.gameplayAbi!=contract.gameplayAbi||event.playerCount!=2||!spectatorPlayback.Receive(event))return fail("Invalid TH075 spectator match boundary");
   timingReceived=true;
   if(event.kind==Netplay::SpectatorEventKind::Checkpoint){
    if(spectatorMarks.size()==512)spectatorMarks.erase(spectatorMarks.begin());
    spectatorMarks.push_back({event.frame,0,event.stage});
   }
  }else{
   Netplay::SpectatorFramePacket packet;
   if(!Netplay::DecodeSpectatorFramePacket(bytes.data(),bytes.size(),&packet)||
    !th075::multiplayer::DelaySession::Valid(packet.inputs[0])||!th075::multiplayer::DelaySession::Valid(packet.inputs[1])||
    ((packet.inputs[0].buttons|packet.inputs[1].buttons)&1024)||!spectatorPlayback.Receive(packet))return fail("Invalid TH075 spectator confirmed input");
  }
 }
 return true;
}
bool play(const std::array<Netplay::FrameInput,Netplay::MAX_PLAYERS>& inputs){
    BattleSystemInput input;
    for(unsigned side=0;side<2;++side){const auto bits=inputs[side].buttons;counts[side].from_held(u8(bits));input.players[side]=counts[side];
        if(bits&256)input.keys[1]=128;cancel[side]=(bits&512)?increment_wrapped(cancel[side],1):0;input.cancel[side]=cancel[side];
    }
    if(((inputs[0].buttons|inputs[1].buttons)&1024)&&app->battle){
        if(!save_match_replay())return false;
        ++restarts;counts={};cancel={};
        const u32 restartSeed=seed+restarts*0x9e3779b9u+completedMatches;
        if(!app->start_multiplayer_battle(restartSeed))return false;
    }else if(!app->tick(input,u32(u64(frame)*1000/60)))return false;
    // Hash only at the actual comparison cadence, including on mobile CPUs.
    if(frame%60==0)digest=world_digest();return true;
}
}
bool advance_spectator(double started,unsigned budget);
bool active(){return enabled;}
void set_battle_load_deadline(unsigned timeoutMs){
    EM_ASM({
        const deadline=$0 ? performance.now()+$0 : 0;
        Module.th075BattleLoadDeadline=deadline;
        // An async Wasm asset read pauses input traffic, even with healthy ICE.
        if(globalThis.__eaglerPeerTransport)globalThis.__eaglerPeerTransport.inputStallResumeAt=deadline;
    },timeoutMs);
}
bool pump(double us){
    if(!enabled)return true;
    // A peer can close just before our post-fence grace expires. A locally
    // confirmed and acknowledged terminal frame is already safe to retire.
    if(finishing&&session&&session->CanFinish()&&transport.Disconnected()){
        finished=true;remember_state();return true;
    }
    if(connectionEnded||(!spectator&&transport.Disconnected())){remember_state();return true;}
    if(spectator){
        if(!receive_spectator())return false;
        // Drain an already received terminal backlog; an exhausted broken
        // spectator stream must fail explicitly instead of freezing forever.
        if((transport.Failed()||transport.Disconnected())&&spectatorPlayback.History().Waiting())finished=true;
        if((transport.Failed()||transport.Disconnected())&&spectatorPlayback.Position()>=spectatorPlayback.History().Received()&&!finished&&!spectatorPlayback.History().Ended())
            return fail(transport.LastError().empty()?"TH075 spectator stream disconnected":transport.LastError().c_str());
    }
    else{
        if(!session->Pump(u64(us))){
            if(session->ConnectionEnded()){connectionEnded=true;EM_ASM({globalThis.__eaglerPeerTransport?.fail?.('TH075 peer connection ended');});remember_state();return true;}
            return fail(session->Error());
        }
        publish_timing();upload();
        if(finishing){session->FlushFinish(u64(us));if(session->CanFinish()){
            if(!finishAt)finishAt=u64(us)+1'000'000;
            if(u64(us)>=finishAt)finished=true;
        }}
    }
    remember_state();return true;
}
double pace(double ms){return session?session->Pace(ms):ms;}
// Only reconciled, contiguous inputs may publish hashes, sounds or spectator frames.
bool retire(){
    while(!history.empty()){
        auto& h=history.front();std::array<Netplay::FrameInput,Netplay::MAX_PLAYERS> inputs;
        if(!session->ConfirmedInputs(h.frame,&inputs))break;
        if(!session->VerifyAt(h.frame,h.digestAfter))return fail(session->Error());
        if(h.frame%60==0){confirmedCheckpoint=h.frame;confirmedDigest=h.digestAfter;}
        confirmedReplayFrame=h.replayFrame;confirmedActors=h.actors;
        rollbackAudio.Confirm(h.frame);
        if(!contract.localPlayer&&!spectatorStopped){
            const auto send=[&](const auto& bytes){if(spectatorOutput.size()>=4096)return false;spectatorOutput.push_back(bytes);return true;};
            if(h.restarted&&spectatorMatchActive){
                if(!spectatorPublisher.FinishSegment(send))stop_spectators();
                spectatorMatchActive=false;
            }
            if(h.startsSpectator){++spectatorStage;spectatorMatchActive=true;}
            if(spectatorMatchActive){
                Netplay::SpectatorStagePublisher::Frame row;row.frame=spectatorFrame;row.stage=spectatorStage;
                row.inputs=inputs;row.hasInputs=true;
                if(h.startsSpectator){row.schema=1;row.initializer=std::move(h.initializer);}
                if(!spectatorPublisher.Record(std::move(row))||!spectatorPublisher.Publish(spectatorFrame,spectatorFrame,
                    [](u32,auto&){return false;},send))stop_spectators();
                ++spectatorFrame;
                if(h.endsSpectator){if(!spectatorPublisher.FinishSegment(send))stop_spectators();spectatorMatchActive=false;}
            }
        }
        if(h.startsMatch){
            matchReport={h.frame+1,0,0,app->selection.character[0],app->selection.character[1]};saved=false;
        }
        if(matchReport[0]!=unsetFrame&&!matchReport[2])matchReport[1]=h.frame+1-matchReport[0];
        history.pop_front();
    }
    return true;
}
bool advance_one(double us,bool resimulation,bool drawForward,bool& advanced){
    advanced=false;
    std::array<Netplay::FrameInput,Netplay::MAX_PLAYERS> inputs{};Netplay::FrameDecision decision;
    bool speculative=false;
    if(!session->Ready())return true;
    if(session->NeedsCapture())return fail("TH075 simulation attempted uncaptured physical input");
    decision=session->Prepare();if(!decision.canAdvance)return true;inputs=decision.inputs;
    speculative=!session->InputConfirmed(frame);
    if(speculative&&(!app->rollback_predictable()||((inputs[0].buttons|inputs[1].buttons)&0x700)))return true;
    History h{frame,digest,digest,counts,cancel,nullptr,{}};
    if(speculative){h.state=app->capture_rollback();if(!h.state)return fail("TH075 rollback capture unavailable");}
    app->rollbackSounds.clear();app->collectRollbackSound=session->Rollback();
    // Keep the render-side battle state advancing on catch-up ticks without
    // issuing GPU commands for frames the browser cannot present. Confirmed
    // lifecycle actions still need the framebuffer for transitions.
    const bool skipDraw=!drawForward&&session->Rollback()&&
        app->rollback_predictable()&&!((inputs[0].buttons|inputs[1].buttons)&0x700);
    app->rollbackResimulating=resimulation;app->graphics.suppress(resimulation||skipDraw);
    const bool wasBattle=app->current_scene()==0&&app->battle;
    const auto beforePhase=wasBattle?app->battle->simulation.rules.phase:BattlePhase::Intro;
    const bool restarted=wasBattle&&((inputs[0].buttons|inputs[1].buttons)&1024);
    const u32 beforeReplay=wasBattle?app->battle->timing.replayFrame:0;
    if(wasBattle&&!beforeReplay&&!restarted)h.initializer=match_initializer();
    h.restarted=restarted;
    const bool played=play(inputs);
    app->graphics.suppress(false);app->rollbackResimulating=false;app->collectRollbackSound=false;
    if(!played)return false;
    if(speculative&&!app->rollback_predictable()){
        // A predicted hit may end a round. Restore before committing that edge;
        // it is replayed exactly once when all preceding input is confirmed.
        if(!app->restore_rollback(*h.state))return fail("TH075 lifecycle restore failed");
        counts=h.counts;cancel=h.cancel;digest=h.digestBefore;app->rollbackSounds.clear();return true;
    }
    {
        h.digestAfter=digest;
        if(app->battle){
            const auto phase=app->battle->simulation.rules.phase;
            h.startsMatch=inGameSelection&&app->current_scene()==0&&(!wasBattle||restarted);
            h.replayFrame=app->battle->timing.replayFrame;
            h.startsSpectator=wasBattle&&!restarted&&!beforeReplay&&h.replayFrame>0;

            if(!h.startsSpectator)h.initializer.clear();
            for(unsigned side=0;side<2;++side){const auto& a=app->battle->simulation.characters[side]->actor;std::memcpy(&h.actors[side*4],&a.motion.x,4);std::memcpy(&h.actors[side*4+1],&a.motion.y,4);h.actors[side*4+2]=u32(a.combat.health);h.actors[side*4+3]=u32(a.animation.cursor.action);}
        }
        h.endsSpectator=wasBattle&&(app->multiplayer_complete()||(app->battle&&beforePhase!=BattlePhase::VictoryText&&app->battle->simulation.rules.phase==BattlePhase::VictoryText));
        h.sounds=std::move(app->rollbackSounds);history.push_back(std::move(h));
        if(session->Rollback())rollbackAudio.Submit(frame,history.back().sounds,play_sound);
        if(!session->Complete(decision))return fail(session->Error());
        if(inGameSelection){
            if(app->battle_load_pending()&&!session->LoadingBattle()){
                session->BeginBattleLoad(u64(emscripten_get_now()*1000));
                set_battle_load_deadline(th075::multiplayer::DelaySession::BattleLoadTimeoutMs);
            }else if(session->LoadingBattle()&&!app->battle_load_pending()){
                session->BattleLoaded();
            }
        }
    }
    ++frame;advanced=true;if(resimulation)++resimulated;
    if(!retire())return false;
    if(inGameSelection&&matchReport[0]!=unsetFrame&&!matchReport[2]&&app->battle&&
        app->battle->simulation.rules.phase==BattlePhase::VictoryText&&history.empty()){
        if(!save_match_replay())return false;
        matchReport[2]=app->battle->simulation.rules.winner+1;
    }
    if(app->battle&&app->multiplayer_complete()){
        if(!history.empty())return fail("TH075 terminal frame is not confirmed");
        if(inGameSelection){
            if(!save_match_replay())return false;
            matchReport[0]=unsetFrame;
            ++completedMatches;
            return app->prepare_multiplayer_selection(seed+completedMatches,u8(difficulty));
        }
        finishing=true;
        if(!save_match_replay())return false;
    }
    return true;
}
bool step(double us,bool drawForward,bool& forwardAdvanced){
    forwardAdvanced=false;
    if(spectator){
        const double started=emscripten_get_now();
        const auto before=spectatorPlayback.Position();
        if(!advance_spectator(started,1))return false;
        forwardAdvanced=spectatorPlayback.Position()!=before;return true;
    }
    if(!enabled||finished||finishing||connectionEnded||(!spectator&&transport.Disconnected()))return true;
    // Hold the first post-load frame until the same confirmed transition
    // has loaded on both peers. Spectators follow the published input stream.
    if(!spectator&&session->LoadingBattle()&&!app->battle_load_pending()){
        if(!session->ReleaseBattleLoad())return true;
        set_battle_load_deadline(0);
    }
    // Send the current physical sample before historical work. Reconciliation
    // must never postpone the peer's fresh input behind our snapshot/replay cost.
    if(!spectator){
        // Selection and dialogue require confirmed input. Keep capturing on the
        // input clock while the simulation waits on the remote frame, otherwise
        // both sides take a network round trip for every menu/dialogue tick.
        const bool confirmationOnly=session->Rollback()&&!app->rollback_predictable();
        const unsigned lead=confirmationOnly&&u64(us)>=lastCaptureAt+15'500
            ? std::min(24u,session->Startup().Selected().fullDelay*2u+2u) : 0;
        if(session->NeedsCapture(lead)){
            const auto raw=th075::sdl::sample();u16 bits=raw.players[0].held();if(raw.keys[1])bits|=256;if(raw.cancel[0])bits|=512;if(restartPending){bits|=1024;restartPending=false;}
            if(!session->Capture(bits,u64(us),lead))return fail(session->Error());
            lastCaptureAt=u64(us);
        }
    }
#ifdef EAGLER_WEB_ROOM_HUD
    const unsigned depth=session->HasRollbackRequest()&&frame>session->RollbackFrame()?frame-session->RollbackFrame():0;
    eagler::overlay::SetRoomMatchStats(eagler::overlay::MatchStats{depth,session->PredictionLimit(),session->Delay(),{}});
#endif
    if(!spectator&&session->HasRollbackRequest()){
        const auto first=session->RollbackFrame();auto at=std::find_if(history.begin(),history.end(),[&](const auto& h){return h.frame==first;});
        if(at==history.end()||!at->state)return fail("TH075 rollback snapshot expired");
        if(!app->restore_rollback(*at->state)||!session->Rewind(first))return fail("TH075 rollback restore failed");
        resimTarget=std::max(resimTarget,frame);frame=first;counts=at->counts;cancel=at->cancel;digest=at->digestBefore;
        rollbackAudio.Begin(first);history.erase(at,history.end());++rollbackCount;
    }
    if(!retire())return false;
    const double reconcileStarted=emscripten_get_now();
    for(unsigned n=0;n<9&&frame<resimTarget;++n){
        // A slow endpoint must yield to browser input/network/audio between
        // historical ticks. Keep the target and snapshots for the next callback.
        if(n&&emscripten_get_now()-reconcileStarted>=4.)break;
        bool advanced;if(!advance_one(us,true,false,advanced))return false;
        if(!advanced){remember_state();return true;}
    }
    if(frame<resimTarget){remember_state();return true;}
    rollbackAudio.Finish(stop_sound);
    if(!advance_one(us,false,drawForward,forwardAdvanced))return false;
    remember_state();return true;
}

bool spectator_fast_forward(){return spectator&&spectatorPlayback.FastForwarding();}

bool advance_spectator(double started,unsigned budget){
 const bool reconstructing=spectatorPlayback.FastForwarding()||!spectatorPlayback.Initialized();
 if(!spectatorPlayback.Step(restore_match,[&](const Netplay::SpectatorFramePacket& packet,bool seeking){
    frame=spectatorSourceStart+packet.frame-spectatorSegmentStart;
    app->collectRollbackSound=seeking;app->graphics.suppress(seeking);
    const auto before=app->battle->simulation.rules.phase;
    const bool ok=play(packet.inputs);app->graphics.suppress(false);app->collectRollbackSound=false;app->rollbackSounds.clear();
    if(ok&&app->battle->simulation.rules.phase==BattlePhase::Active&&(before==BattlePhase::Intro||before==BattlePhase::RoundRecovery)){
        const auto mark=std::array<u32,3>{packet.frame+1,++spectatorRound,spectatorCurrentMatch};
        const auto at=std::lower_bound(spectatorMarks.begin(),spectatorMarks.end(),mark,[](const auto& a,const auto& b){return a[0]<b[0];});
        if(at==spectatorMarks.end()||(*at)[0]!=mark[0])spectatorMarks.insert(at,mark);
        if(spectatorMarks.size()>512)spectatorMarks.erase(spectatorMarks.begin());
    }
    if(frame%60==0){confirmedCheckpoint=frame;confirmedDigest=digest;}
    if(app->battle){confirmedReplayFrame=app->battle->timing.replayFrame;for(unsigned side=0;side<2;++side){const auto& actor=app->battle->simulation.characters[side]->actor;std::memcpy(&confirmedActors[side*4],&actor.motion.x,4);std::memcpy(&confirmedActors[side*4+1],&actor.motion.y,4);confirmedActors[side*4+2]=u32(actor.combat.health);confirmedActors[side*4+3]=u32(actor.animation.cursor.action);}}
    ++frame;return ok;
 },[&]{return emscripten_get_now()-started>=6.;},budget))return fail("TH075 spectator match reconstruction failed");
 if(reconstructing&&!spectatorPlayback.FastForwarding()&&spectatorPlayback.Initialized()){
    const auto state=app->capture_rollback();
    if(!state)return fail("TH075 spectator presentation unavailable");
    app->render_scene();app->present_scene();
    if(!app->restore_rollback(*state))return fail("TH075 spectator presentation restore failed");
 }
 spectatorPlayback.DiscardPlayedMatches();
 remember_state();return true;
}
bool advance_spectator(double started){return advance_spectator(started,24);}

void update_spectator_audio(){
 if(!spectator)return;
 const bool mute=spectatorPlayback.Paused()||spectatorPlayback.FastForwarding();
 if(bool(app->audio.statistics()[3])!=mute)app->audio.suspend(mute);
}
void render(){} // A missing peer frame must not re-run BattleScene::render's camera update.
}
extern "C" {
EMSCRIPTEN_KEEPALIVE int th075_mp_prepare(unsigned seed,unsigned first,unsigned other,unsigned a,unsigned b,unsigned difficulty){
    if(first>10||other>10||a>8||b>8||difficulty>3||!th075::sdl::app)return 0;
    auto& app=*th075::sdl::app;if(!app.prepare_multiplayer(seed,th075::u8(first),th075::u8(other),th075::u8(a),th075::u8(b),th075::u8(difficulty)))return 0;
    app.render_battle(*app.battle,true);app.present_battle();app.graphics.renderer.commit();return 1;
}
EMSCRIPTEN_KEEPALIVE int th075_mp_prepare_selection(unsigned seed,unsigned difficulty){
    if(difficulty>3||!th075::sdl::app)return 0;
    auto& app=*th075::sdl::app;
    if(!app.prepare_multiplayer_selection(seed,th075::u8(difficulty)))return 0;
    app.render_scene();app.present_scene();app.graphics.renderer.commit();return 1;
}
EMSCRIPTEN_KEEPALIVE int th075_mp_begin(const char* url,const char* spectatorId,unsigned side,unsigned low,unsigned high,unsigned abi,unsigned seed,unsigned first,unsigned other,unsigned a,unsigned b,unsigned difficulty,unsigned delay,unsigned automatic){
    using namespace th075::sdl::multiplayer;
    const auto mode=unsigned(EM_ASM_INT({return Module.eaglerOptions?.netplayAdonisMode??1;}));
    const auto limit=unsigned(EM_ASM_INT({return Module.eaglerOptions?.netplayPredictionLimit??0;}));
    if(mode>1||(mode==0&&(limit<1||limit>8||automatic||delay))||(mode==1&&limit))return 0;
    if(enabled||!abi||first>10||other>10||a>8||b>8||difficulty>3||delay>9||automatic>1||side>2)return 0;
    contract={};contract.sessionId=std::uint64_t(low)|(std::uint64_t(high)<<32);contract.seed=seed;contract.gameplayAbi=abi;contract.gameId=75;contract.playerCount=2;contract.localPlayer=th075::u8(side==2?0:side);
    if(!contract.sessionId)return 0;
    spectator=side==2;
    if(!(spectator?transport.ConnectSpectator(url,spectatorId,2,true):transport.Connect(url,th075::u8(side),2,true)))return 0;
    th075::sdl::multiplayer::seed=seed;th075::sdl::multiplayer::first=first;th075::sdl::multiplayer::other=other;
    firstCards=a;otherCards=b;th075::sdl::multiplayer::difficulty=difficulty;
    inGameSelection=EM_ASM_INT({return Module.eaglerOptions?.netplayInGameSelection===true;});
    frame=restarts=digest=completedMatches=rollbackCount=resimulated=resimTarget=0;history.clear();rollbackAudio.Reset();confirmedCheckpoint=Netplay::INVALID_FRAME;confirmedDigest=confirmedReplayFrame=0;confirmedActors={};finishAt=lastCaptureAt=0;enabled=true;restartPending=finishing=finished=saved=timingSent=timingReceived=spectatorStopped=connectionEnded=false;
    failure.clear();counts={};cancel={};spectatorPlayback.Clear();spectatorOutput.clear();timingBytes.clear();
    matchReport={unsetFrame,0,0};savedReplays=spectatorRound=spectatorCurrentMatch=0;spectatorMarks.clear();
    spectatorFrame=spectatorSourceStart=spectatorSegmentStart=spectatorStage=0;spectatorMatchActive=spectatorEndSent=false;
    if(th075::sdl::app)th075::sdl::app->spectatorReplica=spectator;
    if(!spectator){session=std::make_unique<th075::multiplayer::DelaySession>(transport);if(!session->Begin(contract,std::uint64_t(emscripten_get_now()*1000),automatic?Netplay::AdonisStartup::Automatic:delay,mode,limit))return 0;}
    remember_state();return 1;
}
#if TH075_DEVELOPMENT_HARNESS
// Diagnostic-only restore equivalence gate. It never enters published Wasm.
EMSCRIPTEN_KEEPALIVE int th075_probe_rollback(unsigned span){
 using namespace th075::sdl::multiplayer;using namespace th075;using namespace th075::sdl;
 const unsigned phase=span>>8;span&=255;
 if(enabled||!app||!app->battle||span<1||span>16||phase>3)return 0;
 counts={};cancel={};frame=0;restarts=0;digest=0;app->collectRollbackSound=true;app->graphics.suppress(true);
 const auto run=[&](unsigned ticks,unsigned variant,std::vector<u32>* trace,bool draw=false){app->graphics.suppress(!draw);for(unsigned n=0;n<ticks;++n){
  std::array<Netplay::FrameInput,Netplay::MAX_PLAYERS> inputs{};
  for(unsigned side=0;side<2;++side){const auto t=frame+variant*7+side*13;inputs[side].buttons=u16(((t/19)%2?1:2)|((t%11<3)?(16u<<((t/11)%4)):0));}
  if(!play(inputs))return false;
  if(trace)trace->push_back(world_digest());++frame;
 }return true;};
 if(!run(phase==1?45:360,0,nullptr))return 0;
 if(phase==2){app->battle->simulation.rules.phase=BattlePhase::RoundKnockout;app->battle->simulation.rules.countdown=15;}
 if(phase==3){app->battle->simulation.rules.phase=BattlePhase::RoundRecovery;app->battle->simulation.rules.countdown=155;}
 auto checkpoint=app->capture_rollback();const auto initialCounts=counts;const auto initialCancel=cancel;const auto initialFrame=frame;
 std::vector<u32> expected,actual;
 if(!run(span,0,&expected,true))return 0;
 const ReplayRound expectedRecord=*app->battle->simulation.replay.round;
 const auto reset=[&]{if(!app->restore_rollback(*checkpoint))return false;counts=initialCounts;cancel=initialCancel;frame=initialFrame;return true;};
 if(!reset()||!run(span,1,nullptr)||!reset()||!run(span,0,&actual))return 0;
 const auto& record=*app->battle->simulation.replay.round;
 const bool same=expected==actual&&expectedRecord.playerInputs==record.playerInputs&&expectedRecord.randomValues==record.randomValues&&expectedRecord.auxiliaryInputs==record.auxiliaryInputs&&expectedRecord.events==record.events;
 app->collectRollbackSound=false;app->rollbackSounds.clear();app->graphics.suppress(false);
 return same?1:0;
}
#endif

EMSCRIPTEN_KEEPALIVE int th075_mp_poll(double nowUs){return th075::sdl::multiplayer::pump(nowUs);}
EMSCRIPTEN_KEEPALIVE const unsigned* th075_mp_status(){th075::sdl::multiplayer::remember_state();return th075::sdl::multiplayer::status.data();}
EMSCRIPTEN_KEEPALIVE unsigned th075_mp_completed_matches(){return th075::sdl::multiplayer::completedMatches;}
EMSCRIPTEN_KEEPALIVE const char* th075_mp_saved_replay_path(){return th075::sdl::app?th075::sdl::app->saved_replay_path().c_str():"";}
EMSCRIPTEN_KEEPALIVE unsigned th075_mp_saved_replays(){return th075::sdl::multiplayer::savedReplays;}
EMSCRIPTEN_KEEPALIVE const unsigned* th075_mp_match_report(){return th075::sdl::multiplayer::matchReport.data();}
EMSCRIPTEN_KEEPALIVE const void* th075_mp_playback_marks(){return th075::sdl::multiplayer::spectatorMarks.data();}
EMSCRIPTEN_KEEPALIVE const unsigned char* th075_mp_timing(){using namespace th075::sdl::multiplayer;return timingBytes.size()==40?timingBytes.data():nullptr;}
EMSCRIPTEN_KEEPALIVE const unsigned* th075_mp_playback_state(){
    using namespace th075::sdl::multiplayer;
    static unsigned report[10];
    if(!enabled||!spectator||!timingReceived)return nullptr;
    const auto& segments=spectatorPlayback.History().Segments();
    report[0]=segments.empty()?0:segments.front().checkpoint.frame;report[1]=spectatorPlayback.Position();report[2]=spectatorPlayback.History().Received();
    report[3]=spectatorPlayback.Seeking()?spectatorPlayback.Target():spectatorPlayback.Following()?spectatorPlayback.Edge():spectatorPlayback.Position();
    report[4]=spectatorPlayback.Paused();report[5]=spectatorPlayback.Seeking();
    report[6]=unsigned(spectatorPlayback.Following())|(unsigned(spectatorPlayback.History().Ended()||spectatorPlayback.History().Waiting())<<1);
    report[7]=unsigned(spectatorMarks.size());report[8]=spectatorMarks.empty()?0:spectatorMarks.back()[0];
    report[9]=spectatorPlayback.Edge();
    return report;
}
EMSCRIPTEN_KEEPALIVE int th075_mp_playback(unsigned action,unsigned target){
    using namespace th075::sdl::multiplayer;
    if(!enabled||!spectator||!timingReceived)return 0;
    using Action=Netplay::SpectatorStagePlayback::Action;
    if(action>3)return 0;
    constexpr Action actions[]{Action::Pause,Action::Play,Action::Seek,Action::Live};
    return spectatorPlayback.Control(actions[action],target);

}
EMSCRIPTEN_KEEPALIVE const unsigned* th075_mp_calibration(){
    using namespace th075::sdl::multiplayer;calibration.fill(0);calibration[0]=1;if(!session)return calibration.data();
    const auto& s=session->Startup();constexpr unsigned phases[]{0,1,3,4,5,6,7,8};calibration[1]=phases[unsigned(s.State())];
    calibration[2]=s.Probes();calibration[3]=s.Replies();calibration[4]=2;calibration[5]=contract.localPlayer;calibration[6]=session->Mode();calibration[10]=0;
    calibration[7]=EM_ASM_INT({return !!Module.eaglerOptions?.netplayInputDelayAuto;});calibration[8]=s.Selected().delay;calibration[9]=s.Selected().fullDelay;
    calibration[11]=seed;for(unsigned player=0;player<2;++player){const auto& p=s.ReportFor(player);const auto at=12+player*6;
        calibration[at]=p.p95Us;calibration[at+1]=p.received;calibration[at+2]=p.lost;calibration[at+3]=p.minUs;calibration[at+4]=p.maxUs;calibration[at+5]=p.meanUs;}
    calibration[30]=s.Attempt()|(unsigned(s.Reason())<<8);calibration[31]=s.NextWakeUs();return calibration.data();
}
EMSCRIPTEN_KEEPALIVE void th075_mp_restart(){using namespace th075::sdl::multiplayer;if(enabled&&!spectator&&!finished&&!Netplay::RequestRoomRestart())restartPending=true;}
EMSCRIPTEN_KEEPALIVE int th075_mp_save_replay(){using namespace th075::sdl::multiplayer;if(!enabled||spectator||saved||frame==0)return 1;
    if(!retire())return 0;
    if(!history.empty()){const auto& h=history.front();if(!h.state||!th075::sdl::app->restore_rollback(*h.state)||!session->Rewind(h.frame))return 0;frame=h.frame;counts=h.counts;cancel=h.cancel;digest=h.digestBefore;history.clear();}
    return save_match_replay();}
EMSCRIPTEN_KEEPALIVE int th075_mp_replay_viewer(){return th075::sdl::app&&th075::sdl::app->show_replays();}
EMSCRIPTEN_KEEPALIVE void th075_mp_end(){using namespace th075::sdl::multiplayer;enabled=false;set_battle_load_deadline(0);history.clear();session.reset();transport.Close();spectatorPlayback.Clear();spectatorOutput.clear();}
}
#endif
