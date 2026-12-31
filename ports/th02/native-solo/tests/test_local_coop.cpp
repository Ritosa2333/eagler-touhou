#include "confirmed_coop.hpp"
#include <iostream>
#include <source_location>

using namespace soew;

void check(bool ok,std::source_location at=std::source_location::current()){
    if(!ok)throw std::runtime_error("Local co-op assertion at line "+std::to_string(at.line()));
}

void check_shots(){
    for(unsigned type=0;type<3;++type){
        const auto run=[&](unsigned capacity){
            PlayerShots shots;shots.slots.resize(capacity);shots.level=9;shots.shot_type=type;
            IRand seed(1234);RandomRing random;random.fill(seed);shots.random=&random;
            ShotInput fire;fire.event(true,ShotInputMode::Fast);
            std::size_t peak=0;
            for(unsigned f=0;f<2400;++f){
                const unsigned page=f&1;
                shots.target_x=f%360<180?385:40;shots.target_y=f%360<180?120:380;
                shots.begin_frame(page);
                shots.input(fire.tick(ShotInputMode::Fast),page,208,344,Down);
                peak=std::max(peak,std::size_t(std::count_if(shots.slots.begin(),shots.slots.end(),[](const auto &s){return s.flag==1;})));
                shots.update(page,f);
            }
            return std::pair{shots.fired,peak};
        };
        const auto expanded=run(PlayerShots::coop_capacity);
        check(expanded==run(1024)&&expanded.second<PlayerShots::coop_capacity);
        std::cout<<"Fast full power "<<char('A'+type)<<": peak "<<expanded.second<<" slots, "<<expanded.first<<" shots\n";
    }
    PlayerShots solo,coop;
    coop.slots.resize(PlayerShots::coop_capacity);
    PlayerShots::Slot shot;
    shot.flag=1;shot.position[0]={1600,1600};
    solo.slots[35]=coop.slots.back()=shot;
    check(solo.damage(0,96,96)==0&&coop.damage(0,96,96)>0);
}

void check_boss_damage(){
    BossDamage total;
    total.add(15,3);check(total==5);
    total.add(10,2);check(total==10);
    total.add(9,1);check(total==19);

    MarisaCore marisa;
    marisa.phase=MarisaCore::Phase::DeployOrbs;
    marisa.phase_frame=140;
    marisa.orbs[0].active=marisa.orbs[1].active=true;
    marisa.orbs[0].hits=109;
    MarisaCore::Hooks h;
    h.damage_divisor=3;
    h.orb_damage=[](int,int,int,int){return 120u;};
    h.random8=[](){return 0u;};
    for(unsigned i=1;i<=3;++i){
        marisa.update(h);
        check(marisa.orbs[0].hits.sixths()==109*6+2*i);
        check(marisa.orbs[1].hits.sixths()==2*i);
        check(marisa.orbs[0].dying==(i==3)&&!marisa.orbs[1].dying);
    }
}

void check_midboss_damage(const std::filesystem::path &assets){
    auto scene=EncounterScene::load(assets,1,0,1,2,3);
    scene.combat_enabled=scene.survival_enabled=scene.midboss2_enabled=true;
    scene.enable_coop(LocalCoopConfig{3,1,1,2,3,{0,1,2}});
    auto &boss=scene.midboss2;
    boss.active=true;boss.phase_frame=2;boss.top.fill(80);
    const auto shoot=[&]{
        PlayerShots::Slot shot;
        shot.flag=1;shot.position.fill({200*16,90*16});
        scene.seat_shots(0).slots[0]=shot; // Six raw damage at power level zero.
        scene.tick(0);
        check(boss.hit_flash);
    };
    shoot();check(boss.damage_taken.sixths()==2);
    scene.seat_life(2).game_over=true;
    shoot();check(boss.damage_taken.sixths()==5);
    scene.seat_life(1).game_over=true;
    shoot();check(boss.damage_taken.sixths()==11);
    scene.coop->revive(scene.seat_motion(2),scene.seat_life(2),2);
    shoot();check(boss.damage_taken.sixths()==14);
    boss.phase_frame=319; // After the entrance, accept the full hit before scaling.
    shoot();check(boss.damage_taken.sixths()==32);
}

