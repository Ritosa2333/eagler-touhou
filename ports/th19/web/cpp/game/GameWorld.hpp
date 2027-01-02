#include "ComboAttack.hpp"
#include "ScreenShake.hpp"
#include "CurveLaserPath.hpp"
#include "BossPhase.hpp"
#pragma once
#include <optional>
#include <cstdio>
#include "SpiritMeter.hpp"
#include "DeathRewards.hpp"
#include "Types.hpp"
#include "BulletChanges.hpp"
#include "BulletGraze.hpp"
#include "GrazeParticle.hpp"
#include "ReflectedBullet.hpp"
#include "StraightLaserChanges.hpp"
#include "AnmVm.hpp"
#include "EclProgram.hpp"
#include "EclVm.hpp"
#include "WaveSchedule.hpp"
#include "ChargeRegion.hpp"
#include "SpiritRouting.hpp"
#include <vector>
#include <functional>
#include <string>
#include <memory>
#include <array>
#include <unordered_map>
namespace th19 {

// ECL 600/602..605/608/700/701, native shooter stride 0x488.
struct LaserShooter {
    int type=0,color=0,sound=21,end_sound=38;
    bool has_unhandled_changes=false;
    std::array<BulletChange,24> changes{};
    unsigned shot_flags=0x23; // ECL600 native +474, separate from laser flags
    unsigned short count1=1,count2=1,aim_mode=0; // ECL606/607: +46c/+46e/+470
    float x=0,y=0,angle=0,angle2=0,speed=2,speed2=0;
    float absolute_x=0,absolute_y=0,muzzle_radius=0;bool absolute_origin=false;
    float length=0,max_length=0,offset=0,width=0;
    int warning=0,grow=0,hold=0,shrink=0,flags=0;
};
struct InfiniteLaser {
    u32 id=0,owner_id=0;float x=0,y=0,angle=0,length=0,width=2;
    bool curved=false,curve_changes_initialized=false;int curve_clear_frame=-1,curve_clear_cache_frame=-1;CurveLaserPath curve;std::string curve_file;
    // 527bb0 reuses the prepared rectangles after a same-tick circle cut.
    // Preserve their pre-cut sample independently of the shortened draw path.
    std::vector<CurvePoint> curve_cut_contact_cache;
    int curve_cut_contact_frame=-1;
    // Only a cut inside 527bb0 keeps rectangles for a retired short run.
    int curve_in_contact_cut_frame=-1;
    bool curve_short_run_retired=false;
    // Retail pl17 curve rectangles use this visit's published path nodes.
    bool curve_cached_geometry=false;bool curve_pending_cut_cache=false;
    std::vector<CurvePoint> contact_curve_nodes(int frame)const{
        if(curve_cut_contact_frame==frame)return curve_cut_contact_cache;
        if(curve_cached_geometry)return curve.nodes;
        auto result=curve.nodes;
        if(!curve.dynamic)curve.sample_nodes(curve.time,result);
        return result;
    }
    bool straight=false,aura_slowed=false;float straight_target=0;int offscreen_grace=30,straight_bounds_grace=3,change_sounds=0;StraightLaserChanges straight_changes;
    bool fragment=false,contact_fragment=false;float travelled=0,travel_cap=0;int cancel_lock=0;
    std::optional<float> straight_birth_speed;
    LaserShooter source;int phase=3,clock=0,age=0;bool active=true;
    unsigned graze_clock=0;
    int player_hit_frame=-1; // The Pending contact returns 1 before later invulnerability checks.
    struct ContactSpan {float x,y,length;};
    std::optional<ContactSpan> cut_contact;
    ContactSpan contact_span()const{return cut_contact.value_or(ContactSpan{x,y,length});}
    int motion_frame=-1;
    int split_registration_frame=-1;
    bool cancel_pending=false;
    bool rectangle_clear_registered=false; // Native flags+18 bit1, published by the late manager.
    bool early_circle_clear_registered=false; // CPU-born edge reflections enter circle queries before their first movement.
    u8 contact_retire_cpu_visit=0; // 1: awaits final CPU visit; 2: awaits late retirement.
    bool fixed()const{return !straight&&!curved&&!fragment;}
    // 0x52b0e0 supplies the native hit rectangle only in phases 4 and 2.
    float collisionWidth()const{return width>=32?width-(width+16)/(straight?2.f:3.f):width*.5f;}
    bool hitsPoint(float px,float py)const{
        if(curved)return active&&curve.hits(px,py,0,width,source.type,angle);
        if(!active||(phase!=4&&phase!=2)||length<=16||width<=(straight?3.f:0.f))return false;
        float dx=px-x,dy=py-y,c=std::cos(angle),s=std::sin(angle);
        float along=dx*c+dy*s,across=-dx*s+dy*c;
        return std::abs(along-length*.5f)<=length*(straight?.8f:.95f)*.5f&&std::abs(across)<=collisionWidth()*.5f;
    }
    // 0x549570 -> 0x4d44e0: circle against the rotated hit rectangle.
    // Side strips include equality; corner-circle boundaries are strict.
    bool hitsPlayer(float px,float py,float radius=3)const{
        // Retired controllers keep their CPU rectangle until the manager visit,
        // but the cancellation flag suppresses subsequent physical contact.
        if(cancel_pending)return false;
        if(curved)return active&&curve.hits(px,py,radius,width,source.type,angle);
        const auto span=contact_span();
        if(!active||(phase!=4&&phase!=2)||span.length<=16||width<=(straight?3.f:0.f))return false;
        const float c=float(std::cos(double(angle))),s=float(std::sin(double(angle)));
        // The registered rectangle stores its midpoint before contact rotation.
        const float cx=span.x+c*span.length*.5f,cy=span.y+s*span.length*.5f;
        const float dx=px-cx,dy=py-cy;
        const float a=std::abs(dx*c+dy*s),b=std::abs(-dx*s+dy*c);
        float hx=span.length*(straight?.8f:.95f)*.5f,hy=collisionWidth()*.5f;
        if((a<=hx+radius&&b<=hy)||(a<=hx&&b<=hy+radius))return true;
        return (a-hx)*(a-hx)+(b-hy)*(b-hy)<radius*radius;
    }
    // 52ea00 emits a fresh segment at each crossed edge. It does not rotate
    // the old beam: that segment continues out of the field.
    std::vector<InfiniteLaser> reflections(){
        std::vector<InfiniteLaser> result;auto&c=straight_changes;
        if(!straight||!c.reflecting)return result;
        const float dx=std::cos(angle),dy=std::sin(angle),hx=x+dx*length,hy=y+dy*length;
        bool crossed=false;
        auto bounce=[&](bool hit,float t,float newAngle,float edge,bool vertical){
            if(!hit)return;crossed=true;if(c.reflect_edges&16)return;
            InfiniteLaser l;l.straight=true;l.phase=2;l.source=source;l.source.angle=newAngle;l.angle=newAngle;
            // 0x4d38f0 leaves the origin unchanged when the finite ray
            // segment never intersects this edge (for example a corner child
            // born beyond it). Do not extrapolate backward to a false point.
            l.x=x;l.y=y;
            if(t>=0.f&&t<=length){
                // 4d38f0 solves the two finite lines using their rounded
                // endpoints, slope and intercept. A direction-ray quotient
                // changes reflected origins enough to cross movement-grid ties.
                const float ex=hx-x,ey=hy-y;
                if(std::abs(ex)<.01f){
                    if(!vertical)l.y=edge;
                }else{
                    const float slope=ey/ex;
                    const float intercept=y-(ey*x)/ex;
                    if(vertical){l.x=edge;l.y=slope*edge+intercept;}
                    else{
                        const float delta=edge-intercept;
                        l.x=delta/slope;l.y=(delta*slope)/slope+intercept;
                    }
                }
            }
            l.source.x=l.x;l.source.y=l.y;l.source.offset=0;l.source.speed=c.reflect_speed;
            l.source.changes[c.reflect_slot].integers[0]=c.reflect_count;
            l.length=l.source.length;l.straight_target=l.source.max_length;l.width=l.source.width;
            // 52eb88/52ecc5 write the reflected constructor record back
            // into the parent before spawning the new controller. Its live
            // motion continues unchanged, but later cuts copy this record.
            source.x=l.x;source.y=l.y;source.angle=newAngle;source.offset=0;
            straight_birth_speed=c.reflect_speed;
            l.travelled=l.straight_target<l.length?.01f:0;result.push_back(std::move(l));
        };
        bounce((c.reflect_edges&1)&&hy<0&&std::abs(dy)>1e-7f,-y/dy,-angle,0.f,false);
        bounce((c.reflect_edges&2)&&hy>448&&std::abs(dy)>1e-7f,(448-y)/dy,-angle,448.f,false);
        bounce((c.reflect_edges&4)&&hx<-148&&std::abs(dx)>1e-7f,(-148-x)/dx,std::remainder(-angle-3.141592741f,6.283185482f),-148.f,true);
        bounce((c.reflect_edges&8)&&hx>148&&std::abs(dx)>1e-7f,(148-x)/dx,std::remainder(-angle-3.141592741f,6.283185482f),148.f,true);
        if(crossed){c.reflecting=false;++change_sounds;}
        return result;
    }
    void tick(float player_x=0,float player_y=400,std::vector<InfiniteLaser>* reflected=nullptr){
        ++age;
        cut_contact.reset();
        // Native applies constructor ECL changes at the first manager visit.
        // Newborn curves remain clearable before that visit; static path locks
        // then persist while there are no active change actions.
        if(curved){
            if(!curve_changes_initialized){
                for(const auto& c:source.changes){if(!c.flags)break;if(c.flags==0x80)cancel_lock=c.integers[0];}
                curve_changes_initialized=true;
            }
            active=curve.tick(width,player_x,player_y,curve_cached_geometry,curve_pending_cut_cache);curve_pending_cut_cache=false;if(curve.dynamic&&!curve.nodes.empty())angle=curve.nodes.front().angle;return;}
        if(straight){ // 0x52e0c0: grow to target, then move; optional reach cap.
            if(!straight_birth_speed)straight_birth_speed=source.speed;
            change_sounds+=straight_changes.tick(source.changes,source.speed,angle,straight_bounds_grace,cancel_lock,[&]{
                // 0x4f9c7d and 0x51dfff each visit newly registered segments.
                // Reflection is allowed on the first actual manager update.
                auto children=reflections();
                if(reflected)for(auto&child:children)reflected->push_back(std::move(child));
                return !straight_changes.reflecting;
            });
            const float speed_factor=aura_slowed?.75f:1.f;
            if(length>=straight_target){
                travelled+=source.speed*speed_factor;
                x+=straight_changes.vx*speed_factor;
                y+=straight_changes.vy*speed_factor;
                if(travel_cap>0&&travelled+length>travel_cap){length=travel_cap-travelled;straight_target=length;if(length<=0){active=false;return;}}
            }else length=std::min(straight_target,length+source.speed*speed_factor);
            if(offscreen_grace<=0&&straight_bounds_grace<=0){auto outside=[&](float px,float py){return px+width<=-148||px-width>=148||py+width<=0||py-width>=448;};
                if(outside(x,y)&&outside(x+std::cos(angle)*length,y+std::sin(angle)*length))active=false;}
            if(offscreen_grace>0)--offscreen_grace;
            if(straight_bounds_grace>0)--straight_bounds_grace;
            return;
        }
        if(fragment){ // 0x52e0c0: moving remnant, capped by original remaining reach.
            travelled+=8;x+=std::cos(angle)*8;y+=std::sin(angle)*8;
            if(travel_cap>0&&travelled+length>travel_cap)length=travel_cap-travelled;
            if(length<=0)active=false;return;
        }
        // 52b550 grows only while below the target. Longer initial beams keep their length.
        if(length<source.max_length)length=std::min(source.max_length,length+source.speed);
        // Original 0x52b550: separate timer reset at each phase transition.
        ++clock;
        if(phase==3&&clock>=source.warning){phase=4;clock=0;}
        else if(phase==4){if(clock<source.grow)width=source.width*clock/std::max(1,source.grow);
            else{phase=2;clock=0;width=source.width;}}
        if(phase==2&&clock>=source.hold){phase=5;clock=0;}
        if(phase==5){if(clock>=source.shrink)active=false;
            else width=source.width*(1-float(clock)/std::max(1,source.shrink));}
    }
};

// Minimal game-object world for the th19 versus engine: enemies, bullets, spirits.
// The ECL VM's >=300 game-object instructions dispatch here.
struct Enemy {
    u32 id=0;
    bool active=true;
    i32 sub=-1;                 // index into the shared enemy ECL program
    float x=0,y=0;
    float vx=0,vy=0,angle=0,speed=0;
    float previous_x=0,previous_y=0;
    std::optional<std::array<float,7>> result_contact; // registered CPU geometry at result entry
    float combined_dx=0,combined_dy=0; // Native +0x80/+0x84, before combined-position rounding.
    bool script_advanced_before_cpu=false;
    bool mirrored=false,polar=false;
    // ECL 408: angle/speed become orbital phase/angular speed; +0x20/+0x24
    // in the native movement record hold radius/radial speed.
    bool orbit=false;
    bool relative_ellipse=false;
    float absolute_base_x=0,absolute_base_y=0;
    float relative_phase=0,relative_omega=0,relative_radius=0,relative_radial=0;
    float relative_rotation=0,relative_ratio=1,relative_x=0,relative_y=0,relative_center_x=0,relative_center_y=0;
    float absolute_x() const{return absolute_base_x;}
    float absolute_y() const{return absolute_base_y;}
    void set_absolute_position(float px,float py){
        absolute_base_x=px;absolute_base_y=py;
        x=px;y=py;
        if(relative_ellipse||native_update_callback==1){
            x+=relative_x;y+=relative_y;
        }
    }
    bool ellipse=false;
    float ellipse_angle=0,ellipse_ratio=1;
    float orbit_x=0,orbit_y=0,radius=0,radial_speed=0;
    struct Motion {
        int duration=0;
        float elapsed=0;
        int mode=0;
        float from=0,to=0;
        void advance(float& value,float step=1.f);
    } turn,accelerate;
    Motion move_x,move_y,scale_x,scale_y;
    float sx=1,sy=1;
    float bound_x=0,bound_y=0,bound_w=0,bound_h=0;
    float body_half_width=0,body_half_height=0;
    // Constructor bounds do not finish the native first-body registration visit.
    bool body_manager_published=false;
    float cpu_body_half_width=-1,cpu_body_half_height=-1;
    int native_update_callback=0;
    // Set by the retail 0x509030 aura-disable dispatch.  This is kept
    // separately because pure spirits use several different kind bits.
    bool spirit_aura_exit=false;
    void apply_suika_steering(unsigned controls,float target_x,float target_y){
        if(native_update_callback!=3)return;
        const float pi=3.141592741f;
        // 4fbf55 uses a fixed downward heading, not the player's position.
        float target=pi*.5f;
        // The native callback adds the side movement quarter-turn only when
        // the corresponding opponent-direction flag is present.
        target+=((controls&64)?pi*.25f:(controls&128)?-pi*.25f:0.f);
        // 4fbea0 reads Enemy+80/+84: published, quantized displacement.
        float heading=float(std::atan2(double(combined_dy),double(combined_dx)));
        angle=std::remainder(heading+(target-heading)*.05f,2*pi);
    }

