#pragma once
#include <functional>
#include <cstdint>
#include <array>
#include "core/shared/ObjectRecord.hpp"
#include "AimTarget.hpp"
namespace kaikeidou::multiplayer {
enum class PlayerPhase {Update,Damage,Collision,Pickup,ItemMotion};
struct FrameHooks {
    virtual ~FrameHooks()=default;
    virtual void begin()=0;
    virtual void players(PlayerPhase,const std::function<void()>&)=0;
    virtual bool operable()const=0;
    virtual void finish()=0;
    // 进入一次自机目标替换：把全局自机坐标临时改成该发弹源应瞄准的玩家，
    // 返回被覆盖的坐标供离开时恢复。无联机世界时以下自由函数返回空作用域。
    virtual AimScopeState aim_enter(std::uint64_t origin_x,std::uint64_t origin_y,AimPolicy policy)=0;
    virtual void aim_leave(const AimScopeState& state)=0;
    // 跨帧预告特效与实弹共目标锁：预告帧锁定所选席位，发弹帧优先沿用同一存活席位。
    virtual AimScopeState aim_lock_acquire(std::uint64_t origin_x,std::uint64_t origin_y,AimPolicy policy)=0;
    virtual AimScopeState aim_lock_consume(std::uint64_t fallback_x,std::uint64_t fallback_y,AimPolicy fallback_policy)=0;
    virtual void aim_lock_clear()=0;
    // 关卡脚本需要按席位核对固定区域接触时，取各可操作席位的自机记录。
    virtual void seat_players(std::array<ObjectRecord<240>,3>& out,unsigned& count)const=0;
    virtual bool team_bombing()const=0;
    virtual bool team_power_below_cap()const=0;
    virtual unsigned player_count()const=0;
};
class AimScope {
    FrameHooks* hooks_=nullptr;
    AimScopeState state_{};
public:
    AimScope()=default;
    AimScope(FrameHooks& hooks,std::uint64_t x,std::uint64_t y,AimPolicy policy):
        hooks_(&hooks),state_(hooks.aim_enter(x,y,policy)){}
    AimScope(const AimScope&)=delete;
    AimScope& operator=(const AimScope&)=delete;
    AimScope(AimScope&& other)noexcept:hooks_(other.hooks_),state_(other.state_){other.hooks_=nullptr;}
    AimScope& operator=(AimScope&&)=delete;
    ~AimScope(){if(hooks_)hooks_->aim_leave(state_);}
};
template<class C>auto begin(C& c,int)->decltype(c.multiplayer,void()){if(c.multiplayer)c.multiplayer->begin();}
template<class C>void begin(C&,...){ }
template<class C,class F>auto players(C& c,PlayerPhase phase,F body,int)->decltype(c.multiplayer,void()){
    if(c.multiplayer)c.multiplayer->players(phase,body);else body();
}
template<class C,class F>void players(C&,PlayerPhase,F body,...){body();}
template<class C>auto operable(C& c,int)->decltype(c.multiplayer,bool()){return !c.multiplayer||c.multiplayer->operable();}
template<class C>bool operable(C&,...){return true;}
template<class C>auto finish(C& c,int)->decltype(c.multiplayer,void()){if(c.multiplayer)c.multiplayer->finish();}
template<class C>void finish(C&,...){ }
template<class C>auto attached(C& c,int)->decltype(c.multiplayer,bool()){return c.multiplayer!=nullptr;}
template<class C>bool attached(C&,...){return false;}
template<class C>auto aim_scope(C& c,std::uint64_t x,std::uint64_t y,AimPolicy policy,int)->decltype(c.multiplayer,AimScope()){
    if(!c.multiplayer)return AimScope();
    return AimScope(*c.multiplayer,x,y,policy);
}
template<class C>AimScope aim_scope(C&,std::uint64_t,std::uint64_t,AimPolicy,...){return AimScope();}
// 关卡脚本深处没有联机上下文时使用同一作用域：世界在每帧开始时注册，结束时注销。
inline FrameHooks*& ambient_hooks(){static FrameHooks* value=nullptr;return value;}
inline void seat_players(std::array<ObjectRecord<240>,3>& out,unsigned& count){
    count=0;
    if(auto* hooks=ambient_hooks())hooks->seat_players(out,count);
}
class AmbientAimScope {
    FrameHooks* hooks_=nullptr;
    AimScopeState state_{};
public:
    AmbientAimScope()=default;
    AmbientAimScope(std::uint64_t x,std::uint64_t y,AimPolicy policy):hooks_(ambient_hooks()){
        if(hooks_)state_=hooks_->aim_enter(x,y,policy);
    }
    AmbientAimScope(const AmbientAimScope&)=delete;
    AmbientAimScope& operator=(const AmbientAimScope&)=delete;
    AmbientAimScope(AmbientAimScope&& other)noexcept:hooks_(other.hooks_),state_(other.state_){other.hooks_=nullptr;}
    AmbientAimScope& operator=(AmbientAimScope&&)=delete;
    ~AmbientAimScope(){if(hooks_)hooks_->aim_leave(state_);}
};
class AmbientAimLockScope {
    FrameHooks* hooks_=nullptr;
    AimScopeState state_{};
public:
    AmbientAimLockScope()=default;
    AmbientAimLockScope(bool acquire,std::uint64_t x,std::uint64_t y,AimPolicy policy):hooks_(ambient_hooks()){
        if(hooks_)state_=acquire?hooks_->aim_lock_acquire(x,y,policy):hooks_->aim_lock_consume(x,y,policy);
    }
    AmbientAimLockScope(const AmbientAimLockScope&)=delete;
    AmbientAimLockScope& operator=(const AmbientAimLockScope&)=delete;
    AmbientAimLockScope(AmbientAimLockScope&& other)noexcept:hooks_(other.hooks_),state_(other.state_){other.hooks_=nullptr;}
    AmbientAimLockScope& operator=(AmbientAimLockScope&&)=delete;
    ~AmbientAimLockScope(){if(hooks_)hooks_->aim_leave(state_);}
};
inline void clear_locked_aim(){if(auto* hooks=ambient_hooks())hooks->aim_lock_clear();}
inline bool any_bombing(const ObjectRecord<240>& fallback){
    if(auto* hooks=ambient_hooks())return hooks->team_bombing();
    return fallback.word(0x2c)!=0;
}
inline bool any_power_below_cap(const ObjectRecord<240>& fallback){
    if(auto* hooks=ambient_hooks())return hooks->team_power_below_cap();
    const auto power=fallback.word(8);
    const auto signed_power=power>>31?static_cast<std::int64_t>(power)-0x100000000ll:static_cast<std::int64_t>(power);
    return signed_power<400;
}
inline unsigned player_count(){
    if(auto* hooks=ambient_hooks())return hooks->player_count();
    return 1u;
}
}
