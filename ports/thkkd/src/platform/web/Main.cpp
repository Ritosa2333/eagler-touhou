#include "WebHost.hpp"
#include <cstdlib>
#include <emscripten.h>
#include <filesystem>
#include <fstream>

namespace {
using namespace kaikeidou;
std::unique_ptr<GameState> world;
std::unique_ptr<WebHost> platform;
std::unique_ptr<CombinedGameHost> game;
std::string error;
char replay_path[512]{};
bool high_refresh=false;
template<class F> int checked(F&& f){
#ifdef __EXCEPTIONS
    try{return f();}catch(const std::exception& e){error=e.what();return -1;}catch(const GameStartEntryAccessFault& e){error="State access fault at "+std::to_string(e.address);return -2;}
#else
    return f();
#endif
}
inline int fail(const char* message){error=message;return -1;}
inline int fail(std::string message){error=std::move(message);return -1;}
}
extern "C" {
EMSCRIPTEN_KEEPALIVE const char* thkkd_error(){return error.c_str();}
EMSCRIPTEN_KEEPALIVE void* thkkd_alloc(unsigned bytes){return std::malloc(bytes?bytes:1u);}
EMSCRIPTEN_KEEPALIVE void thkkd_free(void* ptr){std::free(ptr);}
EMSCRIPTEN_KEEPALIVE const RenderFrameHeader* thkkd_render_header(){return &shared_render_queue().header;}
EMSCRIPTEN_KEEPALIVE DirectInputBuffer* thkkd_input_ptr(){return &shared_direct_motion().buf;}
EMSCRIPTEN_KEEPALIVE void thkkd_set_graph_meta(unsigned handle,unsigned tex_id,float w,float h,float u0,float v0,float du,float dv,int has_alpha,int is_video){
    shared_render_queue().set_graph_meta(handle,tex_id,w,h,u0,v0,du,dv,static_cast<std::uint8_t>(has_alpha!=0),static_cast<std::uint8_t>(is_video!=0));
}
EMSCRIPTEN_KEEPALIVE void thkkd_remove_graph_meta(unsigned handle){shared_render_queue().remove_graph_meta(handle);}
EMSCRIPTEN_KEEPALIVE void thkkd_clear_graphs(){shared_render_queue().clear_graphs();}
EMSCRIPTEN_KEEPALIVE void thkkd_set_always_hitbox(int enabled){if(platform)platform->always_hitbox=enabled!=0;}
EMSCRIPTEN_KEEPALIVE int thkkd_unlimited_used(){return shared_direct_motion().buf.unlimited_used;}
EMSCRIPTEN_KEEPALIVE void thkkd_reset_motion(){shared_direct_motion().reset_recording();}
EMSCRIPTEN_KEEPALIVE void thkkd_set_replay_motion(const unsigned* cursors,const double* xs,const double* ys,unsigned count){
    shared_direct_motion().set_replay_motion(cursors,xs,ys,count);
}
EMSCRIPTEN_KEEPALIVE unsigned thkkd_recorded_motion_count(){return static_cast<unsigned>(shared_direct_motion().recorded_entries.size());}
EMSCRIPTEN_KEEPALIVE const ReplayMotionEntry* thkkd_recorded_motion_ptr(){return shared_direct_motion().recorded_entries.data();}
EMSCRIPTEN_KEEPALIVE void thkkd_set_high_refresh(int enabled){high_refresh=enabled!=0;shared_render_queue().header.high_refresh=high_refresh?1u:0u;if(platform)platform->high_refresh=high_refresh;}
EMSCRIPTEN_KEEPALIVE void thkkd_stop(){game.reset();platform.reset();world.reset();shared_render_queue().clear_graphs();shared_render_queue().begin_frame();shared_render_queue().end_frame();shared_direct_motion().reset_recording();}
EMSCRIPTEN_KEEPALIVE int thkkd_start(){return checked([]{
    thkkd_stop();std::filesystem::create_directories("/savesthkkd/replay");
    world=std::make_unique<GameState>();world->prepare_frame(true);
    platform=std::make_unique<WebHost>(*world);
    platform->high_refresh=high_refresh;
    shared_render_queue().header.high_refresh=high_refresh?1u:0u;
    game=std::make_unique<CombinedGameHost>(world->combined_refs(),platform->combined_platform(),true,24,platform->math);
    platform->memory=&game->memory();world->initialize(*game,true);
    auto result=game->begin_application();if(result.kind!=ApplicationStartupKind::entered_outer)return fail("Application startup did not reach menu");return 0;
});}
EMSCRIPTEN_KEEPALIVE int thkkd_step(){return checked([]{
    if(!game)return fail("Game is not running");auto result=game->step();
    if(result.kind==OuterSceneOutcomeKind::exit_requested)return 1;
    if(result.kind!=OuterSceneOutcomeKind::completed)return fail("Unsupported game boundary at "+std::to_string(result.source));return 0;
});}
EMSCRIPTEN_KEEPALIVE unsigned thkkd_word(unsigned address){return game?game->memory().word(address):0;}
EMSCRIPTEN_KEEPALIVE char* thkkd_replay_path(){return replay_path;}
EMSCRIPTEN_KEEPALIVE int thkkd_replay_open(){return checked([]{
    if(!game)return fail("Game is not running");
    if(game->memory().word(0xa8ce58)==0){auto result=game->step();if(result.kind!=OuterSceneOutcomeKind::completed)return fail("Replay bootstrap failed");}
    platform->replay_override=replay_path;
    // 外部播放入口按原录像的练习标志恢复菜单原先提供的 game_mode。
    std::ifstream file(std::string("/savesthkkd/")+replay_path,std::ios::binary);
    file.seekg(-58,std::ios::end);unsigned char mode[4]{};file.read(reinterpret_cast<char*>(mode),4);
    if(!file)return fail("Replay metadata could not be read");
    const unsigned recorded_mode=unsigned(mode[0])|(unsigned(mode[1])<<8)|(unsigned(mode[2])<<16)|(unsigned(mode[3])<<24);
    auto& memory=game->memory();memory.word(0xa7e618,recorded_mode==2?1:0);memory.word(0xb4310c,1);memory.word(0xb43940,0);memory.word(0xa8ce58,99);memory.reconcile();
    auto result=game->step();platform->replay_override.clear();if(result.kind!=OuterSceneOutcomeKind::completed)return fail("Replay initialization failed");return 0;
});}
EMSCRIPTEN_KEEPALIVE int thkkd_restart(){return checked([]{
    if(!game)return 0;auto& memory=game->memory();
    if(memory.word(0xa8ce58)!=100||memory.word(0xa78e2c)!=1)return 0;
    memory.word(0xa87f50,2);memory.word(0xa87f48,2);memory.word(0xa87f4c,0);memory.reconcile();return 1;
});}
}