    bool recoil_pending=false;
    // ECL624(1), EXE 0x4fc120: one normalized displacement away from the
    // player for a nonzero damage accumulator, including HP-protected actors.
    void apply_hit_recoil(float playerX,float playerY){
        if(native_update_callback!=1||!recoil_pending)return;
        recoil_pending=false;
        float dx=playerX-x,dy=playerY-y,d=std::hypot(dx,dy);
        if(d>=.01f){dx/=d;dy/=d;}
        // The hit callback changes relative motion after the combined position is published.
        relative_x-=dx;relative_y-=dy;
    }
    bool directional=false;
    int directional_base=0; // Enemy+280: written by ECL306, independent from ECL303 current pose (+27c).
    int directional_file=0; // native Enemy+278, saved by ECL306
    int animation_direction=0;
    // 0x50a470: six direction transitions, with +/-0.03 horizontal threshold.
    // Offsets 3/4 are return-to-idle scripts, not the rightward moving script.
    void update_direction_animation(){update_direction_animation(vx);}
    void update_direction_animation(float horizontal_displacement){
        if(!directional)return;
        const int next=horizontal_displacement<-.03f?-1:horizontal_displacement>.03f?1:0;
        if(next==animation_direction)return;
        const int offset=animation_direction==-1?(next==0?3:2):
                         animation_direction==0?(next==-1?1:2):(next==0?4:1);
        animation_direction=next;animations[0].script=directional_base+offset;
        animations[0].file=directional_file;++animations[0].generation;
    }
    std::array<i32,4> ecl_ints{};
    std::array<float,4> ecl_floats{};
    std::unordered_map<int,LaserShooter> laser_shooters;
    std::array<int,16> change_append{}; // native +4e2c, NOT copied by ECL614
    i32 death_script=0,death_file=1;bool death_initialized=false;
    std::string death_callback; // ECL550, outer Enemy+0x6818 (one-shot).
    bool death_pending=false;
    int clear_retirement_frame=-1; // ECL525 hosts remain in the list until its next visit.
    float boss_youki_radius=0; // ECL621, native EnemyInf+55d4.
    u32 boss_youki_color=0;
    int boss_youki_clock=0;
    float boss_youki_phase_x=0,boss_youki_phase_y=0;
    float boss_youki_draw_phase_x=0,boss_youki_draw_phase_y=0;
    BossPhaseTriggers phases;std::string pending_phase;
    int boss_slot=0; // EnemyInf +0x5180; valid while status_flags bit 0x80 is set.
    i32 age=0;
    float invulnerability_time=0; // ECL515 native timer +0x5128; integer value truncates float clock.
    float contact_protection_time=0; // ECL535 native timer +0x513c.
    int cpu_target_cooldown=0;
    int card_damage_frame=-1,card_damage_sum=0;
    int damage_budget_frame=-1,damage_budget_used=0;
    int hit_cooldown=0,hit_sound=-1;bool hit_pending=false;
    u32 feedback_color=0; // zero: use original ANM color, otherwise native secondary color
    int phase_health()const{for(const auto&t:phases.entries)if(t.hp>=0)return life-t.hp;return life;}
    float slow_clock=0;
    i32 life=0,item=0,score=0;
    bool spell_damage_scaled=false; i32 life_scale_anchor=0;
    i32 life_reset_4=0,life_reset_8=0,life_reset_c=0; // native HP record +4/+8/+c
    i32 combo_frames=20;        // EnemyInf +0x5120, ECL 1032; native 0x50ac4a
    bool script_initialized_this_tick=false;
    enum class ArrivalMotion : u8 { Normal, FirstUpdate, Hold, HoldScriptUpdated };
    ArrivalMotion arrival_motion=ArrivalMotion::Normal;
    bool arrival_slow_motion=false,arrival_aura_registered=false;
    u8 spawn_hold=0;
    bool extra_birth_motion=false;
    i32 extra_clear_after_frame=-1; // Native EX birth-clear publication guard.
    bool extra_birth_strengthening_visited=false;
    bool extra_credit_birth=false; // Automatic EX keeps the prior area publication during registration.
    bool extra_birth_displacement_deferred=false;
    bool hold_after_birth_update=false;
    bool extra_birth_graze_visited=false;
    i32 contact_clock=-1; // ExAttack2 EnemyInf+0x2d0, independent of integrated motion age.
    enum class AttackEntry : u8 { None, StepScript, RetireController };
    AttackEntry attack_entry=AttackEntry::None;
    i32 sprite=-1,kind=0;        // sprite = main sprite (slot 0); kind from ins_1027
    u32 flags=0;                // enemy flags: ins_502 sets (bitmask), ins_503 clears
    u32 status_flags=0;         // EnemyInf+0x5170, distinct from +0x516c above
    std::vector<std::string> animation_files; // source ECL ANIM table, retained across fields
    std::array<std::string,8> callbacks; // ECL521, outer Enemy+0x6400 stride0x88
    i32 anm_slot=0;             // ANM file slot selected by ins_302
    float hitbox_w=0,hitbox_h=0; // ins_500/501 (ff: w,h)
    float contact_w=0,contact_h=0,contact_angle=0; // native +128/+12c/+130
    // Native 0x4fe980 indexes sixteen handles directly, not a bitmask.
    struct AnimationSlot {i32 script=-1,file=0;float rotation=0;bool rotation_set=false;u32 generation=0; i32 interrupt_label=0;u32 interrupt_generation=0;};
    std::array<AnimationSlot,16> animations{};
    float spirit_type=32;       // death-chain radius, ECL 1028 -> EnemyInf+0x5110
    bool spirit_active=false;   // armed flag
    i32 spirit_params[5]={10,10,30,20,10}; // 1029 damage, 1030 secondary, 1031 duration; 1032 stored separately
    i32 attack_rank=-1; // EnemyInf +0x5168; 1034/1035 select opposite player's attack level.
    EclInstance vm;  // the sub's VM (owns host_id=id)
};
struct Bullet {
    static constexpr int Canceling=3;
    static constexpr int UninitializedCancelScript=-2;
    u32 id=0,native_slot=0;
    float x=0,y=0,vx=0,vy=0;
    float launch_speed=0;
    std::optional<std::array<float,2>> cancel_halfstep_origin;
    i32 sprite=0,kind=0;
    int color=0;bool reflected=false,scripted=false,motion_advanced=false,defer_animation_update=false;
    float animation_clock_step=1.f;
    int age=0;u32 last_tsukasa_id=0; // Bullet+104c / +1070; preserved across morphs.
    BulletChanges changes;int change_sound=-1;
    BulletGraze graze;float graze_x=0,graze_y=0;u32 graze_tint=0;
    AnmVm animation,attached_effect;float visual_heading=0;int native_timer=0;
    int state=1,cancel_lock=0,cancel_script=UninitializedCancelScript;float hit_width=0;u32 flags=0;
    bool contact_interrupt_pending=false;
    bool contact_cancel=false; // Native state 3 drifts; script cancellation uses state 4.
};
struct Spirit {
    u32 id=0;
    float x=0,y=0;
    float vx=0,vy=0;            // flies toward the player
    i32 type=0;                 // animal-spirit appearance (10/20/30/32/80...)
    bool active=false;
};
struct Pickup {u32 id=0;float x=0,y=0,vx=0,vy=-2.f,speed=0;int type=9,state=1,delay=0;bool active=true;};
// Native 0x52001c supplies 128 embedded areas. Heap overflow areas are
// destroyed by 0x5203fb instead of returning to the embedded free list.
struct DamageAreaLease {
    bool tagged=false;
    bool pooled=true;
    DamageAreaLease()=default;
    DamageAreaLease(bool value,bool from_pool=true):tagged(value),pooled(from_pool){}
    operator bool() const { return tagged; }
};
struct DeathChain {
    DamageAreaLease purifying_area=false;
    float x=0,y=0,target=32,radius=1;
    float area_x=0,area_y=0;
    int age=0,duration=30,damage=10,type=0;
    // Registration boundary relative to SHT VMs; reading it consumes no order.
    u32 area_order=AnmVm::next_registration;
};
struct ChainBulletTransit {
    float x=0,y=0,speed=0;
    int kind=0,color=0,frame=0;
    float targetX=0,targetY=0,startTangentX=0,endTangentX=0;
    int duration=0;
};
struct BulletCancel {float x=0,y=0;int script=-1;AnmVm animation;u32 order=0;bool preserve_registration=false;};
struct EnemyDeath {
    float x=0,y=0,angle=0;int script=37,sound=3,file=1;
    bool initialize_animation=false;
    bool opponent_animation_queue=false;
    AnmVm animation;
};

class GameWorld {
public:
    // Native EnemyInf+68dc selects the owning VS field.
    int field_side=0;
    unsigned opponent_controls=0;

