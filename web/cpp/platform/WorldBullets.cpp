#include <eagler/compiler/Intrinsics.hpp>
#include "../game/CallbackNames.hpp"
#include "World.hpp"
#include "GameplayData.hpp"
#include "../game/ProjectileSystems.hpp"
#include "../game/HighRefresh.hpp"
#include <cstdlib>
namespace th10::browser {
namespace {
struct Resources final:ProjectileSystemsEnvironment {
    World& w;explicit Resources(World& world):w(world){chain=&w.engine.chain_value;callbacks=&w.engine.callback_environment;animations=&w.engine;active_bullets=&w.actors.bullets;active_lasers=&w.actors.lasers;bullet_update=callback_id::BulletsUpdate;bullet_draw=callback_id::BulletsDraw;laser_update=callback_id::LasersUpdate;laser_draw=callback_id::LasersDraw;}
    AnmFile* load_bullet_animations() override{return w.engine.manager.load(7,"bullet.anm",w.engine.resources);}
    void discard_file_animations(AnmFile* file) override{w.engine.manager.registry.discard_file(file);}
    void missing_bullet_animations() override{w.fail();}
    void* allocate_manager(u32 size) override{
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
        if(size==sizeof(LaserManager)){
            auto* result=w.rollback_laser_owners.allocate(size);
            if(!result){w.fail();return nullptr;}
            // allocate does not clear retired payload; save its complete
            // aligned storage before the native initializer overwrites it.
            if(w.engine.rollback_state&&!w.engine.rollback_state->Touch(result,sizeof(multiplayer::LaserOwnerPool::Storage))){
                if(!w.rollback_laser_owners.release(result))eagler::compiler::Trap();
                w.fail();return nullptr;
            }
            return result;
        }
#endif
        return std::malloc(size);
    }
    void release_manager(void* p) override{
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
        if(w.rollback_laser_owners.owns(p)){
            if(!w.rollback_laser_owners.release(p))eagler::compiler::Trap();return;
        }
        // LaserManager::shutdown releases concrete beams through this resource
        // adapter, not the ordinary LaserEnvironment::release callback.
        if(p&&w.rollback_lasers.owns(p)){
            if(!w.rollback_lasers.release(p))eagler::compiler::Trap();return;
        }
#endif
        std::free(p);
    }
    void destroy_laser(EnemyLaser& laser) override{w.destroy_laser(laser);}
};
struct Bullets final:BulletBehaviorEnvironment {
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    bool preserve_bullet(EnemyBullet& bullet) override{
        if(!w.engine.rollback_state||w.engine.rollback_state->Touch(&bullet,sizeof(bullet)))return true;
        w.fail();return false;
    }
#endif
    World& w;explicit Bullets(World& world,const Vec3* origin=nullptr):w(world){
        default_rate=&w.engine.speed;manager=&w.engine.manager;effect_file=w.actors.bullets->animation_file;animations=&w.engine;allocation=&w.engine;controller_flags=w.actors.session?&w.actors.session->session_flags:nullptr;player_position=&w.actors.player->position;rng=&w.engine.script_random;
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
        preserve_bullets=w.engine.rollback_state!=nullptr;
        player_position=&w.target_player(origin?*origin:Vec3{});
#else
        (void)origin;
#endif
        sprite_scripts=gameplay_data::sprite_scripts;cancel_types=gameplay_data::cancel_types;cancel_scripts=gameplay_data::cancel_scripts;draw_layers=gameplay_data::draw_layers;hitbox_sizes=gameplay_data::hitbox_sizes;
#ifdef TH_ENABLE_THPRAC
        real_bullet_sprite=&w.state.practice.real_bullet_sprite;
#endif
    }
    void spawn_faith(const Vec3& p) override{w.spawn_item(p,8,0xffffffff,-1.5707964f,.6f);}
    void play_turn_sound(i32 id) override{w.sound(id);}
    void run_commands(EnemyBullet& bullet) override{
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
        Bullets env(w,&bullet.motion.position);bullet.process_commands(env);
#else
        bullet.process_commands(*this);
#endif
    }
    void emit(const BulletEmitter& emitter) override{
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
        Bullets env(w,&emitter.position);emitter.fire(*w.actors.bullets,env);
#else
        emitter.fire(*w.actors.bullets,*this);
#endif
    }
    void update_feature(EnemyBullet& bullet,BulletFeature feature) override{
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
        Bullets env(w,&bullet.motion.position);bullet.update_feature(feature,env);
#else
        bullet.update_feature(feature,*this);
#endif
    }
    i32 collide_player(const Vec3& p,const Vec2& size) override{return w.collide_player(p,size);}
    void play_sound(i32 id,float x) override{w.sound(id,x);}
    void submit(AnmVm& vm) override{w.engine.draw(vm);}
    bool presentation(const EnemyBullet& bullet,Vec3& position,float& angle) override{
        if(!high_refresh::render_only||!high_refresh::active)return false;const auto index=&bullet-w.actors.bullets->pool;if(index<0||index>=2000)return false;const auto& before=w.bullet_presentation[index];
        const float dx=bullet.motion.position.x-before.position.x,dy=bullet.motion.position.y-before.position.y;if(!before.active||before.id!=bullet.id||before.state!=bullet.state||dx*dx+dy*dy>=16384.0f)return false;
        position={high_refresh::lerp_world(before.position.x,bullet.motion.position.x),high_refresh::lerp_world(before.position.y,bullet.motion.position.y),high_refresh::lerp_world(before.position.z,bullet.motion.position.z)};
        constexpr float pi=3.1415927410125732f,tau=6.2831854820251465f;float delta=bullet.motion.angle-before.angle;if(delta>pi)delta-=tau;else if(delta<-pi)delta+=tau;angle=normalize_angle(before.angle+delta*high_refresh::world_alpha).to_float();return true;
    }
};
}
bool World::create_bullets(){Resources env(*this);return EnemyBulletManager::create(env)!=nullptr;}
void World::destroy_bullets(EnemyBulletManager* p){Resources env(*this);p->shutdown(env);std::free(p);}
void World::clear_bullets(){
#ifdef TH_ENABLE_MULTIPLAYER_GAMEPLAY
    if(engine.rollback_state)for(auto& bullet:actors.bullets->pool)
        if(!engine.rollback_state->Touch(&bullet,sizeof(bullet))){fail();return;}
#endif
    Resources env(*this);actors.bullets->clear(env);
}
i32 World::update_bullets(){for(u32 i=0;i<2000;++i){const auto& b=actors.bullets->pool[i];auto& p=bullet_presentation[i];p.active=b.state!=0;if(p.active)p={b.motion.position,b.motion.angle,b.id,b.state,true};}Bullets env(*this);return actors.bullets->tick(env);}
i32 World::draw_bullets(){Bullets env(*this);return actors.bullets->render(env);}
void World::fire(const BulletEmitter& emitter){Bullets env(*this,&emitter.position);emitter.fire(*actors.bullets,env);}
void World::cancel_bullets(bool protection){Bullets env(*this);actors.bullets->cancel_all(protection,env);}
void World::cancel_bullet(EnemyBullet& bullet){Bullets env(*this);bullet.cancel(env);}
void World::cancel_bullet_circle(const Vec3& p,float radius,bool convert,bool protection){Bullets env(*this);th10::cancel_bullet_circle(actors.bullets->pool,p,radius,convert,protection,env);}
i32 World::cancel_bullet_rectangle(i32 convert){Bullets env(*this);return actors.bullets->cancel_rectangle(convert,gameplay_data::small_colors,gameplay_data::medium_colors,gameplay_data::large_colors,env);}
bool World::create_lasers(){Resources env(*this);return LaserManager::create(env)!=nullptr;}
void World::destroy_lasers(LaserManager* p){Resources env(*this);p->shutdown(env);env.release_manager(p);}
}
