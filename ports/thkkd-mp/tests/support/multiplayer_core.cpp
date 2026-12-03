#include "multiplayer/CooperativeState.hpp"
#include "multiplayer/CollisionBatch.hpp"
#include "core/player/PlayerCollision.hpp"
#include "core/player/PlayerLifecycle.hpp"
#include "core/stages/Stage5BossTimelineSecondaryContact.hpp"
#include "core/stages/Stage5Dialogue.hpp"
#include <iostream>
#include <memory>
#include <functional>
using namespace kaikeidou;
using namespace kaikeidou::multiplayer;
namespace {
unsigned checks=0;
void require(bool value,const char* name){if(!value)throw std::runtime_error(name);++checks;}
CooperativeState world(unsigned count=3){SessionOptions options;options.count=count;CooperativeState s(options);
    for(unsigned i=0;i<count;++i){auto& p=s.seats[i].player;p.word(0x14,2);p.word(0x18,2);p.word(8,200);p.quad(0x90,options_detail::bits(192));p.quad(0x98,options_detail::bits(380));}
    return s;
}
void tap(CooperativeState& s,unsigned giver,unsigned button,unsigned gap=1,ItemPool* pool=nullptr){
    ItemPool scratch;auto& items=pool?*pool:scratch;
    s.seats[giver].input(button);s.transfers(items);
    for(unsigned j=0;j<gap;++j){s.seats[giver].input(0);s.transfers(items);}
}
void rewards(){
    for(unsigned count:{2u,3u})for(unsigned difficulty=0;difficulty<5;++difficulty){auto s=world(count);s.config.difficulty=difficulty;s.team.oxygen=63;s.team.hydrogen=383;s.settle_rewards();
        require(s.seats[0].player.word(0x14)==2&&s.seats[0].player.word(0x18)==2,"below threshold");
        ++s.team.oxygen;++s.team.hydrogen;s.settle_rewards();
        for(unsigned i=0;i<count;++i)require(s.seats[i].player.word(0x14)==3&&s.seats[i].player.word(0x18)==3,"reward every seat");
        require(s.team.oxygen==0&&s.team.hydrogen==rules::HydrogenRemainderByDifficulty[difficulty],"native difficulty remainder");s.settle_rewards();require(s.seats[0].player.word(0x14)==3,"reward once");
    }
    auto s=world();s.seats[0].player.word(0x14,8);s.seats[0].player.word(0x18,8);s.seats[1].ghost=true;s.seats[1].player.word(0x14,0xffffffffu);
    s.team.oxygen=128;s.team.hydrogen=640;s.settle_rewards();
    require(s.seats[0].player.word(0x14)==8&&s.seats[0].player.word(0x18)==8,"inventory caps");
    require(s.seats[1].ghost&&s.seats[1].pending_lives==2&&s.seats[1].pending_bombs==2,"ghost queues rewards");
    s.revive(1,true);require(!s.seats[1].ghost&&s.seats[1].player.word(0x14)==2&&s.seats[1].player.word(0x18)==4,"rescue delivers queued rewards");
    require(s.seats[1].pending_lives==0&&s.seats[1].pending_bombs==0,"pending rewards consumed once");
    require(s.seats[1].player.word(8)==200&&s.seats[1].player.word(0x28)==280&&s.seats[1].ready(),"rescue restores half power and native cooperative protection");
    s.seats[1].ghost=true;s.stage_clear();require(s.seats[1].player.word(0x28)==120,"stage revival protection");
    auto a=world(),b=world();a.seats[0].ghost=b.seats[0].ghost=true;const auto x=a.seats[0].player.quad(0x90);
    for(unsigned i=0;i<200;++i){a.drift_ghosts();b.drift_ghosts();}
    require(a.seats[0].player.quad(0x90)==b.seats[0].player.quad(0x90)&&a.seats[0].ghost_random==b.seats[0].ghost_random,"ghost motion deterministic");
    require(a.seats[0].player.quad(0x90)!=x&&a.seats[1].player.quad(0x90)==x,"ghost drift stays in its seat");
}
void pickups(){
    for(unsigned selection=0;selection<9;++selection){auto s=world();for(auto& p:s.seats)p.player.quad(0x90,options_detail::bits(80));auto& p=s.seats[1];p.selection=selection;p.player.quad(0x90,options_detail::bits(200));
        ItemPool items;auto& item=items.items[0];item.word(0,1);item.word(8,5);item.quad(0x18,options_detail::bits(200));item.quad(0x20,options_detail::bits(380));
        ItemPickupContext context;ItemPickupServices api;std::array<std::uint32_t,100> sounds{};
        require(s.collect(items,context,sounds,api)==1,"single real pickup");require(s.team.hydrogen==128+(selection/3==1?24:12),"actual collector hydrogen bonus");
        require(s.collect(items,context,sounds,api)==0,"item consumed once");require(s.team.score==100,"team score once");
        item.word(0,1);item.word(8,6);s.collect(items,context,sounds,api);require(s.team.oxygen==(selection/3==0?2u:1u),"actual collector oxygen bonus");
    }
    auto s=world();Item item;item.word(0,1);item.word(8,0);item.quad(0x18,options_detail::bits(192));item.quad(0x20,options_detail::bits(380));
    s.seats[0].player.word(8,400);s.seats[1].player.quad(0x90,options_detail::bits(210));s.seats[2].player.quad(0x90,options_detail::bits(220));
    require(s.recipient(item)==1,"power prefers nearest unfilled seat");s.seats[1].ghost=true;require(s.recipient(item)==2,"ghost cannot collect");
    s.seats[1].ghost=false;s.seats[1].player.quad(0x90,options_detail::bits(220));require(s.recipient(item)==1,"ties use seat order");
    item.word(8,3);require(s.recipient(item)==0,"non-power nearest collector");
    ItemPool items;items.items[0]=item;ItemPickupContext context;ItemPickupServices api;std::array<std::uint32_t,100> sounds{};
    s.collect(items,context,sounds,api);require(s.team.score==100,"simultaneous pickup single award");
}
void transfers(){
    auto s=world();s.seats[1].ghost=true;s.seats[1].player.word(0x14,0xffffffffu);
    for(unsigned i=0;i<4;++i)tap(s,0,Focus);require(s.seats[1].ghost,"four taps insufficient");tap(s,0,Focus);
    require(!s.seats[1].ghost&&s.seats[0].player.word(0x14)==1,"five focus taps rescue");
    s=world();ItemPool items;s.seats[1].player.word(8,50);s.seats[2].player.word(8,100);for(unsigned i=0;i<5;++i)tap(s,0,Fire,1,&items);
    require(s.seats[0].player.word(8)==100&&s.seats[1].player.word(8)==50&&s.item_routes[0].owner==1,"power gift emitted once for lowest seat");
    ItemPickupContext pickup;ItemPickupServices api;std::array<std::uint32_t,100> sounds{};s.collect(items,pickup,sounds,api);
    require(s.seats[1].player.word(8)==150&&s.seats[2].player.word(8)==100,"directed power collected by recipient");
    s=world();s.seats[1].ghost=true;for(unsigned i=0;i<5;++i)tap(s,0,Focus,26);require(s.seats[1].ghost,"expired tap window");
    s=world();s.seats[1].ghost=true;s.seats[1].player.quad(0x90,options_detail::bits(213));s.seats[2].player.quad(0x90,options_detail::bits(240));for(unsigned i=0;i<5;++i)tap(s,0,Focus);require(s.seats[0].player.word(0x14)==2,"out of range keeps life");
    s=world();s.seats[1].ghost=true;s.seats[0].input(Focus);for(unsigned i=0;i<5;++i){s.transfers(items);s.seats[0].input(Focus);}require(s.seats[1].ghost,"held key is one edge");
}
void directed_gifts(){
    auto s=world();ItemPool items;ItemPickupContext pickup;ItemPickupServices api;std::array<std::uint32_t,100> sounds{};
    s.seats[1].player.word(8,0);s.seats[2].player.word(8,100);
    s.seats[1].player.quad(0x90,options_detail::bits(210));
    for(unsigned n=0;n<5;++n)tap(s,0,Fire,1,&items);
    require(s.seats[0].player.word(8)==100&&items.items[0].word(0)==1,"gift spends power at emission");
    require(s.collect(items,pickup,sounds,api)==0&&s.seats[1].player.word(8)==0,"gift must travel before collection");
    s.seats[1].player.quad(0x90,options_detail::bits(300));require(s.motion_recipient(items,0)==1,"moving target remains locked");
    s.seats[1].ghost=true;s.seats[0].player.quad(0x90,options_detail::bits(60));s.seats[2].player.quad(0x90,options_detail::bits(340));
    require(s.directed_recipient(items,0)==-1&&items.items[0].word(0xc)==0,"power detaches from ghost");
    require(s.seats[1].player.word(8)==0&&s.seats[0].player.word(8)==100,"detachment neither feeds ghost nor refunds donor");
    s.seats[2].player.quad(0x90,items.items[0].quad(0x18));require(s.collect(items,pickup,sounds,api)==1&&s.seats[2].player.word(8)==200,"detached power collected normally");
    require(s.collect(items,pickup,sounds,api)==0&&s.seats[2].player.word(8)==200,"gift cannot be collected twice");
    s=world();items={};s.seats[1].player.word(0x14,1);s.seats[1].player.quad(0x90,options_detail::bits(210));
    for(unsigned n=0;n<5;++n)tap(s,0,Focus,1,&items);
    require(s.seats[0].player.word(0x14)==1&&s.seats[1].player.word(0x14)==1&&s.item_routes[0].gift==CooperativeState::Gift::Life,"life gift is an in-flight item");
    s.seats[1].ghost=true;s.seats[1].player.quad(0x90,items.items[0].quad(0x18));s.collect(items,pickup,sounds,api);
    require(!s.seats[1].ghost&&s.seats[1].player.word(0x14)==0,"life gift rescues recipient who died in flight");
    s=world();items={};for(auto& item:items.items)item.word(0,1);s.seats[1].player.word(8,0);s.seats[1].player.word(0x14,1);
    for(unsigned n=0;n<5;++n)tap(s,0,Fire,1,&items);require(s.seats[0].player.word(8)==200,"full pool keeps donor power");
    for(unsigned n=0;n<5;++n)tap(s,0,Focus,1,&items);require(s.seats[0].player.word(0x14)==2,"full pool keeps donor life");
    s=world();items={};require(s.spawn_gift(items,0,1,CooperativeState::Gift::Power),"spawn routed fixture");items.items[0].word(0,0);require(find_free_item(items)==0,"reuse item slot");items.items[0].word(0,1);
    require(s.route(items,0).owner==-1,"slot generation releases stale recipient");
    s=world();items={};auto& item=items.items[0];item.word(0,1);item.word(8,3);item.quad(0x18,options_detail::bits(192));item.quad(0x20,options_detail::bits(300));
    s.seats[0].player.quad(0xd0,options_detail::bits(48));s.seats[1].player.quad(0xd0,options_detail::bits(96));s.seats[1].player.quad(0x90,options_detail::bits(205));s.seats[1].held=Focus;
    require(s.motion_recipient(items,0)==1,"farther eligible attraction is not blocked by nearer ineligible character");
}

void damage_and_lifecycle(){
    for(unsigned count:{2u,3u}){auto s=world(count);unsigned remainder=0,total=0;for(unsigned i=0;i<12;++i)total+=s.scale_damage(1,remainder);require(total==rules::DamageNumerators[count-1]&&remainder==0,"exact damage fraction");}
    auto s=world();unsigned rem=0;require(s.scale_damage(1,rem)==0&&rem==8,"fraction carried");s.seats[2].ghost=true;require(s.scale_damage(1,rem)==1&&rem==5,"fraction survives operable-count change");
    for(auto& p:s.seats)p.ghost=true;for(unsigned i=1;i<rules::WipeWaitFrames;++i)require(!s.update_wipe(),"team wipe waits");require(s.update_wipe(),"team wipe deadline");s.stage_clear();require(s.operable_count()==3&&!s.update_wipe(),"stage clear revives team");
    SessionOptions o;o.count=1;require(!o.valid(),"reject one player");o.count=3;o.host=3;require(!o.valid(),"reject invalid host");o.host=2;o.selections[1]=9;require(!o.valid(),"reject invalid loadout");o.selections[1]=8;o.stage=6;require(!o.valid(),"extra requires extra difficulty");o.difficulty=4;require(o.valid(),"valid extra three-player session");
}
void simultaneous_collision(){
    auto s=world();auto projectiles=std::make_unique<ProjectilePools>();EnemyPool enemies;CollisionContext context;
    struct Api:CollisionServices{std::uint32_t special_collision(ObjectRecord<240>&,ProjectilePools&,CollisionContext&)override{return 1;}} api;
    const auto slot=allocate_projectile(*projectiles,{});auto& bullet=projectiles->bullets[slot];bullet.quad(0x40,options_detail::bits(192));bullet.quad(0x48,options_detail::bits(380));
    context.projectile_radii[0]={options_detail::bits(20),options_detail::bits(2)};
    CollisionBatch batch(*projectiles);
    for(auto& seat:s.seats){seat.player.quad(0xd8,options_detail::bits(2));seat.player.word(0xe0,8);batch.player([&]{update_player_collision(seat.player,enemies,*projectiles,context,api,24);});}
    batch.finish();for(auto& seat:s.seats)require(seat.player.word(0)==1,"one overlapping bullet hits every seat before removal");require(bullet.word(0)==3,"shared bullet removed after all seat collisions");
}
void deathbomb_window(){
    struct Api:LifecycleServices{
        unsigned scale=1,deaths=0;unsigned deathbomb_scale()const override{return scale;}
        void died(ObjectRecord<240>&)override{++deaths;}
        void drop_items()override{}std::uint32_t color(std::uint32_t,std::uint32_t,std::uint32_t)override{return 0;}
        void effect(std::uint32_t,std::uint32_t,std::uint64_t,std::uint64_t)override{}void reset_options(std::uint32_t,std::uint32_t)override{}
        void reset_speed(std::uint64_t)override{}void original_action(std::uint32_t,std::uint32_t)override{}
    };
    for(unsigned character=0;character<3;++character){std::array<unsigned,2> windows{};
        for(unsigned scale=1;scale<=2;++scale){ObjectRecord<240> player;player.word(0,1);player.word(0x14,2);LifecycleContext context;context.character=character;Api api;api.scale=scale;Random random(1);
            for(unsigned i=0;i<100;++i){update_player_lifecycle(player,context,random,RandomPrecision(24),api);if(player.word(0)!=1)break;++windows[scale-1];}
            require(api.deaths==1&&player.word(0x14)==1,"death commits once after decision window");
        }
        require(windows[1]==windows[0]*2,"multiplayer decision window is exactly twice native");
    }
}
void bubble_contact_and_stage5_dialogue(){
    struct BubbleHooks:FrameHooks {
        CooperativeState& state;
        explicit BubbleHooks(CooperativeState& s):state(s){ambient_hooks()=this;}
        ~BubbleHooks()override{ambient_hooks()=nullptr;}
        void begin()override{}
        void players(PlayerPhase,const std::function<void()>&)override{}
        bool operable()const override{return true;}
        void finish()override{}
        AimScopeState aim_enter(std::uint64_t,std::uint64_t,AimPolicy)override{return {};}
        void aim_leave(const AimScopeState&)override{}
        AimScopeState aim_lock_acquire(std::uint64_t,std::uint64_t,AimPolicy)override{return {};}
        AimScopeState aim_lock_consume(std::uint64_t,std::uint64_t,AimPolicy)override{return {};}
        void aim_lock_clear()override{}
        void seat_players(std::array<ObjectRecord<240>,3>& out,unsigned& count)const override{
            count=0;
            for(unsigned i=0;i<state.config.count;++i)if(state.seats[i].operable())out[count++]=state.seats[i].player;
        }
        bool team_bombing()const override{return false;}
        bool team_power_below_cap()const override{return false;}
        unsigned player_count()const override{return state.config.count;}
    };
    auto setup_bubble=[](ProjectilePools& pool){
        auto& circle=pool.secondary[0];
        circle.word(0,1);circle.quad(0x10,options_detail::bits(192));circle.quad(0x18,options_detail::bits(224));
        circle.quad(0x20,options_detail::bits(64));circle.word(0x0c,0);
    };
    {
        auto s=world();for(auto& seat:s.seats){seat.player.quad(0x90,options_detail::bits(32));seat.player.quad(0x98,options_detail::bits(32));}
        s.seats[0].ghost=true;s.seats[0].player.word(0,1);
        s.seats[0].player.quad(0x90,options_detail::bits(192));s.seats[0].player.quad(0x98,options_detail::bits(224));
        auto pools=std::make_unique<ProjectilePools>();setup_bubble(*pools);BubbleHooks hooks(s);
        require(stage5_boss_secondary_contact_any(*pools,s.seats[0].player,24)==0,"drifting ghost host must not trigger bubble contact");
        require(pools->secondary[0].word(0x0c)==0,"ghost host must not mark bubble hit");
        s.seats[1].player.word(0,1); // 决死窗口中的可操作玩家
        s.seats[1].player.quad(0x90,options_detail::bits(192));s.seats[1].player.quad(0x98,options_detail::bits(224));
        require(stage5_boss_secondary_contact_any(*pools,s.seats[0].player,24)==1,"operable seat in deathbomb window triggers bubble contact");
    }
    {
        auto s=world();for(auto& seat:s.seats){seat.player.quad(0x90,options_detail::bits(32));seat.player.quad(0x98,options_detail::bits(32));}
        s.seats[0].ghost=true;s.seats[0].player.word(0,1);
        s.seats[0].player.quad(0x90,options_detail::bits(192));s.seats[0].player.quad(0x98,options_detail::bits(224));
        auto pools=std::make_unique<ProjectilePools>();setup_bubble(*pools);BubbleHooks hooks(s);
        DialogueState dlg;initialize_dialogue(dlg,20);dlg.fields.word(8,3);
        DialogueContext ctx;EnemyPool enemies;Enemy prefix;BossAllocationContext alloc;
        struct NoopDlg:DialogueServices{
            std::uint32_t color(std::uint32_t,std::uint32_t,std::uint32_t)override{return 0;}
            void blend(std::uint32_t,std::uint32_t)override{}
            void brightness(std::uint32_t,std::uint32_t,std::uint32_t)override{}
            void sprite(std::uint64_t,std::uint64_t,std::uint64_t,std::uint64_t,std::uint32_t,std::uint32_t,std::uint32_t)override{}
            void text(std::uint32_t,std::uint32_t,std::string_view,std::uint32_t,std::uint32_t,std::uint32_t,std::uint32_t)override{}
            void music(std::uint32_t,std::uint32_t)override{}
            std::uint32_t read_counter(std::uint32_t)override{return 0;}
            std::int32_t allocate_boss(std::uint32_t)override{return -1;}
        } svc;
        stage5_dialogue_detail::script(dlg,ctx,enemies,prefix,alloc,*pools,s.seats[0].player,svc,24);
        require(dlg.fields.word(8)==2,"stage5 interlude loops back to line 2 when only ghost touches bubble");
        dlg.fields.word(8,3);
        s.seats[2].player.quad(0x90,options_detail::bits(192));s.seats[2].player.quad(0x98,options_detail::bits(224));
        stage5_dialogue_detail::script(dlg,ctx,enemies,prefix,alloc,*pools,s.seats[0].player,svc,24);
        require(dlg.fields.word(8)==0&&dlg.fields.word(0x10)==3,"operable teammate closes stage5 dialogue even on phase 3 without wrap overwrite");
    }
    for(const unsigned avg:{75u,106u,147u,149u,151u})require(aim_policy_for(avg)==AimPolicy::Average,"tracking bubble uses average player position");
    for(const unsigned fixed_or_nearest:{80u,82u,83u,84u,87u,88u,112u,146u,158u,163u,166u,208u})require(aim_policy_for(fixed_or_nearest)==AimPolicy::Nearest,"non-tracking or default projectiles keep Nearest policy");
}
}
int main(){try{rewards();pickups();transfers();directed_gifts();damage_and_lifecycle();simultaneous_collision();deathbomb_window();bubble_contact_and_stage5_dialogue();std::cout<<"{\"result\":\"passed\",\"assertions\":"<<checks<<",\"rules\":\""<<rules::Identity<<"\"}\n";return 0;}catch(const std::exception& e){std::cerr<<e.what()<<'\n';return 1;}}
