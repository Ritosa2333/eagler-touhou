#include "cpp/sdl/Application.cpp"

extern "C" {
// Isolated diagnostic driver. Freeze stops the display callback without an
// in-game pause; tick and draw are separate transactions.
EMSCRIPTEN_KEEPALIVE int presentation_lab_freeze(){
    using namespace th11::sdl;
    loop_start_blocked=true;
    if(!running)return 0;
    running=false;++loop_epoch;previous_frame=-1;cadence.reset();presentation.reset();presentation_gate.reset();
    app.audio.suspend(true);clear_inputs();app.graphics.backend.defer=false;
    return 0;
}
EMSCRIPTEN_KEEPALIVE int presentation_lab_resume(){
    using namespace th11::sdl;
    loop_start_blocked=false;
    if(running)return 0;
    th11_loop_start();
    return running?0:1;
}
EMSCRIPTEN_KEEPALIVE int presentation_lab_tick(){
    using namespace th11::sdl;
    if(running)return -1;
    // The lab studies the high-refresh presentation, so authoritative
    // references use the same continuous-submission rule as live 120 Hz.
    th11::high_refresh::smooth_submission=true;
    return sample_and_tick()?0:1;
}
EMSCRIPTEN_KEEPALIVE int presentation_lab_draw(float alpha,int world){
    using namespace th11::sdl;
    if(running)return -1;
    ++presentation_draws;
    return app.presentation_draw(alpha,true,world!=0)?0:1;
}
// Opens a real stage through the production restart path so a diagnostic
// session has gameplay owners to observe. Diagnostic builds only.
EMSCRIPTEN_KEEPALIVE int presentation_lab_start_stage(unsigned stage,int character,int subtype,int difficulty){
    using namespace th11::sdl;
    if(running)return -1;
    return app.restart(stage,character,subtype,difficulty)?0:1;
}
// Recompute the authoritative digests for every read so a draw-only pass is
// compared against the current state, not a cached post-update snapshot.
extern "C" EAGLER_WASM_EXPORT("audit_state") const th11::u32* audit_state_live(){
    th11::presentation_audit::sample_state(th11::sdl::app.session);
    return th11::presentation_audit::state();
}
EMSCRIPTEN_KEEPALIVE void presentation_lab_fault(unsigned on){th11::presentation_audit::fault(on!=0);}
EMSCRIPTEN_KEEPALIVE int presentation_lab_gate(){using namespace th11::sdl;return presentation_gate.primed?1:0;}
EMSCRIPTEN_KEEPALIVE int presentation_lab_world_frozen(){return interpolation_ready()?0:1;}
// Start an archive demo (0..3) or an explicit replay payload without the title
// menu, so a campaign can cover real stage/boss motion.
// Read-only replay metadata: [count, character, subtype, difficulty,
// stage1..7 numbers, stage1..7 frames].
EMSCRIPTEN_KEEPALIVE const unsigned* presentation_lab_replay_info(const unsigned char* data,unsigned size){
    static unsigned info[20]{};
    th11::Replay replay;
    if(!data||!replay.open(data,size)){info[0]=0;return info;}
    info[0]=replay.stage_count();info[1]=replay.character();info[2]=replay.subtype();info[3]=replay.difficulty();
    for(th11::u32 i=0;i<8;++i){const auto* stage=replay.stage(i);info[4+i]=stage?stage->number:0u;info[12+i]=stage?stage->frames:0u;}
    return info;
}
EMSCRIPTEN_KEEPALIVE int presentation_lab_demo(unsigned index){
    using namespace th11::sdl;
    if(running)return -1;
    if(!app.session.load_demo(index))return 1;
    return app.tick(0)?0:2;
}
EMSCRIPTEN_KEEPALIVE int presentation_lab_replay(const unsigned char* data,unsigned size,unsigned stage){
    using namespace th11::sdl;
    if(running||!data||size<16)return -1;
    if(!app.session.begin_replay(app.resources,data,size,stage,false))return 1;
    return app.tick(0)?0:2;
}
}