    void attach_program(const EclProgram& p){programs_.push_back(&p);}
    void attach_enemy_program(const EclProgram& p) noexcept {enemy_prog_=&p;}
    const EclProgram& enemy_program() const {return *enemy_prog_;}

    Enemy& spawn_enemy(const std::string& sub_name,float x,float y,i32 life,i32 item,i32 score,
                      const std::vector<const EclProgram*>* source_programs=nullptr,u32 reserved_id=0);
    // 0x50d8a0/0x50d800: receiving world, sender program set, life200.
    bool receive_charge_attack(int tier,float x,float y,const std::vector<const EclProgram*>& source,bool defer_initial=false,bool automatic=false);
    void initialize_pending_charge_attacks(bool automatic_only=false);
    struct PendingChargeInitialization {u32 id;bool late_registration;bool automatic;};
    std::vector<PendingChargeInitialization> pending_charge_initializations;
    bool fire_bullets(const LaserShooter& shooter,float origin_x,float origin_y);
    bool late_attack_registration=false;
    std::vector<std::array<float,3>> registered_bomb_circles;

    // Retail 1.10c BulletInf clamps its pool to 0x7d0 (0x4edfd3 / 0x4ee194).
    static constexpr size_t bullet_capacity=2000;
    u32 dropped_bullets=0;
    Bullet& spawn_bullet();
    void retire_bullet(Bullet& bullet);
    void discard_retired_bullets();
    void clear_bullets();
    const std::vector<i32>& reusable_bullet_release() const {return reusable_bullet_release_;}
    const std::vector<bool>& reusable_bullet_interrupt() const {return reusable_bullet_interrupt_;}
    const std::vector<bool>& reusable_bullet_motion() const {return reusable_bullet_motion_;}
    const std::vector<u32>& reusable_bullet_slots() const {return reusable_bullet_slots_;}
    u32 unused_bullet_slots() const {return unused_bullet_slots_;}
    void tick_graze(float px,float py,float player_radius=3,bool defer_rewards=false,bool invulnerable=false);
    struct ExtraFlight {
        u32 id=0,prepared_birth_id=0;int character=-1,age=0,duration=0,life=200,script=-1,birth_frame=-1;
        float x=0,y=0,source_x=0,source_y=0,tangent_start=0,tangent_end=0;
        bool arrival_registered=false,credit_birth=false;
        std::string sub,file;std::vector<const EclProgram*> programs;
    };
    std::vector<ExtraFlight> extra_flights;
    int extra_frame=0;
    ReflectionRng extra_rng;
    int extra_arrivals=0;
    bool queue_extra_attack(int character,float x,float y,int variant,const std::vector<const EclProgram*>& source);
    bool receive_spirit(const SpiritArrival& arrival,float x,float y,bool current_aura_held=true);
    void set_spirit_kind(Enemy& enemy,int kind,bool purified);
    int counted_spirits() const;
    ChargeRegion::Point nazrin_seek_target(float x,float y,float fallback_x,float fallback_y) const;
    std::vector<SpiritRequest> spirit_requests;
    std::vector<SpiritLaunch> spirit_launches;
    int spirit_flight_limit=40,spirit_launch_overflows=0;
    std::vector<ChainBulletTransit> chain_bullet_transits;
    SpiritMeter pure_spirit_meter;
    struct CounterBulletRequest {float x,y;};
    std::vector<CounterBulletRequest> counter_bullet_requests;
    int spirit_rank=0,spirit_rank_cap=0; // shared native rank source still pending
    int field_rank=0,opponent_field_rank=0;
    int opponent_rank_before_player=0; // Per-tick input to early EX context initialization.
    void increase_field_rank(){field_rank=std::min(field_rank+1,200);}
    void tick_combo_timer();
    // Explicit native configuration; unknown (-1) retains only verified
    // mode-independent rewards rather than guessing story progression.
    int reward_mode=-1,reward_stage=0,battle_frame=0;
    u32 result_pause_id=0; // pre-result controllers stop; newly registered clears continue
    int result_pause_frame=-1;
    bool timeout_result_clear=false;
    int pending_native_attack_credit=0;
    float attack_credit_x=0,attack_credit_y=0;
    std::vector<int> native_extra_reservations; // active post-arrival release timers
    int native_extra_reserved_count=0; // signed: C2 arrivals can release unreserved slots
    unsigned native_extra_sequence=0; // Sanae 53df80 alternates left/right arrivals.
    int send_native_extra_credit(GameWorld& target,const std::vector<const EclProgram*>& source,int character=5,int versus_frame=0,bool result_phase=false);
    int pending_story_credit=0,story_boss_phase=0,story_final_boss=0;
    int boss_escape_result=0; // ECL1020 / native player enemy-manager +0x4acc
    bool opponent_defeat_requested=false; // ECL1036, consumed by player lifecycle
    Spirit& spawn_spirit(float x,float y);