void check_ghost_layer(const std::filesystem::path &assets){
    auto scene=EncounterScene::load(assets,0,0,1,2,3);
    scene.combat_enabled=scene.survival_enabled=true;
    scene.enable_coop({.count=2,.shots={0,0,0}});
    const auto pos=scene.coop->spawn(1);
    auto &player=scene.seat_life(0);player.draw={pos.x,pos.y+12};
    auto &ghost=scene.seat_life(1);ghost.pattern.reset();
    auto &shot=scene.seat_shots(0).slots[0];
    shot.render_pattern=48;
    shot.position.fill({std::uint16_t((pos.x+8)*16),std::uint16_t((pos.y+20)*16)});
    const auto draw=[&](bool show_ghost){
        ghost.game_over=show_ghost;
        std::vector<std::uint32_t> pixels(640*400);
        scene.render(pixels);
        return pixels;
    };
    player.pattern.reset();
    const auto terrain=draw(false),ghost_only=draw(true);
    check(ghost_only!=terrain);
    const auto verify=[&]{
        const auto foreground=draw(false),both=draw(true);
        unsigned overlap=0;
        for(std::size_t i=0;i<terrain.size();++i){
            if(foreground[i]==terrain[i]||ghost_only[i]==terrain[i])continue;
            check(both[i]==foreground[i]);
            ++overlap;
        }
        check(overlap>0);
    };
    player.pattern=0;verify();
    player.pattern.reset();shot.flag=1;verify();
}

void check_player_view(const std::filesystem::path &assets){
    auto scene=EncounterScene::load(assets,0,0,1,2,3);
    scene.combat_enabled=scene.survival_enabled=scene.pickup_enabled=true;
    scene.enable_coop({.count=3,.shots={0,1,2}});
    const auto draw=[&](std::optional<unsigned> viewer=std::nullopt){
        std::vector<std::uint32_t> pixels(640*400);
        scene.render(pixels,true,false,scroll_subpixels,nullptr,1,viewer);
        return pixels;
    };
    for(unsigned i=0;i<3;++i)scene.seat_life(i).pattern.reset();
    const auto background=draw();
    for(unsigned i=0;i<3;++i){
        const int x=64+120*int(i);
        auto &player=scene.seat_motion(i);player.x=x;player.y=320;
        auto &life=scene.seat_life(i);life.pattern=0;life.draw={x,320};
        auto &shots=scene.seat_shots(i);shots.option_left=x-8;shots.option_top=288;
        auto &shot=shots.slots[0];shot.flag=1;shot.render_pattern=48;
        shot.position.fill({std::uint16_t(x*16),100*16});
        scene.seat_pickups(i).power=8;
    }
    const auto shared=draw();
    for(unsigned local=0;local<3;++local){
        const auto view=draw(local);
        for(unsigned i=0;i<3;++i){
            const unsigned alpha=i==local?256:129;
            const int x=64+120*int(i);
            for(const auto [top,bottom]:std::array{std::pair{96,160},std::pair{280,320},std::pair{320,384}}){
                unsigned visible=0;
                for(int y=top;y<bottom;++y)for(int col=x-8;col<x+72;++col){
                    const auto at=y*640+col;
                    std::uint32_t expected=0;
                    for(auto shift:{0,8,16})expected|=((((shared[at]>>shift)&255)*alpha+((background[at]>>shift)&255)*(256-alpha))>>8)<<shift;
                    check(view[at]==expected);
                    if(shared[at]!=background[at])++visible;
                }
                check(visible>0);
            }
        }
    }
    check(coop_art::view_opacity(false,false,0,0)==51);
    check(coop_art::view_opacity(false,false,30,40)==51);
    check(coop_art::view_opacity(false,false,60,0)==91);
    check(coop_art::view_opacity(false,false,69,0)==129);
    check(coop_art::view_opacity(false,true,120,0)==80);
    check(coop_art::view_opacity(true,true,0,0)==80);
    check(draw()==shared);

    // When bodies overlap, whichever seat is local keeps its original colors.
    auto &p1=scene.seat_life(0);auto &p2=scene.seat_life(1);
    p2.draw=p1.draw;
    scene.seat_motion(1).x=scene.seat_motion(0).x;
    const auto check_overlap=[&](unsigned local,PlayerLife &remote){
        remote.pattern.reset();const auto only_local=draw(local);
        remote.pattern=0;const auto both=draw(local);
        for(int y=320;y<368;++y)for(int x=64;x<96;++x)check(only_local[y*640+x]==both[y*640+x]);
    };
    check_overlap(0,p2);check_overlap(1,p1);
}

