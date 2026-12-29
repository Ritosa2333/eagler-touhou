// Included by the diagnostic SDL host in namespace th08.
namespace {
struct AuditTimingSample {
    double timestamp_ms=0;
    float delta_ms=0,alpha=1;
    u32 flags=0,simulation_frame=0;
    float camera[26]{};
};
static_assert(sizeof(AuditTimingSample)==128);
constexpr u32 audit_timing_capacity=512;
AuditTimingSample audit_timing[audit_timing_capacity]{};u32 audit_timing_next=0,audit_timing_count=0;
// total milliseconds, maximum milliseconds, call count for Update, semantic
// Draw, presentation Draw, and audio work. Diagnostic builds only.
double audit_phase_profile[12]{};
void audit_phase(u32 slot,double started){const double ms=audit_clock()-started;auto* p=audit_phase_profile+slot*3;p[0]+=ms;p[1]=std::max(p[1],ms);p[2]+=1;}
void camera_values(float* out,const SceneCamera& c){
    for(const auto& v:{c.position,c.target_offset,c.up,c.eye_offset}){*out++=v.x;*out++=v.y;*out++=v.z;}*out=c.field_of_view;
}
void audit_reset(){
    audit_timing_next=audit_timing_count=0;std::fill(std::begin(audit_phase_profile),std::end(audit_phase_profile),0.0);
}
void audit_frame(double now,double delta,float presentation_alpha,bool ready,bool fast,bool high,bool tick_due,bool interpolate,bool presented){
    if(runtime){auto& sample=audit_timing[audit_timing_next];sample={};sample.timestamp_ms=now;sample.delta_ms=float(delta*1000.);sample.alpha=presentation_alpha;
        sample.flags=u32(ready)|(u32(fast)<<1)|(u32(high)<<2)|(u32(tick_due)<<3)|(u32(interpolate)<<4)|(u32(presented)<<5);
        if(runtime->app.in_game()){sample.simulation_frame=u32(runtime->app.game.control.state.frames);SceneCamera previous,current;bool rebased=false;if(runtime->app.game.background_script.audit_cameras(previous,current,rebased)){sample.flags|=1u<<6;if(rebased)sample.flags|=1u<<7;camera_values(sample.camera,previous);camera_values(sample.camera+13,current);}}
        audit_timing_next=(audit_timing_next+1)%audit_timing_capacity;audit_timing_count=std::min(audit_timing_count+1,audit_timing_capacity);
    }
}
}
// Diagnostic freeze is NOT the in-game pause. It retains the last endpoint pair
// and never polls input, advances clocks, executes ANM/ECL, or pumps audio.
EX("audit_draw") i32 audit_draw(float alpha,u32 world){
    if(running||!runtime||!std::isfinite(alpha)||alpha<0||alpha>2)return -1;
    if(runtime->app.title.modal())return -2; // No Draw occurs: do not reuse stale captures.
    return runtime->app.draw(alpha,true,true,world!=0)?0:1;
}
EX("audit_gate") u32 audit_gate(){return interpolation_ready()?1:0;}
EX("audit_world_frozen") u32 audit_world_frozen(){return runtime&&runtime->app.in_game()&&(runtime->app.game.paused||runtime->app.game.retrying||runtime->app.game.menus.context.pause_state||runtime->app.game.menus.context.show_retry);}
EX("audit_scene") const i32* audit_scene(){
    static i32 out[16]{};std::fill(out,out+16,0);if(!runtime)return out;const auto& a=runtime->app;const auto& g=a.game;
    out[0]=a.supervisor.state.active;out[1]=g.globals.stage;out[2]=g.globals.difficulty;out[3]=g.globals.shot;
    out[4]=g.playback.stream.frame;out[5]=g.enemies.state.frames;out[6]=g.control.state.frames;
    out[7]=g.globals.spell_flags;out[8]=g.globals.spell_number;out[9]=g.globals.current_spell;
    out[10]=a.session.numbers.score;out[11]=g.control.state.load_state;out[12]=g.globals.game_flags;
    out[13]=g.paused;out[14]=g.retrying;out[15]=g.globals.stage_completion;return out;
}
EX("audit_spell_name") const char* audit_spell_name(){return runtime?runtime->app.game.globals.spell_name:"";}
EX("audit_effect_sample") const float* audit_effect_sample(uintptr_t object){return runtime?runtime->app.game.effect_system.audit_presentation_sample(object):nullptr;}
EX("audit_ascii_sample") const float* audit_ascii_sample(uintptr_t object){return runtime?runtime->app.ascii.audit_presentation_sample(object):nullptr;}
EX("audit_player_bomb_sample") const float* audit_player_bomb_sample(uintptr_t object,u32 part){return runtime?runtime->app.game.player.audit_bomb_presentation(object,part):nullptr;}
EX("audit_enemy_sample") const float* audit_enemy_sample(uintptr_t object,u32 part){return runtime?runtime->app.game.enemies.audit_presentation_sample(object,part):nullptr;}
EX("audit_calculation_epoch") u32 audit_calculation_epoch(){return u32(th08::presentation::calculation_epoch);}
EX("audit_timing_records") const AuditTimingSample* audit_timing_records(){return audit_timing;}
EX("audit_timing_capacity") u32 audit_timing_capacity_value(){return audit_timing_capacity;}
EX("audit_timing_count") u32 audit_timing_count_value(){return audit_timing_count;}
EX("audit_timing_next") u32 audit_timing_next_value(){return audit_timing_next;}
EX("audit_timing_stride") u32 audit_timing_stride(){return sizeof(AuditTimingSample);}
EX("audit_phase_profile") const double* audit_phase_profile_value(){return audit_phase_profile;}
// Selected authoritative-state fingerprints, independent of render captures.
// They deliberately omit renderer caches/pointers/padding and wall-clock data.
// This is a named evidence set, not a claim to serialize the entire game.
EX("audit_state") const u32* audit_state(){
    static u32 out[9];std::fill(out,out+9,2166136261u);if(!runtime)return out;auto& a=runtime->app;auto& g=a.game;
    const auto add=[](u32& h,const auto& value){const auto* p=reinterpret_cast<const u8*>(&value);for(size_t i=0;i<sizeof(value);++i){h^=p[i];h*=16777619u;}};
    const auto vm=[&](u32& h,const AnmVm& v){add(h,v.pos);add(h,v.pos2);add(h,v.scale);add(h,v.rotation);add(h,v.color1.d3dColor);add(h,v.color2.d3dColor);add(h,v.uvScrollPos);add(h,v.scriptIndex);add(h,v.activeSpriteIndex);add(h,v.currentTimeInScript.current);};
    add(out[0],a.session.random.seed);add(out[0],a.session.random.calls);add(out[0],a.session.numbers);
    add(out[1],g.player_state.motion.movement.position);add(out[1],g.player_state.life.state);add(out[1],g.player_state.input.buttons);
    for(const auto& b:g.projectile_pool.bullets){add(out[2],b.state);if(b.state){add(out[2],b.position);add(out[2],b.angle);add(out[2],b.active_time.current);}}
    for(const auto& l:g.projectile_pool.lasers){add(out[3],l.in_use);if(l.in_use){add(out[3],l.position);add(out[3],l.angle);add(out[3],l.start_offset);add(out[3],l.end_offset);add(out[3],l.timer.current);}}
    for(const auto* first:g.enemies.state.layers){u32 n=0;for(auto* e=first;e&&++n<=480;e=e->next_in_layer){add(out[4],e->resolved_position);add(out[4],e->direction);add(out[4],e->lifetime.current);add(out[4],e->main_context.subroutine);}}
    for(const auto& e:g.effect_pool.objects){add(out[5],e.active);if(e.active){add(out[5],e.position);add(out[5],e.center);add(out[5],e.radius);add(out[5],e.angle);add(out[5],e.age.current);}}
    for(i32 i=0;i<a.title.menus.state.vmCount;++i)vm(out[6],a.title.menus.state.vms[i]);
    add(out[7],a.supervisor.state.active);add(out[7],a.supervisor.state.target);add(out[7],g.control.state.frames);add(out[7],g.globals.game_flags);add(out[7],g.globals.stage);
    add(out[8],g.background.camera.position);add(out[8],g.background.camera.target_offset);add(out[8],g.background.camera.eye_offset);
    return out;
}