    std::vector<Enemy> enemies;
    std::vector<Bullet> bullets;
    const std::unordered_map<i32,AnmScriptLoc>* bullet_scripts=nullptr;
    const std::unordered_map<i32,AnmScriptLoc>* effect_scripts=nullptr;
    const std::unordered_map<i32,std::array<float,2>>* bullet_sprite_sizes=nullptr;
    std::vector<InfiniteLaser> lasers;
    // Static curve rectangles already registered with the CPU before a discharge cut.
    std::vector<InfiniteLaser> cpu_discharge_curves;
    std::vector<u32> cpu_discharge_fragments;
    std::vector<Spirit> spirits;
    std::vector<Pickup> pickups;
    std::vector<EnemyDeath> deaths;
    unsigned pickup_serial=0;
    bool pickup_birth_before_item_pass=false;
    std::array<unsigned,2> retiring_pickup_slots{};
    int defeated=0,collected=0,combo=0,combo_timer=0,combo_peak=0,pickup_rate=100,pickup_fraction=0;
    float pickup_speed=5,pickup_range=70;
    int combo_display=0,combo_display_timer=0;
    ComboAttack combo_attack;
    int incoming_extra_level=0,incoming_boss_level=0;
    // Native manager +0x54..+0x90: enemy IDs, not a count or phase variable.
    std::array<u32,16> boss_slots{};
    u32 boss_control_flags=0; // manager +0x94; ECL512 clears only bit 0.
    int boss_timer_remaining=-1;
    bool boss_occupied() const {for(u32 id:boss_slots)if(id)return true;return false;}
    bool register_boss(Enemy& enemy,int slot);
    float player_x=0,player_y=400,opponent_x=0,opponent_y=400;
    // Native field manager +0x10..+0x1c, shared by every enemy VM in this field.
    std::array<i32,4> field_ints{};
    int pending_energy=0;
    struct Spell {u32 host_id=0;bool active=false;int number=0,timeout=0,flags=0;u32 generation=0;std::string name_bytes,animation_file;} spell;
    i64 earned_score=0;
    bool card_near_damage=false;
    bool player_damage_reduced=false;
    int player_damage_cap=0; // SHT+0x28; zero for worlds without a player SHT.
    bool damage_enemy(Enemy& enemy,int damage,bool forced=false){
        return damage_enemy(enemy,damage,forced,battle_frame);
    }
    bool damage_enemy(Enemy& enemy,int damage,bool forced,u32 damage_frame);
    bool dispatch_enemy_death(Enemy& enemy,bool opponent_animation_queue=false,bool emit_death_effect=true);
    void launch_animal_spirit(const Enemy& enemy);
    void finish_enemy_deaths(u32 only_id=0);
    void finish_hit_feedback(u32 native_mode_flags=0);
    void advance_enemy_protection(Enemy& enemy);
    int cancel_bullets_circle(float x,float y,float radius,int limit=99999,bool respect_lock=true,bool preserve_new_counters=false);
    int cancel_lasers_region(const std::function<bool(float,float)>& inside,bool respect_lock=true,
        const std::function<bool(float,float,float)>& rectangleSample={},u32 laser_id=0,bool registered_only=false,bool global_clear=false,u32 before_owner=0,bool ecl_clear=false,u32 before_id=0);
    void cancel_enoko_trap(float x,float y,float angle);
    void cancel_all_bullets();
    void cancel_all_lasers();
    int cancel_bullets_shape(const std::function<bool(float,float,float)>& contact,bool inlineAnimation=false,bool fullContactRadius=false);
    int cancel_bullets_polygon(float x,float y,float radius,float angle,int sides,u32 before_id=0);
    int cancel_bullets_rect(float x,float y,float width,float height,float angle=0);
    int cancel_lasers_rect(float x,float y,float width,float height,float angle,u32 laser_id=0);
    int cancel_lasers_circle(float x,float y,float radius,bool respect_lock=true,bool registered_only=false,u32 before_owner=0,bool ecl_clear=false);
    void tick_death_chains();
    void tick_vs_death_chain_cancels();
    void cancel_death_chain_bullets(const DeathChain& chain,float radius,int frame,int reflected_kind=-1);
    void finish_laser_graze(bool player_contacts,float player_radius,bool invulnerable=false);
    void finish_bullet_graze(bool player_contacts,float player_radius,bool cancel_contacts=false,u32 shield_contact=0,const std::function<bool(Bullet&)>& contact={},bool protected_contacts=false,const std::function<bool()>& protected_contacts_now={},const std::function<bool()>& ignored_contacts_now={});
    void cancel_contact_bullet(Bullet& bullet);
    // Damage rectangles inherit status bits from the manager's last freed area.
    std::vector<DamageAreaLease> free_area_purification=std::vector<DamageAreaLease>(128);
    bool track_area_reuse=true;
    DamageAreaLease take_area_purification(){
        extern bool traceOpeningRng;
        const auto lease=free_area_purification.empty()?DamageAreaLease{false,false}:free_area_purification.back();
        if(!free_area_purification.empty())free_area_purification.pop_back();
        if(traceOpeningRng)std::printf("ENEMYDBG {\"event\":\"area-pool-take\",\"frame\":%d,\"player\":[%.9g,%.9g],\"tagged\":%d,\"pooled\":%d,\"free\":%zu}\n",battle_frame,player_x,player_y,int(lease.tagged),int(lease.pooled),free_area_purification.size());
        return lease;
    }
    void release_area_purification(DamageAreaLease lease){
        if(lease.pooled)free_area_purification.push_back(lease);
        extern bool traceOpeningRng;
        if(traceOpeningRng)std::printf("ENEMYDBG {\"event\":\"area-pool-return\",\"frame\":%d,\"player\":[%.9g,%.9g],\"tagged\":%d,\"pooled\":%d,\"free\":%zu}\n",battle_frame,player_x,player_y,int(lease.tagged),int(lease.pooled),free_area_purification.size());
    }
    std::vector<DeathChain> death_chains,death_chain_visuals; // one-shot ANM creation events
    std::vector<BulletCancel> bullet_cancels;
    u32 next_visual_order=1;
    int cancelled_bullets=0;
    int grazed_bullets=0;
    const std::unordered_map<i32,AnmScriptLoc>* enemy_scripts=nullptr;
    const std::unordered_map<i32,AnmScriptLoc>* (*resolve_animation_scripts)(const std::string&)=nullptr;
    void (*publish_enemy_constructor_bounds)(Enemy&,const AnmVm&,const std::string&)=nullptr;
    std::unordered_map<u64,AnmVm> initialized_enemy_animations;
    std::vector<GrazeParticle> graze_particles;
    int purify_orin(float x,float y,float radius);
    int convert_zanmu(float x,float y,float radius,int& ordinary_count);
    void spawn_pickup(int type,float x,float y,float vx,float vy);
    void scatter_charge_pickup(float x,float y);
    void tick_pickups(float player_x,float player_y,bool bomb_collect=false,bool can_collect=true,bool hit_pending=false);
    void advance_vs_projectiles();
    ReflectionRng bullet_rng; // Native algorithm; shared replay seed is not wired yet.
    u32 next_id=1;
    u32 last_spawned_id=0;