void check_focus_view(const std::filesystem::path &assets){
    auto scene=EncounterScene::load(assets,0,0,1,2,3);
    scene.combat_enabled=scene.survival_enabled=true;
    scene.enable_coop({.count=3,.shots={0,1,2}});
    scene.coop->input.fill(Focus);
    scene.tick(Focus);
    std::vector<std::uint32_t> pixels(640*400);
    const auto verify=[&](std::optional<unsigned> viewer){
        scene.render(pixels,true,false,scroll_subpixels,nullptr,1,viewer);
        for(unsigned seat=0;seat<3;++seat){
            const auto &p=scene.seat_motion(seat);
            check(p.focused);
            const auto at=(p.y+21)*640+p.x+16;
            const bool marker=pixels[at]==0xffffff&&pixels[at+1]==0xffd9dc&&
                pixels[at+2]==0xff697d&&pixels[at+3]==0xb7153d&&pixels[at+4]==0x281020;
            check(marker==(!viewer||*viewer==seat));
        }
    };
    for(unsigned seat=0;seat<3;++seat)verify(seat);
    verify(std::nullopt); // Spectators retain the shared view.
}

void check_limited_touch(){
    PlayerMotion player(1);
    player.x=389;
    CoopPointerMotion pointer;
    pointer.sample(pointer_radial|pointer_active|pointer_begin|(400ull<<12),false);
    player.tick(0,&pointer);
    check(player.x==390&&pointer.x==0);
    pointer.sample(pointer_radial|pointer_active|(16368ull<<12),false);
    player.tick(0,&pointer);
    check(player.x==389);
    const int start=player.y;
    pointer.sample(pointer_radial|pointer_active|(32ull<<26),false,true);
    player.tick(Focus,&pointer);
    check(player.y==start+1);
}

void check_marisa_orb_damage(const std::filesystem::path &assets){
    auto scene=EncounterScene::load(assets,3,0,1,2,3);
    scene.marisa_enabled=scene.combat_enabled=true;
    scene.enable_coop({.count=3,.stage=3,.shots={0,0,0}});
    auto &boss=scene.marisa;
    boss.phase=MarisaCore::Phase::DeployOrbs;
    boss.phase_frame=140;
    auto &orb=boss.orbs[0];
    orb.active=true;
    const auto hit=[&]{
        orb.x=80;orb.y=64;
        auto &shot=scene.seat_shots(0).slots[0];
        shot={};shot.flag=1;shot.position.fill({92*16,80*16});
        scene.tick(0);
        check(orb.hit_flash);
    };
    hit();check(orb.hits.sixths()==2);
    scene.seat_life(1).game_over=true;
    hit();check(orb.hits.sixths()==5);
    scene.seat_life(2).game_over=true;
    hit();check(orb.hits.sixths()==11);
}

