#include <eagler/wasm/Export.hpp>
#include "ReplayArchive.hpp"
#include "../platform/Application.hpp"
#include <algorithm>

using namespace th10;
extern "C" EAGLER_WASM_EXPORT("multiplayer_spectator_result")
u32 multiplayer_spectator_result(browser::Application* app,const u8* bytes,u32 size){
    multiplayer::ReplayArchive candidate;
    if(!app||!candidate.Load(bytes,size)||!app->state.netplay_runtime.EnterSpectatorResults())return 0;
    const bool completed=candidate.Complete();
    app->state.multiplayer_replay=std::move(candidate);app->engine.rollback_state=nullptr;app->engine.netplay_frame=Netplay::INVALID_FRAME;
    if(app->world&&app->world->actors.session&&app->world->actors.results&&app->world->actors.results->state<6){
        // The observer's result UI starts at the sealed gameplay boundary.
        app->state.pending_screen=app->value.screen;
        app->world->actors.session->replay_mode=0;
        app->world->show_results(completed);
    }
    return 1;
}
extern "C" EAGLER_WASM_EXPORT("multiplayer_replay_validate")
u32 multiplayer_replay_validate(const u8* bytes,u32 size){
    Netplay::InputReplayInfo info;multiplayer::ReplayDescription description;
    return multiplayer::ReplayArchive::Inspect(bytes,size,info,description)?1:0;
}
extern "C" EAGLER_WASM_EXPORT("multiplayer_replay_status")
const u32* multiplayer_replay_status(browser::Application* app){
    static u32 words[13]{};std::fill(words,words+13,0);if(!app)return words;
    const auto& tape=app->state.multiplayer_replay;
    words[0]=1;words[1]=tape.Recording();words[2]=tape.Playing();words[3]=tape.Frames();
    words[4]=tape.Cursor();words[5]=tape.Generation();words[6]=tape.Complete();
    words[7]=app->multiplayer_replay_seek_target;words[8]=app->multiplayer_replay_scope;
    words[9]=app->startup&&app->startup->scores&&app->startup->scores->replay_read_only();
    words[10]=tape.Base();words[11]=app->multiplayer_replay_seeking();
    words[12]=app->multiplayer_replay_seek_stage;return words;
}