    WaveSchedule wave_schedule;
    std::unordered_map<i32,u32> wave_counts;
    i32 current_wave=0;
    // Runtime audit: skipped operations remain visible instead of being
    // mistaken for fully reconstructed gameplay.
    std::unordered_map<u16,u32> unhandled_opcodes;
    // 1013/1015: eight integer values per difficulty-dependent parameter row.
    // These include enemy HP; they are not animation sprite sequences.
    i32 difficulty=0;
    std::unordered_map<i32,std::array<i32,8>> difficulty_values;
    // current spirit type set by ins_502+1034 (pending reverse); 1037 uses this
    i32 current_spirit_type=0;
    bool message_active=false,message_signal=false;
    std::vector<ScreenShakeRequest> screen_shake_events;
    std::vector<i32> sound_events;
    ChargeRegion charge_region;
    void strengthen_tsukasa_bullets(const Enemy& e,bool registered_origin=false,const std::function<bool(const Bullet&,int)>& prepare_filter={});
    void apply_bullet_changes(Bullet& bullet);
    // Active only while the enemy manager dispatches constructor contact callbacks.
    const std::function<int(Enemy&)>* constructor_contacts=nullptr;
    u32 constructor_contact_id=0;
    void tick_wave(bool tickSpiritMeter=true,
        const std::function<int(Enemy&)>& collect_shot_damage={},bool defer_new_lasers=false);
    void finish_new_lasers();
    void tick_spirit_meter();
    void advance_guarded_enemy_scripts(bool first_async_only=false,const ChargeRegion* visit_region=nullptr);
    void advance_discharge_scripts(bool birth_only=false);
    void prepare_tsukasa_birth_strengthening(float x,float y,float width,float height,float angle);
    void prepare_sanae_extra_arrivals(float x,float y,float radius,bool result_phase=false);
    void resolve_marisa_extra_arrivals(u32 newer_than=0,bool result_phase=false,GameWorld* sender=nullptr,const std::function<bool(Enemy&)>& birth_clear={},const ChargeRegion* birth_region=nullptr);
    void register_native_extra_release();
    void register_marisa_extra_arrival(const std::string& sub,float x,float y,int life,
                                       const std::vector<const EclProgram*>& source,u32 reserved_id=0);

