#pragma once
#include "core/shared/ThrowGuard.hpp"
#include "CooperativeState.hpp"
#include "FrameHooks.hpp"
#include "CollisionBatch.hpp"
#include "InputFrame.hpp"
#include <eagler/netplay/DirectTouchState.hpp>
#include "GameState.hpp"
#include <optional>

namespace kaikeidou::multiplayer {
class World final:public FrameHooks {
    GameState& game_;
    CombinedGameHost& host_;
    GameplayHostContext& context_;
    GameStartEntryMemory& memory_;
    unsigned active_=0,last_stage_=0;
    bool in_player_=false;
    std::array<InputFrame,3> motion_inputs_{};
    std::array<Netplay::DirectTouchState,3> touch_{};
    bool motion_seen_=false;
    std::array<std::array<std::uint32_t,16>,3> counters_{};
    std::array<std::uint32_t,16> combined_{};
    std::array<std::array<std::uint32_t,3000>,3> graze_timers_{},graze_once_{};
    std::array<std::uint32_t,3000> births_{};
    std::array<unsigned,80> damage_remainders_{},damage_ids_{};
    template<class T>void write(unsigned address,const T& value){memory_.write(address,reinterpret_cast<const std::uint8_t*>(&value),sizeof(value));}
    void character(unsigned index){memory_.word(0xa74c0c,state.seats[index].character());memory_.word(0xa7e614,state.seats[index].weapon());}
    void capture(){
        memory_.reconcile();auto& seat=state.seats[active_];seat.player=game_.player;seat.options=game_.options;seat.shots=game_.shots;seat.bombs=game_.bombs;
        state.team.capture(game_.player);
    }
    void load(unsigned index){
        active_=index;auto& seat=state.seats[index];state.team.apply(seat.player);
        write(0xa8cd68,seat.player);write(0xa74f70,seat.options.options);write(0xa87be0,seat.shots.common);write(0xa79090,seat.shots.weapon);write(0xa72248,seat.bombs.bombs);
        character(index);write(0xa72208,in_player_?counters_[index]:combined_);game_.fire.replay_variant=false;
    }
    void restore_host(){in_player_=false;load(state.config.host);}
public:
    // 自机相关弹幕的目标：最近/平均只用快照里已有的席位坐标，不消耗随机数，
    // 因此回滚与跨端重放一致。
    bool usable_seat(int index)const{
        if(index<0||unsigned(index)>=state.config.count)return false;
        const auto& seat=state.seats[unsigned(index)];
        return seat.operable()&&seat.player.word(0)!=1;
    }
    int select_seat(std::uint64_t origin_x,std::uint64_t origin_y,AimPolicy policy)const{
        const auto decode=[](std::uint64_t bits){double value;std::memcpy(&value,&bits,8);return value;};
        const auto count=state.config.count;
        int best=-1;double best_metric=0;
        for(unsigned i=0;i<count;++i){
            if(!usable_seat(int(i)))continue;
            double metric=0;
            if(policy==AimPolicy::MinY){
                metric=decode(state.seats[i].player.quad(0x98));
                if(best<0||metric<best_metric){best=int(i);best_metric=metric;}
            }else{
                const auto dx=decode(state.seats[i].player.quad(0x90))-decode(origin_x);
                const auto dy=decode(state.seats[i].player.quad(0x98))-decode(origin_y);
                metric=dx*dx+dy*dy;
                const bool better=best<0||(policy==AimPolicy::Furthest?metric>best_metric:metric<best_metric);
                if(better){best=int(i);best_metric=metric;}
            }
        }
        return best;
    }
    AimPoint aim(std::uint64_t origin_x,std::uint64_t origin_y,AimPolicy policy)const{
        const auto decode=[](std::uint64_t bits){double value;std::memcpy(&value,&bits,8);return value;};
        const auto encode=[](double value){std::uint64_t bits;std::memcpy(&bits,&value,8);return bits;};
        const auto count=state.config.count;
        if(policy==AimPolicy::Average){
            double x=0,y=0;unsigned used=0;
            for(unsigned i=0;i<count;++i)if(usable_seat(int(i))){x+=decode(state.seats[i].player.quad(0x90));y+=decode(state.seats[i].player.quad(0x98));++used;}
            if(!used)return {};
            return {encode(x/double(used)),encode(y/double(used)),true};
        }
        const int best=select_seat(origin_x,origin_y,policy);
        if(best<0)return {};
        return {state.seats[unsigned(best)].player.quad(0x90),state.seats[unsigned(best)].player.quad(0x98),true};
    }
    AimScopeState aim_enter_point(std::uint64_t target_x,std::uint64_t target_y){
        AimScopeState state_out{};state_out.saved_x=game_.player.quad(0x90);state_out.saved_y=game_.player.quad(0x98);
        state_out.applied_x=target_x;state_out.applied_y=target_y;state_out.written=true;
        game_.player.quad(0x90,target_x);game_.player.quad(0x98,target_y);
        return state_out;
    }
    AimScopeState aim_enter(std::uint64_t origin_x,std::uint64_t origin_y,AimPolicy policy)override{
        const auto target=aim(origin_x,origin_y,policy);
        if(!target.valid){AimScopeState state_out{};state_out.saved_x=game_.player.quad(0x90);state_out.saved_y=game_.player.quad(0x98);return state_out;}
        return aim_enter_point(target.x,target.y);
    }
    void aim_leave(const AimScopeState& state)override{
        if(!state.written)return;
        // 只有这块逻辑没有改写自机坐标时才恢复，避免覆盖游戏的主动写入。
        if(game_.player.quad(0x90)==state.applied_x)game_.player.quad(0x90,state.saved_x);
        if(game_.player.quad(0x98)==state.applied_y)game_.player.quad(0x98,state.saved_y);
    }
    AimScopeState aim_lock(AimLockPhase phase,std::uint64_t origin_x,std::uint64_t origin_y,AimPolicy policy)override{
        int seat=(phase==AimLockPhase::Acquire||!usable_seat(state.locked_aim_seat))
            ?select_seat(origin_x,origin_y,policy)
            :state.locked_aim_seat;
        state.locked_aim_seat=(phase==AimLockPhase::Consume)?-1:seat;
        if(seat<0)return {};
        return aim_enter_point(state.seats[unsigned(seat)].player.quad(0x90),state.seats[unsigned(seat)].player.quad(0x98));
    }
    void aim_lock_clear()override{state.locked_aim_seat=-1;}
    void seat_players(std::array<ObjectRecord<240>,3>& out,unsigned& count)const override{
        count=0;
        for(unsigned i=0;i<state.config.count;++i){
            const auto& seat=state.seats[i];
            if(!seat.operable())continue;
            out[count++]=(in_player_&&i==active_)?game_.player:seat.player;
        }
    }
    bool team_bombing()const override{
        for(unsigned i=0;i<state.config.count;++i){
            const auto& seat=state.seats[i];
            if(!seat.operable())continue;
            const auto bomb_timer=(in_player_&&i==active_)?game_.player.word(0x2c):seat.player.word(0x2c);
            if(bomb_timer!=0)return true;
        }
        return false;
    }
    bool team_power_below_cap()const override{
        for(unsigned i=0;i<state.config.count;++i){
            const auto& seat=state.seats[i];
            if(!seat.operable())continue;
            const auto power=(in_player_&&i==active_)?game_.player.word(8):seat.player.word(8);
            if(item_pickup_detail::signed_word(power)<static_cast<std::int64_t>(rules::PowerCap))return true;
        }
        return false;
    }
    unsigned player_count()const override{return state.config.count;}
private:
    void move_player(){
        const auto old_x=memory_.quad(0xa8cdf8),old_y=memory_.quad(0xa8ce00);
        const auto outcome=update_replay_gameplay_movement(memory_,context_.physical,false,rules::PrecisionBits);
        const auto& input=motion_inputs_[active_];auto& touch=touch_[active_];
        if(input.analogMode==Netplay::AnalogMode::None)return;
        const auto real=[](std::uint64_t bits){double value;std::memcpy(&value,&bits,8);return value;};
        const double ox=real(old_x),oy=real(old_y),x=real(memory_.quad(0xa8cdf8)),y=real(memory_.quad(0xa8ce00));
        if(outcome.dead_return||oy>432||y>432){touch.Set(0,0);return;}
        const double speed=real(memory_.quad(outcome.input.slow&&!(outcome.input.slow>>31)?0xa8ce28:0xa8ce18));
        if(touch.active)touch.Set(float(std::clamp(ox+double(touch.x),8.,376.)-ox),float(std::clamp(oy+double(touch.y),16.,432.)-oy));
        double dx=touch.x,dy=touch.y;
        if(input.analogMode==Netplay::AnalogMode::Joystick){const auto length=std::hypot(input.x,input.y);const auto scale=length>.12?speed*std::min(1.,double(length))/length:0.;dx=input.x*scale;dy=input.y*scale;}
        dx+=x-ox;dy+=y-oy;const auto length=std::hypot(dx,dy);
        if(!input.unlimited&&length>speed){dx*=speed/length;dy*=speed/length;}
        const auto store=[](double value){return binary_float::to_binary64(binary_float::rounded(binary_float::binary64(options_detail::bits(value)),0,rules::PrecisionBits));};
        const auto nx=store(std::clamp(ox+dx,8.,376.)),ny=store(std::clamp(oy+dy,16.,432.));
        memory_.quad(0xa8cdf8,nx);memory_.quad(0xa8ce00,ny);
        const double mx=real(nx)-ox,my=real(ny)-oy,ax=std::abs(mx),ay=std::abs(my);
        if(std::hypot(ax,ay)>0.05){
            constexpr double kTan22_5=0.41421356237309505;
            const auto set_dir=[&](unsigned slot,unsigned opp_slot,bool active){
                if(!active)return;
                const auto b=game_.savedata.bindings[slot],opp=game_.savedata.bindings[opp_slot];
                if(b<16u&&(opp>=16u||memory_.word(0xa72208u+opp*4u)==0u)){
                    const auto addr=0xa72208u+b*4u;
                    if(memory_.word(addr)==0u)memory_.word(addr,1u);
                }
            };
            if(ax>ay*kTan22_5){set_dir(0,1,mx<0.0);set_dir(1,0,mx>0.0);}
            if(ay>ax*kTan22_5){set_dir(3,2,my>0.0);}
        }
        memory_.reconcile();
        if(touch.active){
            touch.Consume(float(real(nx)-x),float(real(ny)-y));
            const double rx=real(nx),ry=real(ny);
            touch.Set(float(std::clamp(rx+double(touch.x),8.,376.)-rx),float(std::clamp(ry+double(touch.y),16.,432.)-ry));
        }
    }
    static unsigned graze_oxygen_threshold(unsigned difficulty,unsigned count){
        constexpr std::array<unsigned,6> base{{6,8,10,12,10,12}};
        const unsigned denom=base[difficulty<base.size()?difficulty:3];
        const unsigned idx=(count>=1&&count<=rules::GrazeOxygenNumerators.size())?count-1:0;
        return (denom*rules::GrazeOxygenNumerators[idx])/rules::GrazeOxygenDenominator;
    }
    void reset_character_player(unsigned index){
        auto& seat=state.seats[index];auto& player=seat.player;
        reset_player_bomb_speed(player,seat.character(),options_detail::bits(1),rules::PrecisionBits);
        player.quad(0xd0,options_detail::bits(seat.character()==1?96:48));
        player.quad(0xd8,game_start_entry_detail::constant(seat.character()==0?0x6d1960:0x6d1900));
        player.quad(0x90,options_detail::bits(192+40*(double(index)-double(state.config.count-1)/2)));
        player.word(0xe0,graze_oxygen_threshold(state.config.difficulty,state.config.count));
        if(state.config.challenge)player.word(0x18,0);
        reset_player_options(seat.options,player,{seat.character(),seat.weapon()},0,2);
        const auto name=game_start_entry_detail::name(seat.character()*10+seat.weapon());
        std::copy(name.begin(),name.end(),player.data.begin()+0x40);player.data.at(0x40+name.size())=0;
        load(index);
        const auto selector=seat.character()*10+seat.weapon();
        if(selector==20){memory_.quad(0xa75100,0);memory_.quad(0xa75108,game_start_entry_detail::constant(0x6d1b60));memory_.quad(0xa75110,0);}
        if(selector==22)for(const auto& p:std::array<std::array<unsigned,2>,8>{{{{0xa74f88,0x6d1e48}},{{0xa751b8,0x6d1d18}},{{0xa753e8,0x6d1878}},{{0xa75618,0x6d1a90}},{{0xa74f98,0x6d1a18}},{{0xa751c8,0x6d1918}},{{0xa753f8,0x6d1968}},{{0xa75628,0x6d1a08}}}})memory_.quad(p[0],game_start_entry_detail::constant(p[1]));
        capture();
    }
    void collide(unsigned index,const std::function<void()>& run){
        for(unsigned j=0;j<3000;++j){auto& bullet=game_.projectiles.bullets[j];bullet.word(0x14,graze_timers_[index][j]);if(bullet.word(4)==34)bullet.word(0x9c,graze_once_[index][j]);}
        const auto before=game_.player.word(0xa8);run();state.team.graze+=game_.player.word(0xa8)-before;
        if(static_cast<std::int32_t>(game_.player.word(0x14))<0&&!state.seats[index].ghost){
            context_.death_services.exhausted(game_.player);
            if(static_cast<std::int32_t>(game_.player.word(0x1c))<0)game_.player.word(0x1c,game_.player.word(0x1c)+rules::OxygenThreshold);
            memory_.word(0xa78e2c,0);memory_.word(0xa87f48,0);memory_.word(0xa87f50,0);
            context_.collision.scene_a78e2c=context_.collision.scene_step_a87f48=context_.collision.scene_choice_a87f50=0;
        }
        for(unsigned j=0;j<3000;++j){const auto& bullet=game_.projectiles.bullets[j];graze_timers_[index][j]=bullet.word(0x14);if(bullet.word(4)==34)graze_once_[index][j]=bullet.word(0x9c);}
    }
public:
    struct Snapshot {
        GameStartEntryMemory::Image memory;
        CooperativeState state;
        std::vector<std::uint8_t> objects;
        unsigned active=0,last_stage=0;
        bool in_player=false;
        decltype(motion_inputs_) motion_inputs;
        decltype(touch_) touch;
        bool motion_seen=false;
        decltype(counters_) counters;
        decltype(combined_) combined;
        decltype(graze_timers_) graze_timers,graze_once;
        decltype(births_) births;
        decltype(damage_remainders_) damage_remainders,damage_ids;
    };
    template<class F>void snapshot_objects(F visit){
        // 所有原生固定对象与上下文均保存，动态栈和资源块由原址内存映像保存。
        visit(game_.player);visit(game_.enemies);visit(game_.projectiles);visit(game_.items);visit(game_.effects);visit(game_.shake);
        visit(game_.options);visit(game_.options_context);visit(game_.shots);visit(game_.bombs);visit(game_.fire);
        visit(game_.dialogue);visit(game_.dialogue_context);visit(game_.lifecycle);visit(game_.patterns);visit(game_.death);
        visit(game_.stage_patterns);visit(game_.extended_patterns);visit(game_.stage4_patterns);visit(game_.boss_allocation);
        visit(game_.boss_phase);visit(game_.boss_presentation);visit(game_.boss_stage);visit(game_.protection);visit(game_.runtime);
        visit(game_.music);visit(game_.title);visit(game_.resources);visit(game_.meshes);visit(game_.savedata);visit(game_.random);
        visit(game_.menu);visit(game_.gameplay);visit(game_.pause);visit(game_.bomb_context);visit(game_.gaps);visit(game_.scene);
        visit(game_.collision);visit(game_.ending);visit(game_.bootstrap);visit(game_.pause_context);visit(game_.startup);visit(game_.hud);visit(game_.ex_vectors);
        visit(game_.frame.registers);visit(context_.timeline);visit(context_.hit);visit(context_.presentation);visit(context_.hud_outcome);
    }
    Snapshot snapshot(){
        Snapshot out;out.memory=memory_.image();out.state=state;out.active=active_;out.last_stage=last_stage_;out.in_player=in_player_;
        out.counters=counters_;out.combined=combined_;out.graze_timers=graze_timers_;out.graze_once=graze_once_;out.births=births_;out.damage_remainders=damage_remainders_;out.damage_ids=damage_ids_;
        out.motion_inputs=motion_inputs_;out.touch=touch_;out.motion_seen=motion_seen_;
        snapshot_objects([&](auto& object){using T=std::decay_t<decltype(object)>;static_assert(std::is_trivially_copyable_v<T>);const auto* p=reinterpret_cast<const std::uint8_t*>(&object);out.objects.insert(out.objects.end(),p,p+sizeof(T));});
        return out;
    }
    void restore(const Snapshot& saved){
        std::size_t required=0;snapshot_objects([&](auto& object){required+=sizeof(object);});if(required!=saved.objects.size())THKKD_THROW((std::invalid_argument("快照对象布局无效")));
        memory_.restore(saved.memory);std::size_t offset=0;snapshot_objects([&](auto& object){std::memcpy(&object,saved.objects.data()+offset,sizeof(object));offset+=sizeof(object);});
        state=saved.state;active_=saved.active;last_stage_=saved.last_stage;in_player_=saved.in_player;counters_=saved.counters;combined_=saved.combined;
        graze_timers_=saved.graze_timers;graze_once_=saved.graze_once;births_=saved.births;damage_remainders_=saved.damage_remainders;damage_ids_=saved.damage_ids;
        motion_inputs_=saved.motion_inputs;touch_=saved.touch;motion_seen_=saved.motion_seen;
        memory_.reconcile();
    }
    std::vector<std::uint8_t> state_bytes(){
        auto image=memory_.image();auto bytes=std::move(image.bytes);
        const auto word=[&](std::uint64_t value){for(unsigned i=0;i<8;++i)bytes.push_back(std::uint8_t(value>>(8*i)));};
        const auto raw=[&](const auto& value){const auto* p=reinterpret_cast<const std::uint8_t*>(&value);bytes.insert(bytes.end(),p,p+sizeof(value));};
        for(auto r:image.regions){word(r[0]);word(r[1]);}
        word(state.config.count);word(state.config.host);word(state.config.difficulty);word(state.config.stage);word(state.config.seed);word(state.config.challenge);
        for(auto selection:state.config.selections)word(selection);word(state.frame);word(state.wipe_frames);
        word(state.team.score);word(state.team.oxygen);word(state.team.hydrogen);word(state.team.graze);
        for(const auto& s:state.seats){raw(s.player);raw(s.options);raw(s.shots);raw(s.bombs);word(s.selection);word(s.held);word(s.pressed);word(s.life_taps);word(s.power_taps);word(s.power_gap);word(s.pending_lives);word(s.pending_bombs);word(s.misses);word(s.ghost_random);word(s.ghost_clock);word(std::uint32_t(s.ghost_dx));word(std::uint32_t(s.ghost_dy));word(s.ghost);word(s.life_latched);}
        for(auto r:state.item_routes){word(r.generation);word(std::uint32_t(r.owner));word(unsigned(r.gift));}
        raw(counters_);raw(combined_);raw(graze_timers_);raw(graze_once_);raw(births_);raw(damage_remainders_);raw(damage_ids_);
        raw(game_.projectiles.generations);raw(game_.enemies.generations);raw(game_.items.generations);raw(game_.frame.registers);
        word(active_);word(last_stage_);word(in_player_);word(std::uint32_t(state.locked_aim_seat));word(game_.fire.replay_variant);word(game_.boss_phase.replay_variant);word(game_.dialogue_context.replay_variant);
        // 纯按键状态沿用既有摘要布局；实际使用坐标后追加完整的可恢复输入状态。
        if(motion_seen_){word(0x3154504d);for(unsigned i=0;i<3;++i){std::array<std::uint32_t,3> packed;pack_input(motion_inputs_[i],packed.data());raw(packed);raw(touch_[i].x);raw(touch_[i].y);word(touch_[i].active);}}
        return bytes;
    }
    CooperativeState state;
    ~World()override{if(ambient_hooks()==this)ambient_hooks()=nullptr;}
    World(GameState& game,CombinedGameHost& host,SessionOptions config):game_(game),host_(host),context_(host.gameplay_context()),memory_(host.memory()),state(config){
        memory_.reconcile();state.team.capture(game_.player);last_stage_=game_.lifecycle.stage;
        for(unsigned i=0;i<config.count;++i){state.seats[i].player=game_.player;state.seats[i].options=game_.options;}
        for(unsigned i=0;i<config.count;++i)reset_character_player(i);
        restore_host();context_.multiplayer=this;
        context_.platform.input_override=[this](unsigned binding){return binding<16?(in_player_?counters_[active_][binding]:combined_[binding]):0u;};
        context_.move_player=[this]{move_player();};
        context_.death_services.deathbomb_multiplier=rules::DeathbombMultiplier;
        context_.death_services.multiplayer_bubble_grow_on_miss=true;
        context_.death_services.on_death=[this](ObjectRecord<240>& player){++state.seats[active_].misses;if(state.config.challenge)player.word(0x14,1);};
        context_.death_services.on_exhausted=[this](ObjectRecord<240>& player){auto& seat=state.seats[active_];seat.ghost=true;player.word(0,1);player.word(4,0);player.word(0x2c,0);game_.shots={};game_.bombs={};game_.options={};return true;};
        context_.enemy_services.scale_damage=[this](unsigned slot,unsigned amount){
            const auto& enemy=game_.enemies.enemies.at(slot);if(enemy.word(4)<10||enemy.word(4)>99)return amount;
            if(damage_ids_[slot]!=game_.enemies.generations[slot]){damage_ids_[slot]=game_.enemies.generations[slot];damage_remainders_[slot]=0;}
            return state.scale_damage(amount,damage_remainders_[slot]);
        };
        context_.enemy_services.branch_scope=[this](const std::function<void()>& run){character(state.config.host);
#ifdef __EXCEPTIONS
        try{run();memory_.reconcile();}catch(...){character(active_);throw;}
#else
        run();memory_.reconcile();
#endif
        character(active_);};
    }
    void inputs(const std::array<unsigned,3>& buttons){
        std::array<InputFrame,3> values;for(unsigned i=0;i<3;++i)values[i].buttons=buttons[i];inputs(values);
    }
    void inputs(const std::array<InputFrame,3>& values){
        motion_inputs_=values;
        std::array<bool,16> held{},pressed{};
        constexpr std::array<unsigned,9> actions{{Left,Right,Up,Down,Fire|Confirm,Bomb,Focus,Pause,0}};
        for(unsigned i=0;i<state.config.count;++i){const auto& value=values[i];if(!valid_input(value))THKKD_THROW((std::invalid_argument("席位输入无效")));auto& seat=state.seats[i];seat.input(value.buttons);touch_[i].Apply(value);
            motion_seen_=motion_seen_||value.analogMode!=Netplay::AnalogMode::None||value.touchUsed||value.touchBomb;
            if(seat.ghost||seat.player.word(0)==1||memory_.word(0xa78e2c)!=0)touch_[i].Set(0,0);
            for(unsigned k=0;k<actions.size();++k){const auto binding=game_.savedata.bindings[k];if(binding>=16)THKKD_THROW((std::runtime_error("Invalid multiplayer input binding")));
                const bool down=(value.buttons&actions[k])&&!(k==5&&state.config.challenge);counters_[i][binding]=down?counters_[i][binding]+1:0;held[binding]=held[binding]||down;pressed[binding]=pressed[binding]||(down&&(seat.pressed&actions[k]));
            }
        }
        for(unsigned b=0;b<16;++b)combined_[b]=pressed[b]?1:held[b]?combined_[b]+1:0;
    }
    void reinitialize(){
        memory_.reconcile();const auto config=state.config;std::array<unsigned,3> held{};for(unsigned i=0;i<config.count;++i)held[i]=state.seats[i].held;
        state=CooperativeState(config);state.team.capture(game_.player);last_stage_=game_.lifecycle.stage;active_=config.host;in_player_=false;
        motion_inputs_={};touch_={};motion_seen_=false;
        graze_timers_={};graze_once_={};births_={};damage_remainders_={};damage_ids_={};game_.items.generations={};game_.enemies.generations={};game_.projectiles.generations={};
        const auto player=game_.player;const auto options=game_.options;
        for(unsigned i=0;i<config.count;++i){state.seats[i].player=player;state.seats[i].options=options;state.seats[i].held=held[i];}
        for(unsigned i=0;i<config.count;++i)reset_character_player(i);
        restore_host();memory_.word(0xa74c08,config.seed);
    }
    bool operable()const override{return state.seats[active_].operable();}
    void begin()override{
        ambient_hooks()=this;
        capture();
        if(last_stage_!=game_.lifecycle.stage){state.stage_clear();last_stage_=game_.lifecycle.stage;}
        state.drift_ghosts();state.transfers(game_.items);restore_host();
    }
    void players(PlayerPhase phase,const std::function<void()>& body)override{
        capture();
        if(phase==PlayerPhase::Collision)for(unsigned j=0;j<3000;++j)if(births_[j]!=game_.projectiles.generations[j]){births_[j]=game_.projectiles.generations[j];for(unsigned i=0;i<state.config.count;++i)graze_timers_[i][j]=graze_once_[i][j]=0;}
        if(phase==PlayerPhase::Pickup){
            ItemPickupContext pickup{0,0,game_.patterns.integers[1],game_.patterns.integers[3],game_.projectiles.secondary[0].quad(0x28)};
            state.collect(game_.items,pickup,game_.projectiles.sound_triggers,context_.pickup_services);
            game_.patterns.integers[1]=pickup.pattern_integer_1;game_.patterns.integers[3]=pickup.pattern_integer_3;memory_.quad(0xa8ce88,pickup.secondary_first_field_28);restore_host();return;
        }
        if(phase==PlayerPhase::ItemMotion){
            ItemPool isolated;
            for(unsigned index=0;index<game_.items.items.size();++index){auto& item=game_.items.items[index];if(item.word(0)==0)continue;const auto owner=state.motion_recipient(game_.items,index);if(owner<0){item_motion_detail::free_motion(item,rules::PrecisionBits);continue;}
                in_player_=true;load(unsigned(owner));isolated.items[0]=item;update_item_motion(isolated,game_.player,{game_.savedata.bindings[6]},context_.item_input,context_.math,RandomPrecision(rules::PrecisionBits));item=isolated.items[0];
            }restore_host();return;
        }
        std::optional<CollisionBatch> collisions;if(phase==PlayerPhase::Collision)collisions.emplace(game_.projectiles);
        for(unsigned i=0;i<state.config.count;++i){if(!state.seats[i].operable())continue;in_player_=true;load(i);
            if(collisions)collisions->player([&]{collide(i,body);});else body();capture();
        }
        if(collisions){collisions->finish();for(unsigned j=0;j<3000;++j){auto& b=game_.projectiles.bullets[j];b.word(0x14,graze_timers_[state.config.host][j]);if(b.word(4)==34)b.word(0x9c,graze_once_[state.config.host][j]);}}
        if(phase==PlayerPhase::Update){unsigned shield=0;for(unsigned i=0;i<state.config.count;++i)if(state.seats[i].player.word(0x2c))shield=std::max(shield,state.seats[i].player.word(0x28));
            if(shield)for(unsigned i=0;i<state.config.count;++i)if(state.seats[i].operable())state.seats[i].player.word(0x28,std::max(shield,state.seats[i].player.word(0x28)));
        }
        restore_host();
    }
    void finish()override{capture();++state.frame;if(state.update_wipe()){memory_.word(0xa78e2c,2);memory_.word(0xa87f48,0);memory_.word(0xa87f50,0);}restore_host();}
};
}
