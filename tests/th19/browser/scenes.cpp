// The game keeps the world and its scene handlers private to this translation unit.
// Only the browser fixtures need direct access to arrange a starting position.
#include "../../../ports/th19/web/cpp/sdl/Application.cpp"

extern "C" {
TH19_EXPORT("th19_test_ticks") void th19_test_ticks(i32 count){
    const bool paused=g_loop_paused;g_loop_paused=false;
    count=std::clamp(count,0,600);
    for(int i=0;i<count;++i){g_skip_present=i+1<count;game_tick();}
    g_skip_present=false;g_loop_paused=paused;g_fixed_step.reset();
}

// Exercise actual dialogue input/timing without presenting each key edge.
// Stops at battle/ending/title; it never injects a result or skips a scene.
TH19_EXPORT("th19_test_story_pump") void th19_test_story_pump(){
    const bool paused=g_loop_paused;g_loop_paused=false;
    for(int i=0;i<600&&g_screen==SCR_DIALOG;++i){
        g_injected_keys[SDL_SCANCODE_Z]=(i%20)<2;
        g_skip_present=true;game_tick();
    }
    g_injected_keys[SDL_SCANCODE_Z]=false;g_skip_present=false;
    g_loop_paused=paused;g_fixed_step.reset();render();
}

TH19_EXPORT("th19_test_charsel_anm") u32 th19_test_charsel_anm(){
    static i32 out[22];std::fill(std::begin(out),std::end(out),0);out[0]=g_charsel_frame;out[1]=g_sub_vms.empty()?0:g_sub_vms.front().children.size();
    if(!g_sub_vms.empty())for(int i=0;i<2;++i){int index=i?18:0;if(index>=int(g_sub_vms.front().children.size()))continue;
        const auto&v=g_sub_vms.front().children[index];int p=2+i*10;
        out[p]=v.time;out[p+1]=v.sprite;out[p+2]=v.alpha;out[p+3]=v.render_mode;out[p+4]=int(v.rot_y*1000000);out[p+5]=int(v.sx*1000000);out[p+6]=v.r;out[p+7]=int(v.x);out[p+8]=int(v.y);out[p+9]=int(v.sx*std::cos(v.rot_y)*1000000);
    }return u32(out);
}

// Deterministic audit entry points: same initialization/input/tick paths,
// with waves suspended so enemies cannot consume the shots under inspection.
TH19_EXPORT("th19_test_character") i32 th19_test_character(i32 ch){
    if(ch<0||ch>=19)return 0;
    memset(g_injected_keys,0,sizeof(g_injected_keys));g_paused=false;g_phase=PHASE_TITLE;g_screen=SCR_GAME;
    g_story_switch.phase=0;g_trans=TRANS_NONE;g_confirm_delay=g_cancel_delay=g_game_load_frames=0;
    g_char_sel=ch;g_story_session.begin(th19::STORY_ROUTES[ch]);g_opp_sel=g_story_session.opponent();g_story_session.skip_scene();start_game();
    for(auto&field:g_ecl_fields){field.vm.start("DebugSkipFunc");field.world.enemies.clear();field.world.bullets.clear();}
    g_cpu_automatic=false;g_opponent_controls=0;g_p1_bombs=g_p2_bombs=3;g_p1_fragments=g_p2_fragments=0;g_charge[0].energy=2500;game_tick();render();return 1;
}
TH19_EXPORT("th19_test_cpu_character") i32 th19_test_cpu_character(i32 ch){
    if(ch<0||ch>=19)return 0;g_opp_sel=ch;start_game();
    for(auto&field:g_ecl_fields){field.vm.start("DebugSkipFunc");field.world.enemies.clear();field.world.bullets.clear();}
    game_tick();render();return 1;
}

TH19_EXPORT("th19_test_vs_rules") u32 th19_test_vs_rules(i32 action,i32 value){
    if(action==10){g_vs_entry=0;g_char_sel=std::clamp(value/100,0,18);g_opp_sel=std::clamp(value%100,0,18);g_vs_rules[0]=1;g_vs_rules[1]=1;g_vs_rules[3]=1;g_vs_rules[4]=1;start_vs_match();g_vs_match.wins[0]=g_vs_match.target-1;begin_battle_report(value>=1900?1:0,false);}
    if(action==2)resolve_story_battle(value==0);
    static i32 out[16];out[0]=g_vs_match.round;out[1]=g_vs_match.wins[0];out[2]=g_vs_match.wins[1];out[3]=g_vs_match.remaining;out[4]=g_battle_winner;out[5]=g_battle_report_frame;out[6]=g_p1_lives;out[7]=g_p2_lives;out[8]=g_barrier[0].recovery;out[9]=g_barrier[1].recovery;out[10]=g_screen;out[11]=g_vs_match.target;out[12]=g_battle_timeout;out[13]=g_cpu_automatic;out[14]=g_cpu_left_bits;out[15]=g_opponent_controls;return (u32)out;
}

TH19_EXPORT("th19_test_cpu_input") u32 th19_test_cpu_input(i32 bits){
    if(bits==-2){g_player_projectiles.clear();g_player_hit_effects.clear();for(auto&field:g_ecl_fields){auto&w=field.world;w.enemies.clear();
        auto&e=w.spawn_enemy("",0,260,100000,0,0);e.sprite=0;e.hitbox_w=180;e.hitbox_h=24;e.vm.reset();}}
    if(bits>=0){g_cpu_automatic=false;g_opponent_controls=u8(bits);}static i32 out[8];out[0]=g_opponent_controls;out[1]=g_opp_shoot_frame;out[2]=out[3]=0;
    for(const auto&b:g_player_projectiles)++out[2+b.side];out[4]=int(g_p2_x*1000);out[5]=int(g_p2_y*1000);for(int side=0;side<2;++side)out[6+side]=g_ecl_fields[side].world.enemies.empty()?-1:g_ecl_fields[side].world.enemies[0].life;return u32(uintptr_t(out));
}

TH19_EXPORT("th19_test_charge_region_graze") u32 th19_test_charge_region_graze(i32 setup){
    static i32 out[8];auto&w=g_ecl_fields[0].world;
    if(setup){g_player_collision_enabled=false;g_ecl_fields[0].vm.start("DebugSkipFunc");w.enemies.clear();w.bullets.clear();w.pickups.clear();w.pending_energy=0;
        g_charge[0].energy=500;g_charge[0].charge=0;g_charge[0].held=true;w.charge_region={};w.charge_region.character=0;w.charge_region.held=true;w.charge_region.age=30;w.charge_region.x=g_p1_x;w.charge_region.y=g_p1_y;w.charge_region.radius=64;
        auto&b=w.spawn_bullet();b.x=g_p1_x+60;b.y=g_p1_y;b.kind=0;b.state=1;b.vx=b.vy=0;}
    w.tick_bullet_graze(g_p1_x,g_p1_y);out[0]=w.grazed_bullets;out[1]=w.pending_energy;out[2]=int(w.pickups.size());out[3]=w.bullets.empty()?0:w.bullets.front().graze.stock;out[4]=w.bullets.empty()?0:w.bullets.front().graze.contactFrames;out[5]=g_charge[0].energy;
    if(w.pending_energy){g_charge[0].energy=std::clamp(g_charge[0].energy+w.pending_energy,0,2500);w.pending_energy=0;}out[6]=g_charge[0].energy;out[7]=int(w.bullets.size());return u32(out);
}

// Real ordinary SHT shots against one durable target; inspect flame aftermath.
TH19_EXPORT("th19_test_flame_hit") u32 th19_test_flame_hit(i32 mode){
    auto&w=g_ecl_fields[0].world;
    if(mode==1){w.enemies.clear();w.bullets.clear();g_player_projectiles.clear();g_player_hit_effects.clear();g_attacks[0].skill_damage_circles.clear();
        g_cpu_automatic=false;g_opponent_controls=0;
        auto&e=w.spawn_enemy("",g_p1_x,g_p1_y-48,100000,0,0);e.sprite=0;e.hitbox_w=240;e.hitbox_h=24;e.vm.reset();
    }
    if(mode==2)g_player_projectiles.erase(std::remove_if(g_player_projectiles.begin(),g_player_projectiles.end(),[](const auto&b){return !b.ending;}),g_player_projectiles.end());
    static i32 r[8];std::fill(std::begin(r),std::end(r),0);r[0]=w.enemies.empty()?-1:w.enemies.front().life;
    r[1]=int(g_attacks[0].skill_damage_circles.size());
    for(const auto&b:g_player_projectiles)if(b.side==0&&b.ending&&(b.hit_callback==3||b.hit_callback==4||b.hit_callback==9)){
        ++r[2];r[3]+=int(b.vm.children.size());r[4]=b.vm.sprite;r[5]=int(b.speed*1000);r[6]+=b.damage;
    }
    r[7]=int(g_player_hit_effects.size());return (u32)r;
}
// Impact observations after real SHT collision; no synthetic hit callback.
TH19_EXPORT("th19_test_shot_impact") u32 th19_test_shot_impact(i32 mode){
    if(mode==1){th19_test_flame_hit(1);auto&e=g_ecl_fields[0].world.enemies.front();e.animation_files={"enemy.anm"};e.animations[0].file=2;e.animations[0].script=0;e.animations[0].generation++;}
    if(mode==2){th19_test_flame_hit(2);g_attacks[0].charge_attack={};}
    static i32 r[16];std::fill(std::begin(r),std::end(r),0);
    auto&w=g_ecl_fields[0].world;r[0]=w.enemies.empty()?-1:w.enemies.front().life;
    for(const auto&b:g_player_projectiles)if(b.side==0){++r[1];if(b.ending){++r[2];r[3]+=b.damage;r[4]+=b.vm.visible;r[5]+=int(b.vm.children.size());r[6]|=1<<b.hit_callback;}if(b.piercing)++r[7];}
    r[8]=int(g_player_hit_effects.size());for(const auto&b:g_player_hit_effects)if(b.effect_bank){++r[9];r[10]=b.vm.r;r[11]=b.vm.g;r[12]=b.vm.b;r[13]=b.vm.alpha;}
    return (u32)r;
}

TH19_EXPORT("th19_test_biten_contact") u32 th19_test_biten_contact(i32 side,i32 setup){
    side=std::clamp(side,0,1);auto&w=g_ecl_fields[side].world;static i32 out[1+32*12];
    if(setup){g_player_collision_enabled=false;g_cpu_automatic=false;g_opponent_controls=0;
        for(auto&f:g_ecl_fields){f.vm.start("DebugSkipFunc");f.world.enemies.clear();f.world.bullets.clear();}
        g_player_projectiles.clear();std::vector<const th19::EclProgram*> source;
        for(const auto&p:g_ecl_fields[1-side].programs)source.push_back(p.get());
        w.receive_charge_attack(3,0,128,source);
    }
    out[0]=0;
    for(const auto&e:w.enemies){const auto&a=e.animations[0];
        if(a.file<2||a.file-2>=int(e.animation_files.size())||e.animation_files[a.file-2]!="pl14b.anm"||(a.script!=13&&a.script!=15)||out[0]>=32)continue;
        auto*r=out+1+12*out[0]++;const float heading=std::atan2(e.vy,e.vx),c=std::cos(heading),s=std::sin(heading);
        r[0]=e.age;r[1]=e.flags;r[2]=int(e.x*1000);r[3]=int(e.y*1000);r[4]=int(e.contact_angle*1000000);r[5]=int(heading*1000000);
        r[6]=int(e.contact_w);r[7]=int(e.contact_h);
        r[8]=th19::nativeEnemyRectangleContact(12*c,12*s,e.contact_angle,e.contact_w,e.contact_h,3);
        r[9]=th19::nativeEnemyRectangleContact(-12*s,12*c,e.contact_angle,e.contact_w,e.contact_h,3);
        r[10]=th19::nativeEnemyRectangleContact(20*c,20*s,e.contact_angle,e.contact_w,e.contact_h,3);r[11]=a.script;
    }
    return u32(out);
}

// Observe held-X aura damage independently of ordinary shots and release skills.
TH19_EXPORT("th19_test_aura_damage") u32 th19_test_aura_damage(i32 side,i32 setup){
    static i32 out[8];side=std::clamp(side,0,1);auto&w=g_ecl_fields[side].world;
    if(setup){g_player_collision_enabled=false;g_cpu_automatic=false;g_opponent_controls=0;
        g_ecl_fields[side].vm.start("DebugSkipFunc");w.enemies.clear();w.bullets.clear();
        g_player_projectiles.clear();g_player_hit_effects.clear();g_attacks[side]={};w.charge_region={};
        auto&q=g_charge[side];q.energy=2500;q.charge=0;q.held=false;q.cooldown=0;
        const float px=side?g_p2_x:g_p1_x,py=side?g_p2_y:g_p1_y;
        for(float dx:{0.f,55.f,60.f}){auto&e=w.spawn_enemy("",px+dx,py,100000,0,0);
            e.sprite=0;e.hitbox_w=e.hitbox_h=2;e.vm.reset();}
    }
    for(int i=0;i<3;++i)out[i]=i<int(w.enemies.size())?w.enemies[i].life:-1;
    out[3]=w.charge_region.age;out[4]=w.charge_region.held;out[5]=int(w.charge_region.radius*1000);
    out[6]=int(g_player_projectiles.size());out[7]=int(g_attacks[side].skill_damage_circles.size());return u32(out);
}

// Gameplay parity fixture: drive production state and expose observations.
TH19_EXPORT("th19_test_gameplay_parity") u32 th19_test_gameplay_parity(i32 action) {
    auto& world = g_ecl_fields[0].world;
    if (action == 1) {
        for (auto& field : g_ecl_fields) {
            field.vm.start("DebugSkipFunc");
            field.world.enemies.clear();
            field.world.bullets.clear();
            field.world.combo_attack = {};
        }
        g_cpu_automatic = false;
        g_opponent_controls = 0;
        g_attack_warning = {};
        g_player_projectiles.clear();
    }
    if (action == 2) {
        g_p1_lives = 1;
        g_barrier[0].state = 2;
        g_charge[0].energy = g_charge[0].thresholds[2];
    }
    if (action == 3) {
        for (auto& shot : g_player_projectiles) {
            if (shot.init_callback != 21) continue;
            auto& enemy = world.spawn_enemy("", shot.x, shot.y, 100000, 0, 0);
            enemy.sprite = 0;
            enemy.hitbox_w = enemy.hitbox_h = 48;
            break;
        }
    }
    if (action == 4) {
        world.combo = 5;
        for (int i = 0; i < 7; ++i) {
            auto& enemy = world.spawn_enemy("", 0, 100, 1, 0, 0);
            enemy.sprite = 0;
            world.set_spirit_kind(enemy, 2, false);
            world.damage_enemy(enemy, 1);
        }
    }
    if (action == 5) g_barrier[0].state = 1;
    static i32 state[20];
    std::fill(std::begin(state), std::end(state), 0);
    state[0] = g_charge[0].ex_level;
    state[1] = g_charge[0].boss_level;
    state[2] = g_charge[1].ex_level;
    state[3] = g_charge[1].boss_level;
    state[4] = g_gauge_warning[0].color();
    state[5] = rb_draw_field_hud_hearts[0][0].color();
    state[6] = g_vs_attack_counts[0][0];
    state[7] = g_vs_attack_counts[0][1];
    state[8] = g_charge[0].energy;
    state[9] = g_barrier[0].state;
    for (const auto& shot : g_player_projectiles) {
        if (shot.init_callback == 21) ++state[10];
    }
    state[11] = world.combo_attack.extraCredit;
    state[12] = world.combo_attack.bossCredit;
    state[13] = g_attack_warning.tier;
    state[14] = g_exit_requested;
    state[15] = g_flash_phase;
    state[16] = world.enemies.empty() ? -1 : world.enemies.back().life;
    return u32(uintptr_t(state));
}

TH19_EXPORT("th19_test_round_charge") u32 th19_test_round_charge(i32 action,i32 value){
    if(action==1){for(int side=0;side<2;++side){g_charge[side].ex_level=value;g_charge[side].boss_level=std::max(0,value-1);}}
    if(action==2)start_vs_match(false);
    if(action==3){g_player_damage[0]={};g_barrier[0].state=1;g_barrier[0].invulnerable=0;
        g_charge[0].energy=2500;g_charge[0].charge=g_charge[0].thresholds[value==4?3:2];g_charge[0].held=true;g_charge[0].cooldown=0;
        auto&b=g_ecl_fields[0].world.spawn_bullet();b.state=1;b.x=g_p1_x;b.y=g_p1_y;b.hit_width=4;b.kind=0;
        g_big_sprite=-1;g_player_collision_enabled=true;check_player_contacts();tick_charge_release(0,true,false);}
    if(action==4){g_player_damage[0]={};g_charge[0].energy=2500;g_charge[0].charge=g_charge[0].thresholds[value==4?3:2];g_charge[0].held=true;g_charge[0].cooldown=0;tick_charge_release(0,false,false);}
    return th19_test_gameplay_parity(0);
}

// Saturate both original bullet emitters while exercising native retirement,
// rendering and checkpoint code in the browser pressure test.
TH19_EXPORT("th19_test_world_pressure") u32 th19_test_world_pressure(u32 retire){
 static u32 out[6];g_player_collision_enabled=false;
 for(int side=0;side<2;++side){auto&w=g_ecl_fields[side].world;
  if(retire)for(auto&b:w.bullets)b.state=4;
  th19::LaserShooter shot;shot.type=0;shot.count1=64;shot.count2=64;shot.speed=shot.speed2=0;w.fire_bullets(shot,0,100);
  for(int n=0;n<100;++n){auto&e=w.spawn_enemy("",0,0,1,0,0);e.active=false;}
  out[side*3]=w.bullets.size();out[side*3+1]=w.enemies.size();out[side*3+2]=w.dropped_bullets;
 }return u32(out);
}
TH19_EXPORT("th19_test_spirit_pressure") u32 th19_test_spirit_pressure(i32 count){
    static u32 out[8];g_player_collision_enabled=false;
    for(int side=0;side<2;++side){auto&w=g_ecl_fields[side].world;
        if(count>0){g_ecl_fields[side].vm.start("DebugSkipFunc");
            for(int i=0;i<std::min(count,2000);++i){
                const auto arrival=th19::spiritArrival(0,2+i%3,0,0,true,false);
                w.receive_spirit(arrival,float(i%20)*14-133,float(i/20%20)*18+30);
            }
        }
        out[side*3]=w.enemies.size();out[side*3+1]=w.bullets.size();out[side*3+2]=w.spirit_requests.size();
        auto nodes=[](auto&&self,const th19::AnmVm&v)->u32{u32 n=1;for(const auto&c:v.children)n+=self(self,c);return n;};
        out[6+side]=0;for(const auto&entry:rb_draw_ecl_objects_animations[side])out[6+side]+=nodes(nodes,entry.second.vm);
    }
    return u32(out);
}
}