    std::function<int(const Enemy&,float,float)> visit_enemy_contact;
    bool enemy_graze_enabled=false;
    float enemy_graze_radius=3.f;
    int tick_enemy_graze(const Enemy& enemy,float px,float py,float radius);
    int tick_enemy_graze(const Enemy& enemy,float px,float py,float radius,float contact_x,float contact_y);
private:
    enum class LaserPass { BeforeCpu, Remaining, NewStraight };
    void advance_lasers(LaserPass pass,int motion_frame);
    void advance_bullet(Bullet& bullet);
    void advance_canceling_bullet(Bullet& bullet);
    void cancel_bullet(Bullet& bullet,bool inlineAnimation,bool createRoot=true,float animation_step=1.f);
    void record_bullet_cancel(Bullet& bullet,float x,float y,bool initialize,bool play_sound=true);
    void cull_vs_bullet(Bullet& bullet);
    void step_enemy_script(Enemy& enemy);
    std::vector<i32> reusable_bullet_release_;
    std::vector<bool> reusable_bullet_interrupt_;
    std::vector<bool> reusable_bullet_motion_;
    std::vector<u32> reusable_bullet_slots_;
    u32 unused_bullet_slots_=bullet_capacity;
    struct GrazeReward {float x,y;u32 color,laser_id;};
    std::vector<GrazeReward> laser_graze_rewards_;
    bool bullet_graze_pending_=false;
    bool collecting_discharge_geometry_=false;
    bool curve_motion_pending_=false;
    void tick_bullet_graze(Bullet& bullet,float px,float py,float player_radius,bool protected_contact=false,bool ignored_contact=false);
    void award_graze(float x,float y,u32 color);
    void tick_graze_particles();
    std::vector<const EclProgram*> programs_;   // full program set (root + includes)
    const EclProgram* enemy_prog_=nullptr;
};
}