void check_coop_targeting(const std::filesystem::path &assets){
    auto scene=EncounterScene::load(assets,0,0,1,2,3);
    scene.survival_enabled=true;
    scene.enable_coop(LocalCoopConfig{3,0,1,2,3,{0,0,0}});
    auto &p1=scene.seat_life(0),&p2=scene.seat_life(1),&p3=scene.seat_life(2);
    check(scene.aim_seat(144,100)==0&&scene.aim_seat(304,100)==1&&scene.aim_seat(224,100)==2);
    scene.marisa_enabled=true;
    scene.marisa.left=264;
    check(scene.boss_aim_seat(0)==1);
    scene.marisa.left=184;
    check(scene.boss_aim_seat(0)==2);
    scene.marisa_enabled=false;
    // A path can teleport and chase in the same tick. P1 is left of both
    // hazards, P2 is to their right, and P3 would be closest but is a ghost.
    p3.game_over=true;
    auto &enemy=scene.runtime.enemies.slots[0];
    enemy.raw[0xe]=1;
    scene.script.paths.at(scene.script.enemies.at(0).path_slot).bytes={4,28,36,9,10,12};
    auto &bullet=scene.bullet_core.bullets[0];
    bullet.flag=1;bullet.kind=EnemyBulletRequest::Bullet16;bullet.motion=0x80;
    bullet.position.fill({240*16,280*16});
    scene.bullet_core.special.u1=4;
    const auto page=scene.runtime.page;
    scene.tick(0);
    check(!scene.runtime.blocked&&enemy.word(page*4)>224);
    check(bullet.velocity[0]>0);
    p1.game_over=true;
    check(scene.aim_seat(144,360)==1&&scene.boss_aim_seat(0)==1);
    p2.hit=true;
    check(!scene.boss_aim_seat(0)&&scene.aim_player(144,360)==EncounterScene::neutral_target);
    p2.hit=false;p2.miss_active=true;
    check(!scene.aim_seat(304,360));
    scene.coop->revive(scene.seat_motion(2),p3,2);
    check(scene.aim_seat(304,360)==2&&scene.boss_aim_seat(0)==2);
    p2.miss_active=false;
    check(scene.aim_seat(224,360)==2);
    scene.coop->config.count=2;
    check(scene.aim_seat(224,360)==1);
    scene.coop->revive(scene.seat_motion(0),p1,0);
    scene.coop->spawn_at(scene.seat_motion(1),p2,1);
    scene.ticks=0;check(scene.aim_seat(224,360)==0);
    scene.ticks=120;check(scene.aim_seat(224,360)==1);
}

void check_repeat_rescue(const std::filesystem::path &assets){
    auto scene=EncounterScene::load(assets,0,0,1,2,3);
    scene.enable_coop(LocalCoopConfig{3,0,1,2,3,{0,0,0}});
    auto &c=*scene.coop;
    auto &donor=scene.seat_life(0),&receiver=scene.seat_life(2);
    c.spawn_at(scene.seat_motion(0),donor,2);
    receiver.lives=0;
    for(unsigned attempt=0;attempt<2;++attempt){
        check(scene.coop_hit(2));
        for(unsigned i=0;i<24;++i){
            receiver.player_phase_begin();
            receiver.player_phase_end(i%2,0);
        }
        check(receiver.game_over&&!scene.coop_hit(2));
        for(unsigned press=1;press<=5;++press){
            c.input[0]=Focus;scene.step_rescue();
            c.input[0]=0;scene.step_rescue();
            check(receiver.game_over==(press<5));
        }
        check(donor.lives==1-attempt&&donor.bombs==1-attempt);
        check(receiver.input_allowed()&&receiver.bombs==1&&receiver.lives==0);
        check(receiver.invincibility==150&&!receiver.miss_active);
        for(unsigned i=0;i<150;++i){
            check(!scene.coop_hit(2));
            receiver.player_phase_begin();
        }
    }
}

