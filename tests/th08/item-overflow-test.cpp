#include "ItemUpdate.hpp"
#include <cassert>
#include <memory>
#include <cstdio>
using namespace th08;
// Pool removal is outside the motion/collection seam under test.
void th08::ItemPool::remove(ItemState& item){item.active=0;}
struct PoolActions:ItemPoolActions {
    void animation(AnmVm&,i32)override{}void sprite(AnmVm&,i32)override{}
    void effect(i32,const Vec3&,i32,u32)override{}void draw(AnmVm&)override{}
};
struct Actions:ItemUpdateActions {
    unsigned forwarded=0,collected=0,removed_items=0,sounds=0,penalties=0;
    u32 assigned=0,collector=3,sound_owner=3;
    u32 owner_for(ItemState&)override{return assigned;}
    u32 auto_collect_owner(ItemState&)override{return 3;}
    u32 overflow_owner(ItemState& item,u32 owner)override{
        assert(owner==assigned);
        if(owner==0){++forwarded;item.state=1;assigned=1;}
        return assigned;
    }
    bool touching(u32,const Vec3& p,const Vec3&)override{return p.y>=350;}
    void collect(u32 seat,ItemState&)override{++collected;collector=seat;}
    void item_sound(u32 seat,i32,i32)override{++sounds;sound_owner=seat;}
    void removed(ItemState&)override{++removed_items;}
    void animation_step(AnmVm&)override{}void sound(i32,i32)override{}void subtract_rank(i32)override{++penalties;}
};
int main(){
    auto state=std::make_unique<ItemPoolState>();state->reset();Rng random;PoolActions pool_actions;
    auto pool=std::make_unique<ItemPool>(*state,random,pool_actions);Actions actions;
    ItemUpdateContext context;context.player={0,400,0};context.power=128;
    ShotProfile human{},focus{};human.item_radius=8;human.item_fall_speed=1;
    ItemUpdate update(*state,*pool,context,human,focus,actions);update.timing.rate=1;
    ItemUpdateContext recipient;recipient.player={0,360,0};
    update.bind_player(1,recipient,human,focus);
    auto& item=state->items[0];item.active=1;item.type=0;item.position={0,349,0};item.velocity={0,2,0};
    state->head.next=&item;update.update();
    assert(item.position.y==351&&item.state==1&&item.active&&actions.forwarded==1&&actions.collected==0);
    assert(!actions.sounds&&!actions.removed_items&&!context.replay_flags&&!recipient.replay_flags);
    update.update();
    assert(!item.active&&actions.removed_items==1&&actions.forwarded==1);
    assert(actions.collected==1&&actions.collector==1);
    assert(actions.sounds==1&&actions.sound_owner==1);
    assert(!context.replay_flags&&(recipient.replay_flags&0x40));
    // A life that has been credited is visible near the receiver, but
    // neither contact nor a lost target may collect it a second time.
    for(bool disappears:{false,true}){
        actions.assigned=1;
        recipient.replay_flags=0;
        item.active=1;item.type=5;item.state=ItemState::delivered_life;
        item.position={8,360,0};item.timer.set(0);
        update.set_player_available(1,true);
        update.update();
        assert(item.active&&item.position.x>0&&item.position.x<8);
        if(disappears)update.set_player_available(1,false);
        for(int i=0;i<20&&item.active;++i)update.update();
        assert(!item.active&&!recipient.replay_flags&&!context.replay_flags);
        assert(actions.sounds==1&&actions.collected==1&&actions.penalties==0);
    }
    std::puts("th08 post-motion Power overflow and recipient collection: PASS");
}
