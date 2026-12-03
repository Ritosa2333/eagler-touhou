#pragma once
#include "core/shared/ThrowGuard.hpp"
#include "Rules.generated.hpp"
#include "core/player/ItemPickup.hpp"
#include "core/player/ItemMotion.hpp"
#include "core/player/PlayerShotPools.hpp"
#include "core/player/PlayerBombPool.hpp"
#include "eagler/gameplay/CooperativeRules.hpp"
#include <algorithm>
#include <stdexcept>

namespace kaikeidou::multiplayer {
struct SessionOptions {
    unsigned count=2,host=0,difficulty=1,stage=0,seed=1;
    bool challenge=rules::ChallengeDefault;
    std::array<unsigned,3> selections{};
    bool valid()const {
        if(count<2||count>3||host>=count||difficulty>4||stage>6||(difficulty==4)!=(stage==6))return false;
        for(unsigned i=0;i<count;++i)if(selections[i]>=rules::Characters*rules::Weapons)return false;
        return true;
    }
};
enum Buttons:std::uint32_t {Left=1,Right=2,Up=4,Down=8,Fire=16,Bomb=32,Focus=64,Confirm=128,Pause=256,Restart=512};
struct Seat {
    ObjectRecord<240> player;
    OptionsPool options;
    PlayerShotPools shots;
    PlayerBombPool bombs;
    unsigned selection=0,held=0,pressed=0,life_taps=0,power_taps=0,power_gap=0;
    unsigned pending_lives=0,pending_bombs=0,misses=0;
    unsigned ghost_random=1,ghost_clock=0;
    int ghost_dx=0,ghost_dy=0;
    bool ghost=false,life_latched=false;
    unsigned character()const{return selection/3;}
    unsigned weapon()const{return selection%3;}
    bool operable()const{return !ghost;}
    bool ready()const{return !ghost&&(player.word(0)==0||(player.word(0)==2&&player.word(4)>=40));}
    void input(unsigned buttons){pressed=buttons&~held;held=buttons;}
};
struct SharedResources {
    std::uint32_t score=0,oxygen=0,hydrogen=0,graze=0;
    void capture(const ObjectRecord<240>& player){score=player.word(0x10);oxygen=player.word(0x1c);hydrogen=player.word(0x20);}
    void apply(ObjectRecord<240>& player)const{player.word(0x10,score);player.word(0x1c,oxygen);player.word(0x20,hydrogen);}
};
struct CooperativeState {
    enum class Gift:unsigned {None,Life,Power};
    struct ItemRoute {unsigned generation=0;int owner=-1;Gift gift=Gift::None;};
    SessionOptions config;
    std::array<Seat,3> seats;
    SharedResources team;
    std::array<ItemRoute,100> item_routes{};
    unsigned wipe_frames=0;
    std::uint64_t frame=0;
    int locked_aim_seat=-1;
    explicit CooperativeState(SessionOptions options={}):config(options){
        if(!options.valid())THKKD_THROW((std::invalid_argument("Invalid multiplayer session options")));
        for(unsigned i=0;i<config.count;++i){seats[i].selection=config.selections[i];seats[i].ghost_random=config.seed^(0x9e3779b9u*(i+1));if(!seats[i].ghost_random)seats[i].ghost_random=1;}
        team.hydrogen=rules::HydrogenRemainderByDifficulty[config.difficulty];
    }
    unsigned operable_count()const{unsigned n=0;for(unsigned i=0;i<config.count;++i)n+=seats[i].operable();return n;}
    static double distance(const ObjectRecord<240>& a,std::uint64_t x,std::uint64_t y){
        using namespace binary_float;
        auto dx=binary64(x);dx.negative=!dx.negative;dx=binary64(to_binary64(add(binary64(a.quad(0x90)),dx,rules::PrecisionBits)));
        auto dy=binary64(y);dy.negative=!dy.negative;dy=binary64(to_binary64(add(binary64(a.quad(0x98)),dy,rules::PrecisionBits)));
        return item_pickup_detail::real(to_binary64(add(multiply(dx,dx,rules::PrecisionBits),multiply(dy,dy,rules::PrecisionBits),rules::PrecisionBits)));
    }
    int recipient(const Item& item)const{
        const bool power=item.word(8)<=2&&(item.word(0x10)==0||item.word(0x10)==2);
        return eagler::cooperative::NearestPowerRecipient(config.count,
            [&](unsigned i){return seats[i].ready();},
            [&](unsigned i){return power&&seats[i].player.word(8)<rules::PowerCap;},
            [&](unsigned i){return distance(seats[i].player,item.quad(0x18),item.quad(0x20));});
    }
    ItemRoute& route(ItemPool& pool,unsigned index){
        auto& r=item_routes.at(index);
        if(r.generation!=pool.generations[index]||!pool.items[index].word(0))r={pool.generations[index],-1,Gift::None};
        return r;
    }
    int directed_recipient(ItemPool& pool,unsigned index){
        auto& r=route(pool,index);auto& item=pool.items[index];
        if(r.owner<0)return -1;
        if(r.gift==Gift::Life)return r.owner;
        if(seats[r.owner].ghost||!seats[r.owner].ready()){
            if(r.gift==Gift::Power&&!seats[r.owner].ghost)return r.owner;
            r.owner=-1;r.gift=Gift::None;item.word(0xc,0);item.quad(0x28,0);item.quad(0x30,0);item.quad(0x38,0);return -1;
        }
        if(item.word(8)<=2&&seats[r.owner].player.word(8)>=rules::PowerCap){const auto next=recipient(item);if(next>=0&&seats[next].player.word(8)<rules::PowerCap){r.owner=next;item.word(0xc,1);}}
        return r.owner;
    }
    bool can_attract(const Seat& seat,const Item& item)const{
        if(!seat.ready())return false;
        if(item.word(0xc))return true;
        if(item_pickup_detail::real(seat.player.quad(0x98))<=double(team.oxygen+team.hydrogen)&&item_pickup_detail::real(item.quad(0x20))>0)return true;
        if(item.word(8)>=item_absorption_radius_bits.size())return false;
        using namespace binary_float;
        const auto radius=binary64(to_binary64(add(binary64(seat.player.quad(0xd0)),binary64(item_absorption_radius_bits[item.word(8)]),rules::PrecisionBits)));
        auto squared=multiply(radius,radius,rules::PrecisionBits);
        if(!(seat.held&Focus))squared=multiply(squared,binary64(0x3fd3333333333333ull),rules::PrecisionBits);
        return distance(seat.player,item.quad(0x18),item.quad(0x20))<=item_pickup_detail::real(to_binary64(squared));
    }
    int motion_recipient(ItemPool& pool,unsigned index){
        if(const auto directed=directed_recipient(pool,index);directed>=0)return directed;
        auto& item=pool.items[index];auto& r=route(pool,index);
        const bool power=item.word(8)<=2&&(item.word(0x10)==0||item.word(0x10)==2);
        const auto eligible=eagler::cooperative::NearestPowerRecipient(config.count,
            [&](unsigned i){return can_attract(seats[i],item);},
            [&](unsigned i){return power&&seats[i].player.word(8)<rules::PowerCap;},
            [&](unsigned i){return distance(seats[i].player,item.quad(0x18),item.quad(0x20));});
        if(eligible<0)return -1;r.owner=eligible;
        if(power&&seats[eligible].player.word(8)>=rules::PowerCap){const auto needy=recipient(item);if(needy>=0&&seats[needy].player.word(8)<rules::PowerCap){r.owner=needy;item.word(0xc,1);}}
        return r.owner;
    }
    bool spawn_gift(ItemPool& pool,unsigned giver,unsigned receiver,Gift gift){
        const auto slot=find_free_item(pool);if(slot<0)return false;
        auto& item=pool.items[slot];item={};item.word(0,1);item.word(8,gift==Gift::Life?7:1);item.word(0xc,1);
        item.quad(0x18,seats[giver].player.quad(0x90));item.quad(0x20,seats[giver].player.quad(0x98));
        item_routes[slot]={pool.generations[slot],int(receiver),gift};return true;
    }
    void reward(bool life){
        if(!life&&config.challenge)return;
        for(unsigned i=0;i<config.count;++i){auto& seat=seats[i];
            const unsigned cap=life?rules::LifeCap:rules::BombCap,offset=life?0x14:0x18;
            if(seat.ghost){auto& pending=life?seat.pending_lives:seat.pending_bombs;pending=std::min(cap,pending+1);}
            else seat.player.word(offset,std::min(cap,seat.player.word(offset)+1));
        }
    }
    void settle_rewards(){
        while(item_pickup_detail::signed_word(team.hydrogen)>=rules::HydrogenThreshold){team.hydrogen-=rules::HydrogenThreshold-rules::HydrogenRemainderByDifficulty[config.difficulty];reward(false);}
        while(item_pickup_detail::signed_word(team.oxygen)>=rules::OxygenThreshold){team.oxygen-=rules::OxygenThreshold;reward(true);}
        team.score=std::min(team.score,999999999u);
    }
    static bool in_pickup_range(const ObjectRecord<240>& player,const Item& item){
        using namespace binary_float;
        const auto working=rules::PrecisionBits;
        auto ox=binary64(player.quad(0x90));ox.negative=!ox.negative;
        const auto dx=binary64(to_binary64(add(binary64(item.quad(0x18)),ox,working)));
        auto oy=binary64(player.quad(0x98));oy.negative=!oy.negative;
        const auto dy=binary64(to_binary64(add(binary64(item.quad(0x20)),oy,working)));
        const auto d2=add(multiply(dx,dx,working),multiply(dy,dy,working),working);
        return !d2.mantissa||d2.exponent<8;
    }
    unsigned collect(ItemPool& items,ItemPickupContext& shared_context,std::array<std::uint32_t,100>& sounds,ItemPickupServices& services){
        unsigned collected=0;ItemPool isolated;
        for(unsigned index=0;index<items.items.size();++index){auto& item=items.items[index];
            auto& routing=route(items,index);if(item.word(0)==0)continue;
            auto owner=directed_recipient(items,index);if(owner<0)owner=recipient(item);
            if(routing.gift==Gift::None&&(owner<0||!in_pickup_range(seats[owner].player,item))&&(item.word(0xc)==0||item.word(0x10)!=0)){
                const bool power=item.word(8)<=2&&(item.word(0x10)==0||item.word(0x10)==2);
                const auto touching=eagler::cooperative::NearestPowerRecipient(config.count,
                    [&](unsigned i){return seats[i].ready()&&in_pickup_range(seats[i].player,item);},
                    [&](unsigned i){return power&&seats[i].player.word(8)<rules::PowerCap;},
                    [&](unsigned i){return distance(seats[i].player,item.quad(0x18),item.quad(0x20));});
                if(touching>=0)owner=touching;
            }
            if(owner<0)continue;
            if(routing.gift==Gift::Life){
                if((seats[owner].ready()||seats[owner].ghost)&&distance(seats[owner].player,item.quad(0x18),item.quad(0x20))<256){
                    if(seats[owner].ghost)revive(unsigned(owner),true);else seats[owner].player.word(0x14,std::min(rules::LifeCap,seats[owner].player.word(0x14)+1));
                    item.word(0,0);routing={items.generations[index],-1,Gift::None};sounds[16]=1;++collected;
                }continue;
            }
            if(!seats[owner].ready())continue;
            auto& seat=seats[owner];team.apply(seat.player);isolated.items[0]=item;
            if(routing.gift==Gift::Power){isolated.items[0].word(8,1);isolated.items[0].word(0x10,0);}
            shared_context.character=seat.character();shared_context.weapon=seat.weapon();
            update_item_pickup(isolated,seat.player,seat.options,shared_context,sounds,RandomPrecision(rules::PrecisionBits),services,false);
            team.capture(seat.player);if(isolated.items[0].word(0)==0){item.word(0,0);routing={items.generations[index],-1,Gift::None};++collected;}
        }
        const auto oxygen=team.oxygen,hydrogen=team.hydrogen;settle_rewards();
        if(oxygen>=rules::OxygenThreshold)sounds[16]=1;if(hydrogen>=rules::HydrogenThreshold)sounds[17]=1;
        for(unsigned i=0;i<config.count;++i)team.apply(seats[i].player);
        return collected;
    }
    void revive(unsigned i,bool rescue){
        auto& seat=seats.at(i);if(!seat.ghost)return;
        seat.ghost=false;seat.ghost_clock=0;seat.player.word(0,0);seat.player.word(4,0);seat.player.word(0x28,rescue?rules::RescueInvulnerableFrames:rules::StageInvulnerableFrames);
        seat.player.word(0x14,std::min(rules::LifeCap,seat.pending_lives));
        seat.player.word(0x18,config.challenge?0u:std::min(rules::BombCap,2+seat.pending_bombs));
        seat.player.word(8,rules::RevivePower);seat.player.word(0x2c,0);
        reset_player_options(seat.options,seat.player,{seat.character(),seat.weapon()},0,item_pickup_detail::power_level(rules::RevivePower,rules::PrecisionBits));
        seat.pending_lives=seat.pending_bombs=seat.life_taps=seat.power_taps=0;seat.life_latched=false;
    }
    void stage_clear(){for(unsigned i=0;i<config.count;++i)revive(i,false);wipe_frames=0;locked_aim_seat=-1;}
    void drift_ghosts(){
        for(unsigned i=0;i<config.count;++i){auto& seat=seats[i];if(!seat.ghost)continue;
            const auto next=[&]{auto& v=seat.ghost_random;v^=v<<13;v^=v>>17;v^=v<<5;return v;};
            if(seat.ghost_clock++%rules::GhostDirectionFrames==0){seat.ghost_dx=int(next()%97)-48;seat.ghost_dy=int(next()%81)-40;}
            for(const auto [offset,delta]:std::array<std::array<int,2>,2>{{{{0x90,seat.ghost_dx}},{{0x98,seat.ghost_dy}}}}){
                using namespace binary_float;const auto change=binary64(options_detail::bits(double(delta)/128));const auto bits=to_binary64(add(binary64(seat.player.quad(offset)),change,rules::PrecisionBits));
                const double value=std::clamp(item_pickup_detail::real(bits),offset==0x90?8.:16.,offset==0x90?376.:432.);seat.player.quad(offset,options_detail::bits(value));
            }
            seat.player.word(0x88,(seat.ghost_clock/10)%4);
        }
    }
    int life_recipient(unsigned giver)const{
        const auto& p=seats[giver];int best=-1;
        if(!p.ready()||(p.held&Fire)||p.life_latched||p.player.word(0x14)==0)return best;
        for(unsigned j=0;j<config.count;++j){const auto& q=seats[j];
            if(giver==j||(!q.ready()&&!q.ghost)||(!q.ghost&&q.player.word(0x14)>=rules::LifeCap)||distance(p.player,q.player.quad(0x90),q.player.quad(0x98))>rules::TransferRadius*rules::TransferRadius)continue;
            if(best<0||q.ghost>seats[best].ghost||(q.ghost==seats[best].ghost&&q.player.word(0x14)<seats[best].player.word(0x14)))best=int(j);
        }return best;
    }
    // 出现可领取者后才扣除资源，恢复和菜单帧由宿主决定是否调用。
    void transfers(ItemPool& items){
        static_assert(rules::TransferTaps==eagler::cooperative::TransferTaps&&rules::TransferWindow==eagler::cooperative::TransferTapWindow);
        for(unsigned i=0;i<config.count;++i){auto& p=seats[i];
            if(!(p.held&Focus))p.life_latched=false;
            if((p.pressed&Focus)&&!(p.held&Fire))p.power_taps=p.power_gap=0;
            if(p.power_gap<rules::TransferWindow+1)++p.power_gap;if(p.power_gap>rules::TransferWindow)p.power_taps=0;
            if(!p.ready()){p.life_taps=0;continue;}
            const auto receiver=life_recipient(i);
            if(eagler::cooperative::AdvanceLifeTransfer(p.life_taps,(p.pressed&Focus)!=0,receiver>=0)){
                auto& q=seats[receiver];
                if(q.ghost||spawn_gift(items,i,unsigned(receiver),Gift::Life)){
                    p.player.word(0x14,p.player.word(0x14)-1);if(q.ghost)revive(unsigned(receiver),true);p.life_latched=true;
                }
            }
            if(p.pressed&Fire){p.power_gap=0;if(++p.power_taps<rules::TransferTaps)continue;p.power_taps=0;
                const auto target=eagler::cooperative::LowestPower(config.count,
                    [&](unsigned j){const auto& q=seats[j];return i!=j&&q.ready()&&q.player.word(8)<rules::PowerCap&&distance(p.player,q.player.quad(0x90),q.player.quad(0x98))<=rules::TransferRadius*rules::TransferRadius;},
                    [&](unsigned j){return seats[j].player.word(8);},[](unsigned){return rules::PowerGift;});
                if(target>=0&&p.player.word(8)>=rules::PowerGift&&spawn_gift(items,i,unsigned(target),Gift::Power))p.player.word(8,p.player.word(8)-rules::PowerGift);
            }
        }
    }
    bool update_wipe(){if(operable_count()==0)++wipe_frames;else wipe_frames=0;return wipe_frames>=rules::WipeWaitFrames;}
    std::uint32_t scale_damage(std::uint32_t amount,unsigned& remainder)const{
        const auto count=operable_count();const auto numerator=rules::DamageNumerators[count>0?count-1:0];
        const auto value=std::uint64_t(amount)*numerator+remainder;remainder=unsigned(value%rules::DamageDenominator);return std::uint32_t(value/rules::DamageDenominator);
    }
};
}