void check_run(const std::filesystem::path &assets){
    auto scene=EncounterScene::load(assets,0,0,1,2,3);
    scene.combat_enabled=scene.survival_enabled=scene.pickup_enabled=true;
    scene.enable_effects(1234);scene.enable_bombing();
    scene.enable_coop(LocalCoopConfig{3,0,1,2,3,{0,1,2}});
    auto &c=*scene.coop;
    check(scene.alive_count()==3);
    check(scene.seat_motion(0).x==128&&scene.seat_motion(1).x==288&&scene.seat_motion(2).x==208);
    LocalCoopState duo;duo.config.count=2;
    check(duo.spawn(0).x==176&&duo.spawn(1).x==240);
    check(scene.seat_shots(0).slots.size()==128&&scene.seat_shots(2).slots.size()==128);

    const auto tick=[&]{scene.tick(c.input[0]);};
    c.input={Right|Shot,Down|Shot,Left|Shot};
    tick();
    check(scene.seat_motion(0).x>128&&scene.seat_motion(1).y>336&&scene.seat_motion(2).x<208);
    check(scene.seat_shots(0).fired&&scene.seat_shots(1).fired&&scene.seat_shots(2).fired);

    c.input={0,Bomb,Bomb};
    tick();
    check(scene.bomb.active&&scene.bomb.shot_type==1&&c.bomb_owner==1);
    check(scene.seat_life(0).bombs==3&&scene.seat_life(1).bombs==2&&scene.seat_life(2).bombs==3);
    for(unsigned i=0;i<3;++i)check(scene.seat_life(i).bomb_invincible);
    c.input={};
    for(unsigned i=0;scene.bomb.active&&i<700;++i)tick();
    check(!scene.bomb.active&&!scene.seat_life(2).bomb_invincible);
    auto &receiver=scene.seat_life(0);auto &donor=scene.seat_life(1);
    receiver.invincibility=0;receiver.lives=0;scene.seat_pickups(0).power=40;
    const auto &p=scene.seat_motion(0);
    auto &bullet=scene.bullet_core.bullets[0];bullet.flag=1;
    const std::array<std::uint16_t,2> bullet_pos{std::uint16_t((p.x+12)*16),std::uint16_t((p.y+16)*16)};
    bullet.position={bullet_pos,bullet_pos};
    scene.lasers.add(32,24,120,60);
    tick();
    check(receiver.hit&&!scene.lasers.slots[0].flag&&bullet.flag!=1);
    for(unsigned i=0;i<26;++i)tick();
    check(receiver.game_over&&!scene.run_over()&&scene.alive_count()==2);

    const auto before=donor.lives;
    scene.score_core.score=99999;
    scene.score_core.add(1);
    tick();
    check(receiver.game_over&&receiver.lives==1&&donor.lives==before+1);
    auto &third=scene.seat_life(2);
    const auto drop_at_donor=[&](unsigned type){
        const auto &p=scene.seat_motion(1);
        check(scene.items.add(p.x+8,p.y+8,type,scene.item_spare_stock()));
        tick();
    };
    donor.bombs=3;third.bombs=5;
    const auto ghost_bombs=receiver.bombs;
    drop_at_donor(ItemCore::Bomb);
    check(donor.bombs==4&&third.bombs==5&&receiver.bombs==ghost_bombs);
    third.bombs=3;
    drop_at_donor(ItemCore::Bomb);
    check(donor.bombs==5&&third.bombs==4&&receiver.bombs==ghost_bombs);
    third.lives=5;
    drop_at_donor(ItemCore::OneUp);
    check(receiver.game_over&&receiver.lives==2&&donor.lives==before+2&&third.lives==5&&third.bombs==5);
    third.bombs=4;
    scene.score_core.score=199999;
    scene.score_core.add(1);
    tick();
    check(receiver.game_over&&receiver.lives==3&&receiver.bombs==ghost_bombs&&
          donor.lives==before+3&&third.lives==5&&third.bombs==5);
    receiver.lives=2; // Keep the rescue test's original reserve count.
    const auto spare=donor.lives,stock=donor.bombs;
    c.spawn_at(scene.seat_motion(1),donor,0);
    // A physical held Shot disqualifies rescue even on an autofire off tick.
    c.fire_held[1]=true;
    c.input[1]=Focus;scene.step_rescue();
    check(c.rescue[1].presses==0);
    c.fire_held[1]=false;
    for(unsigned i=0;i<5;++i){
        c.input[1]=0;scene.step_rescue();
        c.input[1]=Focus;scene.step_rescue();
        if(i<4)check(receiver.game_over);
    }
    check(!receiver.game_over&&receiver.lives==2&&receiver.bombs==1&&receiver.invincibility==150);
    check(scene.seat_pickups(0).power==40&&donor.lives==spare-1&&donor.bombs==stock/2);

    for(unsigned i=0;i<3;++i)scene.seat_life(i).lives=5;
    drop_at_donor(ItemCore::OneUp);
    check(receiver.lives==5&&receiver.bombs==2&&donor.bombs==stock/2+1&&third.bombs==5);
    scene.score_core.score=300000;
    scene.dialogue_bonus();
    check(receiver.lives==5&&receiver.bombs==3&&donor.bombs==stock/2+2&&third.bombs==5);

    receiver.game_over=true;
    receiver.lives=2;
    scene.transition.phase=StageTransition::Phase::Ready;
    const auto next=scene.next_stage();
    check(next.alive_count()==3&&!next.seat_life(0).game_over&&next.seat_life(0).lives==2);
    for(unsigned i=0;i<3;++i)scene.seat_life(i).game_over=true;
    check(scene.run_over());
    scene.update_continue(0,false);scene.update_continue(0,false);scene.update_continue(OK,false);
    check(scene.alive_count()==3&&scene.continues_used==1);
}

