#include <eagler/gameplay/CooperativeRules.hpp>
#if TH15_MULTIPLAYER
#include "GameBattle.hpp"
#include "MultiplayerPilot.hpp"
#include "MultiplayerEconomy.hpp"
#include <algorithm>
namespace th15 {
namespace {
double distance2(const Vec3& a,const Vec3& b){const double x=double(a.x)-b.x,y=double(a.y)-b.y;return x*x+y*y;}
}
// A shared fragment reaches each pilot once through the native stock rules.
// Full-life pilots convert their own piece to a Bomb piece; ghosts bank lives.
bool GameBattle::mp_reward_fragment(){
    if(mp_options.replay_legacy_stage_flow){
        std::array<PlayerLifeSession*,3> stocks{};for(unsigned s=0;s<mp_options.seat_count;++s)stocks[s]=&pilots[s]->session;
        const auto added=multiplayer_legacy_fragment(mp_fragments,score.life_piece_tier,score.difficulty,stocks,mp_options.seat_count);
        for(unsigned s=0;s<mp_options.seat_count;++s){auto& p=*pilots[s];p.owned_life_piece_tier=score.life_piece_tier;
            if(added[s]&&(!p.sound(17,true)||!p.notice(4)))return false;
            if(!p.life_hud(p.session.extra_lives,p.session.life_pieces))return false;
        }
        return true;
    }
    for(unsigned s=0;s<mp_options.seat_count;++s){auto& p=*pilots[s];
        if(!p.collection->award_life_piece())return fail(p.collection->error);
    }
    mp_fragments=session.life_pieces;
    return true;
}
bool MultiplayerPilot::revive(bool rescued){
    const auto position=player->motion.position;
    if(bomb&&!bomb->stop())return world.fail(bomb->error);
    session.extra_lives=std::max(session.extra_lives,0);session.power=score.max_power/2;session.bombs=player->life.base_bombs;
    if(!player->visuals.pose(0)||!player->reset_for_stage())return world.fail(player->error);
    player->motion.position=position;player->motion.position_fixed={truncate_int(position.x*128),truncate_int(position.y*128)};player->motion.snap_options();
    player->life.age.set(60);player->life.invulnerability.set(rescued?280:120);
    world.mp_team_wipe=0;
    ghost=false;ghost_clock=0;ghost_dx=ghost_dy=0;life_hold=power_taps=power_gap=0;life_latched=false;keys={};input={};spell_startup_bomb=false;
    return life_hud(session.extra_lives,session.life_pieces)&&bomb_hud(session.bombs,session.bomb_pieces);
}
bool GameBattle::mp_spawn_transfer(i32 kind,const Vec3& position,unsigned target){
    const auto id=items->spawn(kind,position,0,0);if(!id)return false;
    mp_gift_targets[id-1]=int(target);return true;
}
namespace {
bool can_donate_life(const MultiplayerPilot& p){
    return p.alive()&&!(p.keys.held&1)&&!p.life_latched&&p.session.extra_lives>0;
}
void life_candidates(const GameBattle& battle,unsigned giver,eagler::cooperative::LifeRecipient& best){
    const auto& p=*battle.pilots[giver];
    for(unsigned j=0;j<battle.mp_options.seat_count;++j){
        if(j==giver)continue;
        const auto& q=*battle.pilots[j];
        if(!q.ghost&&(!q.alive()||q.session.extra_lives>=8))continue;
        const double distance=distance2(p.player->motion.position,q.player->motion.position);
        if(distance<=400)best.consider(int(j),q.ghost,q.session.extra_lives,distance);
    }
}
}
// A HUD preview never reserves a recipient or controls the donor's taps.
int GameBattle::mp_life_receiver(unsigned giver)const{
    if(giver>=mp_options.seat_count||!pilots[giver]||!can_donate_life(*pilots[giver]))return -1;
    eagler::cooperative::LifeRecipient preview;
    life_candidates(*this,giver,preview);
    return preview.seat;
}
bool GameBattle::mp_update_rules(){
    const bool active=!(input.game_flags&(4|0x70|0x4000|0x10000));
    for(unsigned i=0;i<mp_options.seat_count;++i){auto& p=*pilots[i];const auto held=p.keys.held;
        if((p.keys.pressed&8)&&!(held&1))p.power_taps=p.power_gap=0;
        if(!(held&8))p.life_latched=false;
        if(p.power_gap<25)++p.power_gap;if(p.power_gap>24)p.power_taps=0;
        if(!p.alive()||!active){p.life_hold=0;continue;}
        bool valid=true;
        const bool sent=eagler::cooperative::TryLifeTransfer(p.life_hold,(p.keys.pressed&8)!=0,can_donate_life(p),
            [&](auto& best){life_candidates(*this,i,best);},
            [&](const auto& best){
                const auto seat=unsigned(best.seat);
                auto& q=*pilots[seat];
                if(best.revive)valid=q.revive(true)&&p.sound(17,true);
                else{
                    if(!mp_spawn_transfer(5,p.player->motion.position,seat))return false;
                    ItemState life;life.kind=5;
                    valid=q.collection->award(life);
                }
                if(!valid){
                    q.session.extra_lives=best.lives;
                    q.ghost=best.revive;
                    return false;
                }
                --p.session.extra_lives;
                return true;
            });
        if(!valid)return false;
        if(sent){
            p.life_latched=true;
            if(!p.life_hud(p.session.extra_lives,p.session.life_pieces))return false;
        }
        int receiver=-1;
        if(p.keys.pressed&1){if(p.power_gap>24)p.power_taps=0;p.power_gap=0;
            if(++p.power_taps>=5){p.power_taps=0;receiver=-1;
                if(multiplayer_can_give_power(p.session.power,p.session.power_step))for(unsigned j=0;j<mp_options.seat_count;++j){if(i==j)continue;const auto& q=*pilots[j];
                    if(!q.alive()||q.session.power>=score.max_power||distance2(p.player->motion.position,q.player->motion.position)>400)continue;
                    if(receiver<0||i64(q.session.power)*pilots[unsigned(receiver)]->session.power_step<i64(pilots[unsigned(receiver)]->session.power)*q.session.power_step)receiver=int(j);
                }
                if(receiver>=0&&mp_spawn_transfer(3,p.player->motion.position,unsigned(receiver))){p.session.power-=p.session.power_step;if(!p.options_changed())return false;}
            }
        }
    }

    // Count once after all pilots have updated. A zero stock can still
    // belong to a live pilot or to one in the native death animation.
    if(!active)return true;
    bool all_ghost=!mp_options.challenge;
    for(unsigned seat=0;seat<mp_options.seat_count;++seat)all_ghost&=pilots[seat]->ghost;
    if(!eagler::cooperative::AdvanceTeamWipe(mp_team_wipe,all_ghost))return true;
    return check(game_over_begin?game_over_begin():presentation.game_over(),"Multiplayer game-over failed");
}
}
#endif
