// This translation unit owns the development-only ABI. Its input is the same
// SDL application, with diagnostics added by build-presentation.mjs in the
// temporary build directory. No release loader links this file.
#include "world-snapshot.hpp"
#include "presentation-host.inc"

namespace th09::sdl {
extern "C" {
TH09_EXPORT("th09_probe_extra_presentations") u32 th09_probe_extra_presentations(){
    return probe?probe->extraPresentations:0;
}
TH09_EXPORT("th09_probe_loop_fallbacks") u32 th09_probe_loop_fallbacks(){return loop_fallback_callbacks;}
TH09_EXPORT("th09_probe_budget_yields") u32 th09_probe_budget_yields(){return loop_budget_yields;}
TH09_EXPORT("th09_title_open") u32 th09_title_open(){probe=std::make_unique<Application>();if(!probe->open_title()){failure=probe->error;return 0;}return 1;}
TH09_EXPORT("th09_probe_title_details") const i32* th09_probe_title_details(){static i32 v[12]{};if(!probe||!probe->title)return v;auto& p=*probe;v[0]=p.background_image;v[1]=p.title_images["title00.png"];v[2]=p.title_images["select00.png"];v[3]=p.title->animations.size()>2?p.title->animations[2].color1.d3dColor:0;v[4]=p.settings.extra_lives;v[5]=p.settings.frameskip;v[6]=p.settings.extra_unlocked[12];return v;}
TH09_EXPORT("th09_probe_save_replay") u32 th09_probe_save_replay(){return probe&&probe->title_save_replay("replay/th9_25.rpy","TEST");}
TH09_EXPORT("th09_probe_world") const i32* th09_probe_world(){return probe?audit::snapshot(probe->world,probe->state):nullptr;}
TH09_EXPORT("th09_probe_frame_rate") const char* th09_probe_frame_rate(){return probe?probe->fps_label:"";}
TH09_EXPORT("th09_probe_stop_boundary_waits") const u32* th09_probe_stop_boundary_waits(){return probe_stop_boundary_waits.data();}
TH09_EXPORT("th09_probe_stop_draw") const u32* th09_probe_stop_draw(){
    static u32 words[9]{};if(probe&&probe->world&&!probe->in_title){words[8]=probe->stop_state();
        for(u32 side=0;side<2;++side){const auto& p=*probe->world->battle->fields[side].player;
            std::memcpy(words+4*side,&p.motion.position.x,4);std::memcpy(words+4*side+1,&p.motion.position.y,4);
            std::memcpy(words+4*side+2,&p.body.pos.x,4);std::memcpy(words+4*side+3,&p.body.pos.y,4);}}
    return words;
}
TH09_EXPORT("th09_probe_charge_reference_buffer") u8* th09_probe_charge_reference_buffer(){return probe_charge_reference_bytes.data();}
TH09_EXPORT("th09_probe_charge_reference_mode") u32 th09_probe_charge_reference_mode(u32 enabled){
    if(enabled>1)return 0;probe_charge_reference=enabled!=0;
    if(!enabled&&probe){probe->charge_frames={};if(probe->session)probe->session->charge_frames={};}return 1;
}
TH09_EXPORT("th09_probe_charge_visual") const u32* th09_probe_charge_visual(){
    static u32 words[8]{};if(probe&&probe->world)for(u32 side=0;side<2;++side){
        const auto& player=*probe->world->battle->fields[side].player;auto* out=words+4*side;
        std::memcpy(out,&player.control.charge,4);std::memcpy(out+1,&probe->world->huds[side]->animations[17].scale.x,4);
        std::memcpy(out+2,&player.control.available,4);out[3]=player.pending_charge.count;
    }return words;
}
TH09_EXPORT("th09_probe_charge_recording") const u32* th09_probe_charge_recording(){
    static u32 words[5]{};if(probe&&probe->session){const auto& session=*probe->session;
        words[0]=session.charge_replay.enabled;words[1]=session.recording.frame();words[2]=probe->world?u32(probe->world->rules.progress.stage):0;words[3]=session.is_replay;
        words[4]=0;for(const auto& entries:session.charge_replay.stages)words[4]+=u32(entries.size());
    }return words;
}
TH09_EXPORT("th09_probe_charge_bridges") u32 th09_probe_charge_bridges(){
    u32 bits=0;if(probe)for(u32 side=0;side<2;++side){if(probe->charge_frames[side].enabled)bits|=1u<<side;
        if(probe->session&&probe->session->charge_frames[side].enabled)bits|=4u<<side;}return bits;
}
TH09_EXPORT("th09_probe_replay") u32 th09_probe_replay(u32 size,u32 stage){if(!probe||size>probe->import_bytes.size())return 0;ReplayFile f;if(!f.decode(probe->import_bytes.data(),size))return 0;probe->title_play_replay(f,stage,"");probe->launch_pending=false;probe->in_title=false;return probe->start();}
TH09_EXPORT("th09_probe_return_title") u32 th09_probe_return_title(u32 score){if(!probe)return 0;if(probe->session)probe->session->finish();return probe->return_title(score!=0);}
TH09_EXPORT("th09_probe_menu_hash_isolation") u32 th09_probe_menu_hash_isolation(){
    if(!probe||!probe->in_title||!probe->world)return 0;
    auto& pending=probe->world->battle->fields[0].player->pending_charge;
    const auto saved=pending;const auto savedMode=spectator_mode;const auto savedEnabled=probe->charge_frames[0].enabled;
    spectator_mode=true;probe->charge_frames[0].enabled=true;
    const auto before=th09_network_hash();pending.count=1;pending.invalid^=1;pending.values[0]=123.5f;
    const auto after=th09_network_hash();pending=saved;spectator_mode=savedMode;probe->charge_frames[0].enabled=savedEnabled;
    return before==after;
}
TH09_EXPORT("th09_probe_open") u32 th09_probe_open(i32 a,i32 b,i32 mode,i32 difficulty){TH09_PERF_SCOPE(open_cost,GameOpen);probe=std::make_unique<Application>();if(!probe->open(a,b,mode,difficulty)){failure=probe->error;return 0;}return 1;}
TH09_EXPORT("th09_probe_frame_limit") void th09_probe_frame_limit(u32 frame){rollback_test_limit=frame;}
TH09_EXPORT("th09_probe_tick_cost") const double* th09_probe_tick_cost(){return probe_tick_cost;}
TH09_EXPORT("th09_probe_performance_enable") void th09_probe_performance_enable(u32 on){performance::enabled=on!=0;}
TH09_EXPORT("th09_probe_performance_reset") void th09_probe_performance_reset(){performance::reset();}
TH09_EXPORT("th09_probe_performance") const double* th09_probe_performance(){return performance::snapshot();}
TH09_EXPORT("th09_probe_performance_schema") const char* th09_probe_performance_schema(){return performance::schema;}
// Exercise the actual menu implementation against its lifetime preflight.
// Animation assets are real; actions are observed rather than executed here.
TH09_EXPORT("th09_probe_menu_barrier") const u32* th09_probe_menu_barrier(){
    static u32 data[4]{};std::fill_n(data,4,0u);
    if(!probe||!probe->session||!probe->world)return data;
    multiplayer::WorldState saved;saved.sparse=false;if(!probe->checkpoint(saved))return data;
    struct Services final:InGameMenuServices {
        i32 action=-1;
        void menu_sound(i32)override{}
        void menu_action(InGameAction a)override{action=i32(a);}
        void menu_view()override{}
        void menu_sprite(AnmVm&)override{}
    } services;
    InGameMenus menus(probe->resources,services);bool valid=true;
    for(unsigned kind=0;kind<3;++kind)for(i32 state=0;state<=9;++state)
    for(i32 age:{0,3,4,19,20,21})for(u32 flags:{0u,1u,8u,9u})
    for(i32 continues:{0,3})for(u16 keys:{u16(0),u16(1),u16(8),u16(16),u16(32),u16(0x200),u16(0x1001),u16(0x208),u16(0x4000),u16(0x4208)}){
        menus.pause={};menus.game_over={};menus.match_end={};services.action=-1;
        services.game_flags=flags;services.continues=continues;
        InputFrame input;input.pressed=keys;bool barrier=false;
        if(kind==0){menus.pause.state=state;menus.pause.frames=age;barrier=menus.pause_retires_world();menus.update_pause(input);}
        else if(kind==1){menus.game_over.state=state;menus.game_over.frames=age;barrier=menus.game_over_retires_world(flags,continues);menus.update_game_over(input);}
        else {menus.match_end.state=state;menus.match_end.frames=age;barrier=menus.match_end_retires_world(flags);menus.update_match_end(input);}
        const bool retires=services.action>=0&&services.action!=i32(InGameAction::resume);
        valid=valid&&(!retires||barrier);++data[1];data[2]+=retires;data[3]+=!barrier;
    }
    data[0]=saved.Restore()&&valid;return data;
}
// Read-only density and byte accounting; not present in the release ABI.
TH09_EXPORT("th09_probe_load") const u32* th09_probe_load(){
    static u32 data[20]{};std::fill_n(data,20,0u);if(!probe||!probe->world)return data;
    auto& b=*probe->world->battle;
    for(unsigned side=0;side<2;++side){auto& f=b.fields[side];
        for(const auto& bullet:f.bullets->pool)if(bullet.state&&bullet.state!=6)++data[side];
        data[2+side]=f.enemies->alive;data[4+side]=f.effects->count;
    }
    auto& f=b.fields[0];data[6]=b.cross_effects->count;data[7]=b.attack_queue->counts[0]+b.attack_queue->counts[1];
    data[8]=f.bullets->pool.size()*sizeof(Bullet);data[9]=sizeof(f.bullet_visuals->instances[0]);
    data[10]=sizeof(f.player->shots.shots);data[11]=sizeof(f.player->shots.areas);data[12]=sizeof(f.player->items.items);data[13]=sizeof(f.lasers->pool);
    data[14]=sizeof(probe->presentation.ascii.queue);data[15]=sizeof(probe->world->huds[0]->animations);data[16]=sizeof(Bullet);data[17]=f.bullets->pool.size();
    return data;
}
TH09_EXPORT("th09_probe_c2_stress") u32 th09_probe_c2_stress(u32 enabled){
    if(!probe||network.active||spectator_mode||enabled>2)return 0;
    if(!probe->in_title&&(!probe->world||probe->world->rules.mode!=GameMode::versus))return 0;
    if(!probe->in_title)for(u32 side=0;side<2;++side){
        probe->world->battle->fields[side].player->life.input_controller=0;
        probe->world->configuration.controllers[side]=0;
        probe->world->configuration.automatic_focus[side]=false;
        probe->world->battle->state.automatic_focus[side]=false;
    }
    probe->c2_stress=enabled!=0;probe->c2_stress_movement=enabled==2;probe->c2_stress_frames=0;probe->c2_stress_release={};
    probe->c2_stress_pending={};probe->c2_stress_casts={};probe->c2_stress_last_cast={};probe->c2_stress_max_interval={};return 1;
}
TH09_EXPORT("th09_probe_c2_stress_info") const float* th09_probe_c2_stress_info(){
    static float data[20]{};if(!probe||!probe->world)return data;
    data[0]=float(probe->c2_stress_frames);data[1]=float(probe->state.rank);
    for(u32 side=0;side<2;++side){const auto& field=probe->world->battle->fields[side];
        data[2+side]=float(field.spells);data[4+side]=float(field.bosses);
        data[6+side]=probe->c2_stress_release[side];data[8+side]=float(field.player->motion.health);
        data[10+side]=field.player->control.available;
        data[12+side]=float(probe->c2_stress_casts[side]);
        data[16+side]=float(probe->c2_stress_last_cast[side]);data[18+side]=float(probe->c2_stress_max_interval[side]);
    }data[14]=float(probe->world->configuration.selection.selector);data[15]=float(probe->world->configuration.selection.background);return data;
}
TH09_EXPORT("th09_probe_c2_stage") u32 th09_probe_c2_stage(i32 selector){
    if(!probe||network.active||spectator_mode||selector<0||selector>=16)return 0;
    probe->c2_stress_stage=selector;
    if(probe->in_title)return 1; // Configure the next resource-owning match start.
    probe->configuration.selection.selector=selector;probe->state.random={0x7531,0,0};
    if(!probe->start())return 0;
    return u32(probe->world->configuration.selection.background)+1;
}
TH09_EXPORT("th09_probe_motion_present") u32 th09_probe_motion_present(float phase){
    return probe&&probe->motionCapture.present(std::array<Vec2,2>{},phase);
}
TH09_EXPORT("th09_probe_draw_mode") void th09_probe_draw_mode(u32 full){probe_full_sprite_geometry=full!=0;}
std::unique_ptr<multiplayer::WorldState> test_checkpoint;
std::array<std::unique_ptr<multiplayer::WorldState>,8> test_checkpoint_slots;
TH09_EXPORT("th09_probe_checkpoint_slot") u32 th09_probe_checkpoint_slot(u32 slot,u32 dense){
    if(!probe||!probe->session||slot>=test_checkpoint_slots.size())return 0;
    auto& state=test_checkpoint_slots[slot];if(!state)state=std::make_unique<multiplayer::WorldState>();state->sparse=!dense;
    if(!probe->checkpoint(*state))return 0;probe->graphics.checkpoint=state.get();return state->Bytes();
}
TH09_EXPORT("th09_probe_seal_slot") u32 th09_probe_seal_slot(u32 slot){
    if(!probe||slot>=test_checkpoint_slots.size()||!test_checkpoint_slots[slot])return 0;
    probe->graphics.checkpoint=nullptr;auto& state=*test_checkpoint_slots[slot];return state.Seal()?state.Bytes():0;
}
TH09_EXPORT("th09_probe_restore_slot") u32 th09_probe_restore_slot(u32 slot){
    if(!probe||slot>=test_checkpoint_slots.size()||!test_checkpoint_slots[slot])return 0;
    probe->graphics.checkpoint=nullptr;return test_checkpoint_slots[slot]->Restore();
}
TH09_EXPORT("th09_probe_restore_slots") u32 th09_probe_restore_slots(u32 count){
    if(!probe||count>test_checkpoint_slots.size())return 0;
    std::array<multiplayer::WorldState*,8> states{};
    for(u32 i=0;i<count;++i)states[i]=test_checkpoint_slots[count-i-1].get();
    probe->graphics.checkpoint=nullptr;return multiplayer::WorldState::RestoreAll(states.data(),count);
}
TH09_EXPORT("th09_probe_checkpoint") u32 th09_probe_checkpoint(u32 dense){
    if(!probe||!probe->session)return 0;if(!test_checkpoint)test_checkpoint=std::make_unique<multiplayer::WorldState>();test_checkpoint->sparse=!dense;
    if(!probe->checkpoint(*test_checkpoint))return 0;probe->graphics.checkpoint=test_checkpoint.get();return test_checkpoint->Bytes();
}
TH09_EXPORT("th09_probe_restore") u32 th09_probe_restore(){
    probe->graphics.checkpoint=nullptr;if(!test_checkpoint||!test_checkpoint->Restore())return 0;
    return 1;
}
TH09_EXPORT("th09_probe_enemy_detail") const char* th09_probe_enemy_detail(u32 side,u32 index){
    static std::string text;text.clear();const auto& e=probe->world->battle->fields[side].enemies->enemies[index];
    const auto part=[&](const char* name,const auto& value){StateChecksum h;h.Add(value);text+=std::string(name)+"="+std::to_string(h.value)+"\n";};
#define DETAIL(x) part(#x,e.x)
    auto values=e.values;values.locals=nullptr;part("values",values);
    DETAIL(values.shared_integer);DETAIL(values.shared_real);DETAIL(values.position);DETAIL(values.resolved_position);DETAIL(values.origin);DETAIL(values.target);DETAIL(values.last_delta);DETAIL(values.direction);DETAIL(values.angular_velocity);DETAIL(values.speed);DETAIL(values.acceleration);DETAIL(values.orbit_radius);DETAIL(values.orbit_angle);DETAIL(values.orbit_velocity);DETAIL(values.lifetime);DETAIL(values.life);DETAIL(values.last_damage);DETAIL(values.life_thresholds);DETAIL(values.item_reward);DETAIL(values.score_reward);DETAIL(values.drop_count);DETAIL(values.drop_item);DETAIL(values.flags);DETAIL(values.boss_id);
    DETAIL(program);DETAIL(primary);DETAIL(generations);DETAIL(active_slot);DETAIL(scratch_depth);DETAIL(behavior_flags);DETAIL(difficulty_flags);DETAIL(pending_interrupt);DETAIL(interrupt_subroutines);DETAIL(position_offset);DETAIL(velocity);DETAIL(movement);DETAIL(emitter);DETAIL(lasers);DETAIL(animation);DETAIL(status);DETAIL(trail);DETAIL(finished);DETAIL(invalid);DETAIL(failed_opcode);
#undef DETAIL
    for(auto& c:e.asynchronous){part("async-present",bool(c));if(c)part("async",*c);}
    return text.c_str();
}
// Adversarial owning-pool gate: cold-slot reuse, duplicate first writes,
// capacity overflow, reserved slots and destructive clear, against a dense hash.
TH09_EXPORT("th09_probe_pool_boundary") u32 th09_probe_pool_boundary(){
    if(!probe||!probe->session||!probe->world)return 0;
    auto& session=*probe->session;auto& battle=*probe->world->battle;
    const auto hash=[&]{multiplayer::WorldState h;h.hashEnabled=true;return h.Save(session)?h.Fingerprint():0;};
    const auto initial=hash();
    for(bool dense:{false,true}){
        multiplayer::WorldState cp;cp.sparse=!dense;if(!cp.Save(session))return 0;
        for(auto* manager:{battle.fields[0].effects.get(),battle.fields[1].effects.get(),battle.cross_effects.get()}){
            manager->clear();
            for(u32 i=0;i<manager->capacity+2;++i){auto* a=manager->create(EffectKind::hit,{float(i),17,0});if(!a)return 0;a->reserved=i+19;}
            for(u32 i=0;i<manager->reserved_slots;++i){auto* a=manager->slotted(EffectKind::hit,{4,5,0},i);if(!a)return 0;a->flags2=37;}
            manager->clear();auto* a=manager->create(EffectKind::hit,{31,41,0});if(!a)return 0;a->angle=1.25f;
        }
        auto& queue=*battle.attack_queue;queue.clear();queue.limits[0]=256;
        for(u32 i=0;i<queue.capacity+2;++i){auto* a=queue.create(0,0,{float(i),23,0});if(!a)return 0;a->color=i+17;}
        queue.clear();
        if(!cp.Restore()||hash()!=initial)return 0;
    }
    return 1;
}
TH09_EXPORT("th09_probe_bullet_boundary") u32 th09_probe_bullet_boundary(){
    if(!probe||!probe->session||!probe->world)return 0;
    auto& session=*probe->session;auto& battle=*probe->world->battle;
    multiplayer::WorldState original;original.sparse=false;if(!original.Save(session))return 0;
    for(auto& field:battle.fields){
        field.bullets->reset_pool();
        field.bullets->pool[0].state=1;
        if(!field.bullet_visuals->prepare(field.bullets->pool[0],0,0,0,0))return 0;
        // An inactive but still referenced hazard must not escape the snapshot.
        field.bullets->pool[1].speed=3.25f;field.bullets->pool[1].extras[8].integer_a=71;
        field.player->hazards.count=1;field.player->hazards.entries[0].bullet=&field.bullets->pool[1];
    }
    const auto hash=[&]{multiplayer::WorldState h;h.hashEnabled=true;return h.Save(session)?h.Fingerprint():0;};
    const auto initial=hash();
    std::array<std::vector<u8>,2> bytes,visualBytes;
    for(unsigned side=0;side<2;++side){auto& pool=battle.fields[side].bullets->pool;bytes[side].resize(pool.size()*sizeof(Bullet));std::memcpy(bytes[side].data(),pool.data(),bytes[side].size());}
    for(unsigned side=0;side<2;++side){auto& pool=battle.fields[side].bullet_visuals->instances;visualBytes[side].resize(pool.size()*sizeof(pool[0]));std::memcpy(visualBytes[side].data(),pool.data(),visualBytes[side].size());}
    bool good=true;
    for(bool dense:{false,true}){
        multiplayer::WorldState cp;cp.sparse=!dense;if(!cp.Save(session))return 0;
        for(auto& field:battle.fields)field.player->hazards.entries[0].bullet->state=5;
        for(auto& field:battle.fields){
            auto& visual=*field.bullet_visuals;auto& b=field.bullets->pool[0];
            // A single-VM first write followed by a full-slot write must retain
            // the original body, not the already advanced version or an overlap.
            if(!visual.set_sprite(b,0,visual.appearances[1].base_sprite))return 0;
            visual.advance(b,0,BulletAnimation::body);
            if(!visual.change_type(b,0,1,0))return 0;
            for(u32 animation=0;animation<5;++animation){
                const u32 flags=animation>0&&animation<4?1u<<animation:0;
                if(!visual.prepare(b,0,0,0,flags))return 0;
                visual.advance(b,0,static_cast<BulletAnimation>(animation));
            }
        }
        // Real round reset writes the whole pool, including sentinels and cold
        // bytes. A second reset tests deduplication within the same record.
        for(unsigned repeat=0;repeat<2;++repeat)for(unsigned side=0;side<2;++side){
            battle.reset_field(side,5);
            auto& pool=battle.fields[side].bullets->pool;
            for(u32 i=0;i<pool.size();++i)pool[i].extras[4].integer_a=i32(19+i+repeat);
        }
        good=cp.Restore()&&good;
        for(unsigned side=0;side<2;++side)good=!std::memcmp(bytes[side].data(),battle.fields[side].bullets->pool.data(),bytes[side].size())&&good;
        for(unsigned side=0;side<2;++side)good=!std::memcmp(visualBytes[side].data(),battle.fields[side].bullet_visuals->instances.data(),visualBytes[side].size())&&good;
        good=hash()==initial&&good;
    }
    // Exercise the real Draw first-write barrier across VM identities 63/64,
    // another page, and the final sentinel VM. Reuse ONE physical record both
    // after Restore and after confirmation-like retirement without Restore.
    struct DrawBarrier final:BulletDrawServices {
        u32 calls=0;
        void begin_field()override{}
        void upper_effects()override{}
        void draw_animation(AnmVm& vm)override{
            ++calls;vm.matrix3.m[3][3]=float(91+calls);vm.reserved29a[9]^=0xa5;
        }
    };
    multiplayer::WorldState pages;
    constexpr std::size_t pageBytes=64*sizeof(AnmVm);
    for(u32 pass=0;pass<3;++pass){
        auto& field=battle.fields[0];auto& pool=field.bullets->pool;auto& visual=*field.bullet_visuals;
        field.bullets->reset_pool();
        for(auto& laser:field.lasers->pool)laser.active=false;
        const bool tail=pass!=1;const u32 tailSlot=pass==2?BulletManager::update_count:25;
        if(!visual.prepare(pool[12],12,0,0,8))return 0;
        pool[12].state=4;pool[12].position={float(13+pass),17,0};pool[12].draw_next=tail?i32(tailSlot):-1;
        if(tail){
            if(!visual.prepare(pool[tailSlot],tailSlot,0,0,pass==2?0:8))return 0;
            pool[tailSlot].state=pass==2?5:4;pool[tailSlot].position={19,float(23+pass),0};pool[tailSlot].draw_next=-1;
        }
        field.bullets->draw_heads[0]=12;
        // Distinct bytes on EVERY reuse expose stale bitmap entries and stale
        // page contents even in VMs that this pass never writes.
        for(auto& f:battle.fields)for(auto& slot:f.bullet_visuals->instances)
            for(auto& vm:slot)vm.reserved29a[0]=u8(0x31+pass);
        const auto baseline=hash();
        for(unsigned side=0;side<2;++side){
            auto& b=battle.fields[side].bullets->pool;std::memcpy(bytes[side].data(),b.data(),bytes[side].size());
            auto& v=battle.fields[side].bullet_visuals->instances;std::memcpy(visualBytes[side].data(),v.data(),visualBytes[side].size());
        }
        if(!pages.Save(session))return 0;
        const auto beforeBytes=pages.FirstWriteBytes(),beforeBlocks=pages.FirstWriteBlocks(),beforeTotal=pages.Bytes();
        DrawBarrier draw;draw.geometry=battle.state.geometry[0];
        BulletDraw::draw(*field.bullets,visual,*field.lasers,draw);
        pool[12].state=5; // Already captured as a live Bullet by Save.
        BulletDraw::draw(*field.bullets,visual,*field.lasers,draw);
        const std::size_t drawn=2+std::size_t(tail);
        good=draw.calls==2*(1+u32(tail))&&good;
        good=pages.FirstWriteBlocks()==beforeBlocks+drawn&&good;
        good=pages.FirstWriteBytes()==beforeBytes+drawn*sizeof(AnmVm)&&good;
        // The full-slot write must keep the two Draw-captured VM originals.
        if(!visual.change_type(pool[12],12,1,0)||!visual.change_type(pool[12],12,1,0))return 0;
        const std::size_t captured=drawn+3;
        good=pages.FirstWriteBlocks()==beforeBlocks+captured&&good;
        good=pages.FirstWriteBytes()==beforeBytes+captured*sizeof(AnmVm)&&good;
        good=pages.Bytes()==beforeTotal+captured*sizeof(AnmVm)&&good;
        good=pages.VisualPageCapacityBytes()==(pass==2?4:3)*pageBytes&&good;
        if(!pages.Seal())return 0;
        if(pass==1)continue; // The next Save must retire/reset this record itself.
        if(!pages.Restore())return 0;
        good=pages.FirstWriteBytes()==0&&pages.FirstWriteBlocks()==0&&good;
        good=pages.VisualPageCapacityBytes()==(pass==2?4:3)*pageBytes&&good;
        for(unsigned side=0;side<2;++side){
            good=!std::memcmp(bytes[side].data(),battle.fields[side].bullets->pool.data(),bytes[side].size())&&good;
            good=!std::memcmp(visualBytes[side].data(),battle.fields[side].bullet_visuals->instances.data(),visualBytes[side].size())&&good;
        }
        good=hash()==baseline&&good;
    }
    return original.Restore()&&good;
}
TH09_EXPORT("th09_probe_recording_boundary") u32 th09_probe_recording_boundary(){
    if(!probe||!probe->session||!probe->world)return 0;auto& session=*probe->session;
    GameInput inputs[3];probe->world->copy_inputs(inputs);const bool cpu[2]={false,false};
    while(session.recording.frame()<ReplayRecording::chunk_frames-2)session.recording.record(4,false,inputs,cpu,60);
    multiplayer::WorldState before;if(!before.Save(session))return 0;
    const auto append=[&]{for(u32 f=0;f<12;++f){for(u32 p=0;p<3;++p)inputs[p].held=u16((f+1)*(p+1));session.recording.record(4,false,inputs,cpu,60);session.motion.record(18,true,float(f),float(f+1));}};
    const auto serialize=[&]{auto random=probe->state.random;return session.recording.finish(random,"BOUND","26/09/27",probe->world->configuration.selection.characters[0],probe->world->configuration.selection.characters[1]).data();};
    append();const auto expected=serialize(),motion=session.motion.trailer(9);
    if(!before.Restore())return 0;append();return expected==serialize()&&motion==session.motion.trailer(9);
}
std::string test_hash_parts;
TH09_EXPORT("th09_probe_hash_parts") const char* th09_probe_hash_parts(){return test_hash_parts.c_str();}
TH09_EXPORT("th09_probe_state_hash") u32 th09_probe_state_hash(){
    multiplayer::WorldState state;state.hashEnabled=true;if(!probe->checkpoint(state))return 0;test_hash_parts.clear();for(const auto& p:state.hashParts)test_hash_parts+=p.first+"="+std::to_string(p.second)+"\n";return state.Fingerprint();
}
TH09_EXPORT("th09_probe_rollback_step") u32 th09_probe_rollback_step(u32 left,u32 right,u32 render){
    std::array<ChargeSample,2> samples;
    if(probe_charge_reference){
        probe->charge_frames={};
        for(u32 side=0;side<2;++side){
            if(!charge_record::decode(probe_charge_reference_bytes.data()+40*side,samples[side]))return 0;
            auto& step=probe->charge_frames[side];step.enabled=step.supplied=true;step.input=samples[side];
        }
        if(probe->session){probe->session->charge_frames=probe->charge_frames;probe->session->charge_input_recorded=false;}
    }
    const bool active=rollback_active;rollback_active=true;RollbackFrame output;recording_frame=&output;
    const bool ok=probe->tick_inputs(u16(left),u16(right),u16(left|right),render!=0);
    if(probe_charge_reference){
        if(probe->world&&!probe->in_title)for(auto& field:probe->world->battle->fields)field.player->finish_charge_frame();
        if(probe->session&&!probe->session->record_charge_frame(samples))return 0;
    }
    recording_frame=nullptr;rollback_active=active;return ok;
}
TH09_EXPORT("th09_probe_tick") u32 th09_probe_tick(u32 keys){if(!probe)return 0;return probe->tick(u16(keys));}
TH09_EXPORT("th09_probe_inputs") u32 th09_probe_inputs(u32 left,u32 right,u32 menu){return probe&&probe->tick_inputs(u16(left),u16(right),u16(menu));}
TH09_EXPORT("th09_probe_end_round") void th09_probe_end_round(i32 winner){if(probe&&probe->world)probe->world->scene->end_round(winner);}
TH09_EXPORT("th09_probe_status") const i32* th09_probe_status(){static i32 values[16]{};if(probe&&probe->world){auto& w=*probe->world;values[0]=probe->frames;values[1]=probe->requested_transition;values[2]=w.scene->phase;values[3]=w.dialogue->id;values[4]=w.rules.progress.stage;values[5]=w.battle->fields[0].player->control.player_state;values[6]=w.battle->fields[0].player->motion.health;values[7]=w.battle->fields[1].player->motion.health;values[8]=w.music_track;values[9]=probe->paused;}return values;}
TH09_EXPORT("th09_probe_audio") const u32* th09_probe_audio(){return probe?probe->audio.statistics():nullptr;}
TH09_EXPORT("th09_probe_error") const char* th09_probe_error(){return th09_error();}
TH09_EXPORT("th09_probe_close") void th09_probe_close(){th09_loop_stop();close_controllers();clear_inputs();test_checkpoint.reset();for(auto& state:test_checkpoint_slots)state.reset();probe.reset();}
}
}