void check_challenge_keep_bullets(const std::filesystem::path &assets){
    for(bool keep:{false,true}){
        auto scene=EncounterScene::load(assets,0,0,1,2,0);
        scene.combat_enabled=scene.survival_enabled=scene.bomb_enabled=true;
        scene.enable_coop({.count=2,.lives=2,.bombs=0,.shots={0,0,0}});
        ConfirmedCoop run;
        run.challenge=true;
        run.challenge_keep_bullets=keep;
        ReplaySession session;
        const auto tick=[&]{
            const auto step=run.step(scene,session,run.frame,{Bomb,Bomb,0});
            check(step.consumed_tick&&step.status==ReplayStepStatus::Running);
        };
        const auto &p=scene.seat_motion(1);
        auto &hit=scene.bullet_core.bullets[0];
        auto &other=scene.bullet_core.bullets[1];
        hit.flag=other.flag=1;
        hit.position.fill({std::uint16_t((p.x+12)*16),std::uint16_t((p.y+16)*16)});
        other.position.fill({48*16,72*16});
        scene.lasers.slots[0].flag=1;
        tick();
        check(scene.seat_life(1).hit&&!scene.seat_life(0).hit&&!scene.bomb.active);
        check((hit.flag==1)==keep&&(other.flag==1)==keep&&(scene.lasers.slots[0].flag==1)==keep);
        for(unsigned i=0;i<75;++i)tick();
        check(run.challenge_counts[0]==0&&run.challenge_counts[1]==1);
        const auto &life=scene.seat_life(1);
        check(life.total_misses==1&&life.lives==2&&life.bombs==0&&!life.hit&&!life.game_over);
        check((hit.flag==1)==keep&&(other.flag==1)==keep&&(scene.lasers.slots[0].flag==1)==keep);
    }
}

int main(int argc,char **argv){
    try{
        check_limited_touch();
        check_shots();
        check_boss_damage();
        if(argc>1&&argv[1][0]){
            check_midboss_damage(argv[1]);
            check_marisa_orb_damage(argv[1]);
            check_ghost_layer(argv[1]);
            check_player_view(argv[1]);
            check_focus_view(argv[1]);
            check_coop_targeting(argv[1]);
            check_repeat_rescue(argv[1]);
            check_run(argv[1]);
            check_challenge_keep_bullets(argv[1]);
        }
        return 0;
    }catch(const std::exception &error){std::cerr<<error.what()<<'\n';return 1;}
}
