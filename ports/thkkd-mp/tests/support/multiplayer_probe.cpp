// 多人边界夹具只进入诊断构建，继续调用正式世界帧、资源服务和保存服务。
#include "../../src/platform/web/Main.cpp"
extern "C" {
EMSCRIPTEN_KEEPALIVE int thkkd_test_mp_stage_clear(unsigned stage,unsigned frame){return checked([&]{
    if(!multiplayer_world||stage>4)throw std::invalid_argument("过关夹具参数无效");
    auto& memory=game->memory();memory.word(0xb3e2ec,stage);memory.word(0xa77390,3);memory.word(0xa733c0,std::array<unsigned,5>{{6,7,9,10,13}}[stage]);memory.word(0xb3e2e8,frame);memory.reconcile();return 0;
});}
EMSCRIPTEN_KEEPALIVE int thkkd_test_mp_ghost(unsigned seat){return checked([&]{
    if(!multiplayer_world||seat>=multiplayer_world->state.config.count||seat==multiplayer_world->state.config.host)throw std::invalid_argument("幽灵夹具参数无效");
    auto& player=multiplayer_world->state.seats[seat];player.ghost=true;player.player.word(0,1);player.player.word(0x14,unsigned(-1));player.player.word(8,0);player.pending_lives=2;player.pending_bombs=1;return 0;
});}
EMSCRIPTEN_KEEPALIVE int thkkd_test_mp_terminal(unsigned stage){return checked([&]{
    if(!multiplayer_world||(stage!=5&&stage!=6))throw std::invalid_argument("局末夹具参数无效");
    auto& memory=game->memory();memory.word(0xb3e2ec,stage);memory.word(0xa77390,3);memory.word(0xa733c0,stage==5?13:25);memory.word(0xb3e2e8,510);memory.reconcile();return 0;
});}
EMSCRIPTEN_KEEPALIVE int thkkd_test_mp_player(unsigned index,unsigned lives,unsigned bombs,unsigned power,unsigned state,unsigned timer,double x,double y){return checked([&]{
    if(!multiplayer_world||index>=multiplayer_world->state.config.count||lives>8||bombs>8||power>400||state>2)throw std::invalid_argument("合作边界玩家参数无效");
    auto& seat=multiplayer_world->state.seats[index];auto& player=seat.player;
    player.word(0,state);player.word(4,timer);player.word(0x14,lives);player.word(0x18,bombs);player.word(8,power);player.word(0x28,0);player.word(0x2c,0);player.quad(0x90,crt_sse2::bits(x));player.quad(0x98,crt_sse2::bits(y));
    reset_player_options(seat.options,player,{seat.character(),seat.weapon()},0,item_pickup_detail::power_level(power,multiplayer::rules::PrecisionBits));
    if(index==multiplayer_world->state.config.host){auto& memory=game->memory();memory.write(0xa8cd68,player.data.data(),player.data.size());memory.write(0xa74f70,reinterpret_cast<const std::uint8_t*>(&seat.options.options),sizeof(seat.options.options));memory.reconcile();}return 0;
});}
EMSCRIPTEN_KEEPALIVE int thkkd_test_mp_pending(unsigned index,unsigned lives,unsigned bombs){return checked([&]{if(!multiplayer_world||index>=multiplayer_world->state.config.count||lives>8||bombs>8)throw std::invalid_argument("幽灵奖励夹具参数无效");auto& seat=multiplayer_world->state.seats[index];seat.pending_lives=lives;seat.pending_bombs=bombs;return 0;});}
EMSCRIPTEN_KEEPALIVE unsigned thkkd_test_mp_gifts(){unsigned count=0;if(multiplayer_world)for(unsigned i=0;i<world->items.items.size();++i)if(world->items.items[i].word(0)&&multiplayer_world->state.item_routes[i].gift!=multiplayer::CooperativeState::Gift::None)++count;return count;}
EMSCRIPTEN_KEEPALIVE unsigned thkkd_test_mp_wipe(){return multiplayer_world?multiplayer_world->state.wipe_frames:0;}
// 自机目标夹具：返回进入作用域前、作用域内和离开后的自机坐标，
// 同时验证解析结果与“临时改写全局自机位置并恢复”的完整链路。
EMSCRIPTEN_KEEPALIVE const unsigned* thkkd_test_mp_aim_scope(unsigned policy,double x,double y){
    static std::array<unsigned,12> out{};
    const auto store=[&](std::size_t index,double value){std::uint64_t bits;std::memcpy(&bits,&value,8);out[index*2]=unsigned(bits);out[index*2+1]=unsigned(bits>>32);};
    if(!multiplayer_world||policy>3){for(auto& value:out)value=0xffffffffu;return out.data();}
    const auto& memory=game->memory();
    store(0,crt_sse2::real(memory.quad(0xa8cdf8)));store(1,crt_sse2::real(memory.quad(0xa8ce00)));
    constexpr std::array<multiplayer::AimPolicy,4> policies{{multiplayer::AimPolicy::Nearest,multiplayer::AimPolicy::Average,multiplayer::AimPolicy::MinY,multiplayer::AimPolicy::Furthest}};
    const auto scope=multiplayer_world->aim_enter(crt_sse2::bits(x),crt_sse2::bits(y),policies[policy]);
    store(2,crt_sse2::real(memory.quad(0xa8cdf8)));store(3,crt_sse2::real(memory.quad(0xa8ce00)));
    multiplayer_world->aim_leave(scope);
    store(4,crt_sse2::real(memory.quad(0xa8cdf8)));store(5,crt_sse2::real(memory.quad(0xa8ce00)));
    return out.data();
}
// 跨帧共目标锁夹具：mode=0 获取并锁定，mode=1 消费锁定目标（失效时退回），mode=2 清除锁，mode=3 追踪更新。
EMSCRIPTEN_KEEPALIVE const unsigned* thkkd_test_mp_aim_lock_scope(unsigned mode,unsigned policy,double x,double y){
    static std::array<unsigned,12> out{};
    const auto store=[&](std::size_t index,double value){std::uint64_t bits;std::memcpy(&bits,&value,8);out[index*2]=unsigned(bits);out[index*2+1]=unsigned(bits>>32);};
    if(!multiplayer_world||policy>3||mode>3){for(auto& value:out)value=0xffffffffu;return out.data();}
    if(mode==2){multiplayer_world->aim_lock_clear();for(auto& value:out)value=0;return out.data();}
    const auto& memory=game->memory();
    store(0,crt_sse2::real(memory.quad(0xa8cdf8)));store(1,crt_sse2::real(memory.quad(0xa8ce00)));
    constexpr std::array<multiplayer::AimPolicy,4> policies{{multiplayer::AimPolicy::Nearest,multiplayer::AimPolicy::Average,multiplayer::AimPolicy::MinY,multiplayer::AimPolicy::Furthest}};
    const auto lock_phase=mode==0?multiplayer::AimLockPhase::Acquire:mode==3?multiplayer::AimLockPhase::Track:multiplayer::AimLockPhase::Consume;
    const auto scope=multiplayer_world->aim_lock(lock_phase,crt_sse2::bits(x),crt_sse2::bits(y),policies[policy]);
    store(2,crt_sse2::real(memory.quad(0xa8cdf8)));store(3,crt_sse2::real(memory.quad(0xa8ce00)));
    multiplayer_world->aim_leave(scope);
    store(4,crt_sse2::real(memory.quad(0xa8cdf8)));store(5,crt_sse2::real(memory.quad(0xa8ce00)));
    return out.data();
}
// 特效 kind=13 多人渲染位置检查：写入第 0 槽 kind=13 坐标后调用原生效果绘制入口 0x612480，
// 返回渲染队列首个圆形实例坐标 (x, y) 以核对是否按效果坐标而非 1P 房主绘制。
EMSCRIPTEN_KEEPALIVE const float* thkkd_test_mp_effect13_draw_xy(double x,double y){
    static std::array<float,3> out{};
    out={-1.f,-1.f,0.f};
    if(!multiplayer_world||!world||!game||!platform)return out.data();
    const bool old_no_render=platform->no_render;
    platform->no_render=false;
    for(auto& eff:world->effects.effects)eff={};
    auto& eff=world->effects.effects[0];
    eff.word(0,1);eff.word(4,2);eff.word(8,0x123456u);eff.word(0xc,13);
    eff.quad(0x60,crt_sse2::bits(x));eff.quad(0x68,crt_sse2::bits(y));
    game->memory().reconcile();
    shared_render_queue().begin_frame();
    platform->invoke({static_cast<MenuSceneApi>(0x612480u),{},{},{}});
    platform->no_render=old_no_render;
    for(const auto& inst:shared_render_queue().instances){
        if(((inst.meta>>1)&7u)==2u){out={inst.x,inst.y,1.f};break;}
    }
    return out.data();
}
}
