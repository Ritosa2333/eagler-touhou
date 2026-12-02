// 测试专用的只读碰撞投影与普通按键规划；正式 Runtime 不链接此文件。
#include "../../src/platform/web/Main.cpp"
#include <eagler/ai/Planner.hpp>
#include <cmath>
#include <limits>

namespace {
namespace ai=eagler::ai;
float real(std::uint64_t bits){double value;std::memcpy(&value,&bits,8);return float(value);}
template<class T>ai::Vec2 position(const T& object,unsigned offset){return {real(object.quad(offset)),real(object.quad(offset+8))};}
float squared(ai::Vec2 a,ai::Vec2 b){const auto x=a.x-b.x,y=a.y-b.y;return x*x+y*y;}
struct Observation {unsigned generation=0,frame=0;ai::Vec2 p{},v{};bool valid=false;};
struct AiSeat {
    ai::Planner planner;
    std::vector<ai::Hazard> hazards;
    std::vector<ai::Pickup> pickups;
    std::vector<ai::AttackTarget> targets;
    std::array<Observation,3000> bullets{};
    std::vector<unsigned> buttons;
    std::array<unsigned,12> stats{};
    ai::Settings normal_settings{},safe_settings{};
    bool safe_mode=false;
    explicit AiSeat(unsigned index){
        ai::Settings settings;settings.maxHazards=4096;settings.maxCollisionTests=80000;settings.maxTreeVisits=240000;
        const auto f=[index](std::array<float,3> v){return v[index];};
        const auto i=[index](std::array<int,3> v){return v[index];};
        // 三个席位在保守度、贴边、抢道具、开火和决策粒度上取不同值，
        // 让移动相位与停位点天然错开，避免整队同步挤在一起。
        settings.safetyMargin=f({.40f,.85f,1.25f});
        settings.proximityRange=f({20.f,28.f,36.f});
        settings.dangerWeight=f({9.f,13.f,16.f});
        settings.goalWeight=f({.005f,.003f,.004f});
        settings.edgeWeight=f({1.2f,.8f,1.f});
        settings.movementWeight=f({.0018f,.0026f,.0022f});
        settings.switchWeight=f({.020f,.035f,.030f});
        settings.edgeDistance=f({70.f,95.f,110.f});
        settings.pickupWeight=f({3.2f,2.4f,4.2f});
        settings.pickupApproachWeight=f({.050f,.035f,.075f});
        settings.attackWeight=f({.30f,.20f,.15f});
        settings.densityWeight=f({.09f,.12f,.14f});
        settings.horizon=i({12,10,14});
        settings.beamWidth=i({8,10,6});
        settings.actionFrames=i({3,4,2});
        normal_settings=settings;
        safe_settings=settings;
        safe_settings.edgeWeight=0.f;
        safe_settings.edgeDistance=8.f;
        safe_settings.goalWeight=.08f;
        planner.configure(normal_settings);hazards.reserve(4096);pickups.reserve(100);targets.reserve(80);
    }
};
std::array<std::unique_ptr<AiSeat>,3> ai_seats;
unsigned ai_first_frame=0;
std::array<unsigned,12> ai_empty{};
struct SafeCircle {ai::Vec2 center;float radius;};
void outside_boxes(AiSeat& seat,const std::vector<SafeCircle>& safe,float left,float top,float right,float bottom){
    const std::array<ai::Vec2,4> corners{{{left,top},{right,top},{left,bottom},{right,bottom}}};
    bool intersects=false;
    for(const auto& circle:safe){
        if(std::all_of(corners.begin(),corners.end(),[&](auto p){return squared(p,circle.center)<circle.radius*circle.radius;}))return;
        const ai::Vec2 nearest{std::clamp(circle.center.x,left,right),std::clamp(circle.center.y,top,bottom)};
        intersects=intersects||squared(nearest,circle.center)<circle.radius*circle.radius;
    }
    if(intersects&&right-left>4&&bottom-top>4){const auto x=(left+right)*.5f,y=(top+bottom)*.5f;outside_boxes(seat,safe,left,top,x,y);outside_boxes(seat,safe,x,top,right,y);outside_boxes(seat,safe,left,y,x,bottom);outside_boxes(seat,safe,x,y,right,bottom);return;}
    ai::Hazard box;box.shape=ai::Shape::Box;box.position={(left+right)*.5f,(top+bottom)*.5f};box.halfSize={(right-left)*.5f,(bottom-top)*.5f};box.densityScale=0;seat.hazards.push_back(box);
}
unsigned decide_ai(unsigned index,unsigned capture){
    if(!multiplayer_world||index>=multiplayer_world->state.config.count)throw std::invalid_argument("AI 席位无效");
    auto& holder=ai_seats[index];if(!holder)holder=std::make_unique<AiSeat>(index);auto& seat=*holder;
    if(capture<ai_first_frame)throw std::logic_error("AI 只决策录像前缀之后的新输入");const auto offset=capture-ai_first_frame;
    if(offset<seat.buttons.size())return seat.buttons[offset];
    if(offset!=seat.buttons.size())throw std::logic_error("AI 输入帧必须连续且只决策一次");
    const auto& participant=multiplayer_world->state.seats[index];const auto& p=participant.player;const auto& memory=game->memory();
    ai::World view;view.player.position=position(p,0x90);view.player.radius=real(p.quad(0xd8));view.player.fastSpeed=real(p.quad(0xb0));view.player.slowSpeed=real(p.quad(0xc0));view.player.invulnerableFrames=int(p.word(0x28));view.bounds={8,16,376,432};view.goal={192,360};
    view.active=participant.ready();seat.hazards.clear();seat.pickups.clear();seat.targets.clear();
    const auto frame=thkkd_mp_frame();unsigned special=0;
    for(unsigned slot=0;slot<world->projectiles.bullets.size();++slot){
        const auto& b=world->projectiles.bullets[slot];if(b.word(0)!=1&&b.word(0)!=2){seat.bullets[slot].valid=false;continue;}
        const auto kind=b.word(4);if(kind>=world->collision.projectile_radii.size()){view.incomplete=true;continue;}
        ai::Hazard hazard;hazard.position=position(b,0x40);hazard.velocity=position(b,0x50);hazard.radius=real(world->collision.projectile_radii[kind][1]);
        auto& old=seat.bullets[slot];const auto generation=world->projectiles.generations[slot];
        if(old.valid&&old.generation==generation&&old.frame+1==frame){
            const ai::Vec2 velocity{hazard.position.x-old.p.x,hazard.position.y-old.p.y};
            if(std::abs(velocity.x)<64&&std::abs(velocity.y)<64){hazard.velocity=velocity;hazard.acceleration={std::clamp(velocity.x-old.v.x,-2.f,2.f),std::clamp(velocity.y-old.v.y,-2.f,2.f)};}
        }
        old={generation,frame,hazard.position,hazard.velocity,true};
        if(!std::isfinite(hazard.position.x)||!std::isfinite(hazard.position.y)||!std::isfinite(hazard.radius)||hazard.radius<0){view.incomplete=true;continue;}
        if(!std::isfinite(hazard.velocity.x)||!std::isfinite(hazard.velocity.y))hazard.velocity={};
        hazard.activeFrom=std::min(24u,b.word(0x3c));seat.hazards.push_back(hazard);
    }
    for(const auto& enemy:world->enemies.enemies){if(enemy.word(0)!=1)continue;const auto center=position(enemy,0x38);
        if(enemy.word(0x28)==0){ai::Hazard hazard;hazard.shape=ai::Shape::BodyCircle;hazard.position=center;hazard.radius=float(enemy_contact_radius(enemy.word(4))-8);hazard.densityScale=0;seat.hazards.push_back(hazard);}
        seat.targets.push_back({center,{},float(enemy_contact_radius(enemy.word(4))),enemy.word(4)>=10?4.f:1.f});
    }
    std::stable_sort(seat.targets.begin(),seat.targets.end(),[](const auto& a,const auto& b){return a.value>b.value;});if(seat.targets.size()>ai::Planner::MaxTargets)seat.targets.resize(ai::Planner::MaxTargets);
    const auto count=multiplayer_world->state.config.count;
    const float lane=count==2?(index==0?-56.f:56.f):(float(index)-1)*80.f;
    const float anchor=seat.targets.empty()?192.f:std::clamp(seat.targets.front().position.x,128.f,256.f);
    const float band=count==2?(index==0?332.f:406.f):(index==0?318.f:index==1?366.f:414.f);
    float goal_x=std::clamp(anchor+lane,64.f,320.f);
    // 同队互斥：靠近队友时把编队目标横向推开，避免两人挤在同一条弹幕缝里。
    for(unsigned other=0;other<count;++other){
        if(other==index)continue;const auto& mate=multiplayer_world->state.seats[other];
        if(!mate.operable())continue;
        const auto gap=goal_x-real(mate.player.quad(0x90));
        if(std::abs(gap)<44.f)goal_x+=(gap>=0.f?1.f:-1.f)*(44.f-std::abs(gap))*0.75f;
    }
    goal_x=std::clamp(goal_x,64.f,320.f);
    view.formationGoal={goal_x,band};
    view.formationWeight={.05f,.02f};view.formationSlack={16,12};view.goal=view.formationGoal;
    const auto stage=memory.word(0xb3e2ec),part=memory.word(0xa77390),phase=memory.word(0xa733c0);
    const bool requires_safe=(stage==4&&part==3)||(stage==5&&part==1&&phase==5)||(stage==5&&part==3&&phase==11)||(stage==6&&part==3&&(phase==9||phase==14));
    const bool seek_safe=(stage==4&&part==3)||(stage==5&&part==1&&(phase==4||phase==5))||(stage==5&&part==3&&(phase==10||phase==11))||(stage==6&&part==3&&(phase==8||phase==9||phase==13||phase==14));
    if(seek_safe){
        view.formationWeight={};
        std::vector<SafeCircle> safe;for(const auto& circle:world->projectiles.secondary)if(circle.word(0)==1&&real(circle.quad(0x20))>0)safe.push_back({position(circle,0x10),real(circle.quad(0x20))});
        if(!safe.empty()){const auto selected=std::min_element(safe.begin(),safe.end(),[&](const auto& a,const auto& b){return squared(a.center,view.player.position)<squared(b.center,view.player.position);});view.goal=selected->center;if(requires_safe&&memory.word(0xa7ea98)==2)outside_boxes(seat,safe,8,16,376,432);special=unsigned(safe.size());}else if(requires_safe&&memory.word(0xa7ea98)==2)view.incomplete=true;
    }
    for(const auto& item:world->items.items){if(!item.word(0))continue;const auto kind=item.word(8);if(kind>=item_absorption_radius_bits.size())continue;const auto location=position(item,0x18);if(location.y<32||location.y>440)continue;
        seat.pickups.push_back({location,{real(item.quad(0x28)),real(item.quad(0x30))+real(item.quad(0x38))},8,kind==0&&p.word(8)<400?3.f:1.f});
    }
    std::stable_sort(seat.pickups.begin(),seat.pickups.end(),[&](const auto& a,const auto& b){return squared(a.position,view.player.position)/a.value<squared(b.position,view.player.position)/b.value;});if(seat.pickups.size()>ai::Planner::MaxPickups)seat.pickups.resize(ai::Planner::MaxPickups);
    view.hazards=seat.hazards.data();view.hazardCount=seat.hazards.size();view.pickups=seat.pickups.data();view.pickupCount=special?0:seat.pickups.size();view.targets=seat.targets.data();view.targetCount=special?0:seat.targets.size();
    const bool want_safe_mode=special>0;
    if(want_safe_mode!=seat.safe_mode){seat.safe_mode=want_safe_mode;seat.planner.configure(want_safe_mode?seat.safe_settings:seat.normal_settings);}
    const auto result=seat.planner.decide(view);unsigned held=0;
    for(const auto pair:std::array<std::array<unsigned,2>,6>{{{{ai::Left,1}},{{ai::Right,2}},{{ai::Up,4}},{{ai::Down,8}},{{ai::Fire,16}},{{ai::Focus,64}}}})if(result.buttons&pair[0])held|=pair[1];
    if(participant.operable()&&p.word(0x18)>0&&!p.word(0x2c)&&!p.word(0x28)&&((p.word(0)==1)||(result.safeFrames<4&&(result.flags&(ai::NoSafePath|ai::IncompleteWorld)))))held|=32;
    seat.stats={capture,unsigned(seat.hazards.size()),result.flags,unsigned(result.safeFrames),result.stats.collisionTests,result.stats.completedFrames,special,p.word(0),p.word(0x14),p.word(0x18),p.word(8),participant.misses};seat.buttons.push_back(held);return held;
}
}
extern "C" {
EMSCRIPTEN_KEEPALIVE void thkkd_test_ai_reset(unsigned first=0){for(auto& seat:ai_seats)seat.reset();ai_first_frame=first;}
EMSCRIPTEN_KEEPALIVE int thkkd_test_ai_decide(unsigned seat,unsigned frame){return checked([&]{return int(decide_ai(seat,frame));});}
EMSCRIPTEN_KEEPALIVE const unsigned* thkkd_test_ai_status(unsigned seat){return seat<ai_seats.size()&&ai_seats[seat]?ai_seats[seat]->stats.data():ai_empty.data();}
}
