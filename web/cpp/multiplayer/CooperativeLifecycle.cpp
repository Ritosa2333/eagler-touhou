#include <eagler/gameplay/CooperativeRules.hpp>
#include "CooperativeLifecycle.hpp"
#include <type_traits>

namespace th08::multiplayer {
namespace {
static_assert(std::is_trivially_copyable_v<CooperativeState>);
constexpr std::int64_t rescue_radius_squared=2000LL*2000LL;
void clear_progress(CooperativeSeat& seat) noexcept {seat.progress=0;seat.target=-1;}
void clear_power(CooperativeSeat& seat) noexcept {seat.power_taps=seat.power_window=0;}
bool nearby(const CooperativeSeatInput& a,const CooperativeSeatInput& b) noexcept {
    const auto x=std::int64_t(a.x)-b.x,y=std::int64_t(a.y)-b.y;
    if(x< -2000||x>2000||y< -2000||y>2000)return false;
    return x*x+y*y<=rescue_radius_squared;
}
void candidates(eagler::cooperative::LifeRecipient& best,const CooperativeState& state,
                const CooperativeFrameInput& input,std::uint8_t giver,bool legacy) noexcept {
    for(std::uint8_t seat=0;seat<state.count;++seat){
        if(seat==giver||!nearby(input.seats[giver],input.seats[seat]))continue;
        const bool spirit=state.seats[seat].spirit;
        if(!spirit&&(!input.seats[seat].available||!input.seats[seat].can_receive||input.seats[seat].lives>=8))continue;
        const auto dx=std::int64_t(input.seats[giver].x)-input.seats[seat].x;
        const auto dy=std::int64_t(input.seats[giver].y)-input.seats[seat].y;
        best.consider(seat,spirit,input.seats[seat].lives,legacy?0:dx*dx+dy*dy);
    }
}
std::int8_t power_recipient(const CooperativeState& state,const CooperativeFrameInput& input,std::uint8_t giver) noexcept {
    eagler::cooperative::PowerRecipient best;
    for(std::uint8_t seat=0;seat<state.count;++seat){
        if(seat==giver||state.seats[seat].spirit||!input.seats[seat].available||
           !input.seats[seat].can_receive||input.seats[seat].power>=128||
           !nearby(input.seats[giver],input.seats[seat]))continue;
        best.consider(seat,input.seats[seat].power);
    }
    return std::int8_t(best.seat);
}
void emit(CooperativeTick& result,CooperativeEventKind kind,std::uint8_t giver,std::int8_t target) noexcept {
    if(result.count<4)result.events[result.count++]={kind,giver,target};
}
}
void reset(CooperativeState& state,std::uint8_t count) noexcept {
    state={};state.count=count>=2&&count<=3?count:0;
    for(auto& seat:state.seats)seat.target=-1;
}
void begin_stage(CooperativeState& state) noexcept {
    for(std::uint8_t index=0;index<state.count;++index){
        auto& seat=state.seats[index];
        clear_progress(seat);clear_power(seat);seat.waiting_for_focus_release=false;
        // A completed stage is a clean cooperative boundary.  The next native
        // Player graph is freshly initialized, so keeping the policy seat in
        // Spirit would immediately disable that new Player again and contradict
        // the shared multiplayer rule that ghosts return for the next stage.
        seat.spirit=false;
    }
    state.wipe_progress=0;state.retry_pending=false;
}
bool enter_spirit(CooperativeState& state,std::uint8_t seat,std::int8_t drift_x,std::int8_t drift_y) noexcept {
    if(seat>=state.count||state.seats[seat].spirit||!drift_x||!drift_y)return false;
    auto& current=state.seats[seat];current.spirit=true;current.drift_x=drift_x;current.drift_y=drift_y;
    clear_progress(current);clear_power(current);current.waiting_for_focus_release=false;return true;
}
void revive(CooperativeState& state,std::uint8_t seat) noexcept {
    if(seat>=state.count)return;
    auto& current=state.seats[seat];current.spirit=false;current.waiting_for_focus_release=false;
    clear_progress(current);clear_power(current);state.wipe_progress=0;state.retry_pending=false;
}
CooperativeTick advance(CooperativeState& state,const CooperativeFrameInput& input,
                        LifeItemAllocator allocate_life,PowerItemAllocator allocate_power,void* context,bool legacy_life_items) noexcept {
    auto live=input;
    CooperativeTick result{};if(state.count<2||state.count>3)return result;
    for(std::uint8_t giver=0;giver<state.count;++giver){
        auto& source=state.seats[giver];const auto& controls=input.seats[giver];
        if(source.spirit||!controls.available||!controls.can_give||controls.power<20){clear_power(source);}
        else{
            const auto power_target=power_recipient(state,input,giver);
            if(power_target<0)clear_power(source);
            else{
                if(source.power_window&&!--source.power_window)source.power_taps=0;
                if(controls.shoot_pressed){
                    ++source.power_taps;source.power_window=24;
                    if(source.power_taps>=5){
                        clear_power(source);
                        if(allocate_power&&allocate_power(context,giver,std::uint8_t(power_target)))
                            emit(result,CooperativeEventKind::PowerItems,giver,power_target);
                    }
                }
            }
        }
        if(controls.focus_pressed&&!controls.shoot)clear_power(source);
        if(source.waiting_for_focus_release){clear_progress(source);if(!controls.focus)source.waiting_for_focus_release=false;continue;}
        if(source.spirit||!controls.available||!controls.can_give){clear_progress(source);continue;}
        const auto select=[&](eagler::cooperative::LifeRecipient& best){
            candidates(best,state,live,giver,legacy_life_items);
        };
        const auto commit=[&](const eagler::cooperative::LifeRecipient& best){
            const auto target=std::uint8_t(best.seat);
            auto& receiver=live.seats[target];
            if(best.revive){
                revive(state,target);
                // A rescued player keeps any banked stock. Later donors now
                // see a living recipient, even before the roster is redrawn.
                if(!legacy_life_items)receiver.available=receiver.can_receive=true;
                emit(result,CooperativeEventKind::Revive,giver,target);
            }else{
                if(!allocate_life||!allocate_life(context,giver,target))return false;
                if(!legacy_life_items){++receiver.lives;++result.life_change[target];}
                emit(result,CooperativeEventKind::LifeItem,giver,target);
            }
            --result.life_change[giver];
            if(!legacy_life_items)--live.seats[giver].lives;
            source.waiting_for_focus_release=true;
            return true;
        };
        const bool ready=!controls.shoot&&live.seats[giver].lives>0;
        if(legacy_life_items){
            // Read-only compatibility for recordings made before revision 19.
            eagler::cooperative::LifeRecipient old;
            select(old);
            if(!ready||old.seat<0){clear_progress(source);continue;}
            if(source.target!=old.seat){source.target=std::int8_t(old.seat);source.progress=0;}
            if(eagler::cooperative::AdvanceLifeTransfer(source.progress,controls.focus_pressed,true)){
                clear_progress(source);
                commit(old);
            }
        }else{
            eagler::cooperative::TryLifeTransfer(source.progress,controls.focus_pressed,ready,select,commit);
        }
    }
    bool wiped=true;for(std::uint8_t seat=0;seat<state.count;++seat)if(!state.seats[seat].spirit){wiped=false;break;}
    if(!wiped){state.wipe_progress=0;state.retry_pending=false;}
    else if(!state.retry_pending){
        if(state.wipe_progress<wipe_retry_ticks)++state.wipe_progress;
        if(state.wipe_progress==wipe_retry_ticks){state.retry_pending=true;emit(result,CooperativeEventKind::Retry,0,-1);}
    }
    return result;
}
}
