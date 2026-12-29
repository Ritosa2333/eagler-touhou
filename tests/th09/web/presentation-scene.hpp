// Included in the development translation unit only. Keep scene state next
// to the simulation checkpoint so a rollback also restores pending releases.
u32 rollback_test_limit=Netplay::INVALID_FRAME;
double probe_tick_cost[2]{}; // Update/UI and semantic Draw; diagnostic only.
bool probe_full_sprite_geometry=false;
std::array<u8,80> probe_charge_reference_bytes;
bool probe_charge_reference=false;
std::array<u32,2> probe_stop_boundary_waits{};
u32 loop_fallback_callbacks=0;
u32 loop_budget_yields=0;

struct StressScene {
    bool c2_stress=false;
    bool c2_stress_movement=false;
    i32 c2_stress_stage=-1;
    u32 c2_stress_frames=0;
    std::array<float,2> c2_stress_release{};
    std::array<bool,2> c2_stress_pending{};
    std::array<u32,2> c2_stress_casts{};
    std::array<u32,2> c2_stress_last_cast{},c2_stress_max_interval{};

    template<class Archive> void checkpoint(Archive& out){
        out.Fields(c2_stress,c2_stress_movement,c2_stress_stage,c2_stress_frames,c2_stress_release,c2_stress_pending,c2_stress_casts,c2_stress_last_cast,c2_stress_max_interval);
    }
    template<class Host> void prepare(Host& host, u16& left, u16& right, u16& keys){
        if(!c2_stress)return;
        auto& state=host.state;
        auto* world=host.world;
        auto& session=host.session;
        state.rank=world->rules.progress.maximum_rank;
        for(u32 side=0;side<2;++side){
            if((c2_stress_frames+side*60)%120==119)c2_stress_pending[side]=true;
            const bool release=c2_stress_pending[side];
            auto& player=*world->battle->fields[side].player;
            player.life.input_controller=0;
            player.control.player_state=3;player.control.protection.reset(120);
            player.control.available=400;
            player.control.charge=release?200.f:std::min(player.control.charge,299.f-player.resource.charge_speed);
            // The fixture owns charging in both native and local-priority
            // modes. Otherwise the accepted owner's shadow overwrites the
            // forced C2 charge and eventually releases a different level.
            if(session->charge_frames[side].owner)
                session->charge_frames[side].owner->accept(player.control);
            if(release)c2_stress_release[side]=player.control.charge;
            world->configuration.controllers[side]=0;
        }
        left=(c2_stress_movement?(left&~1u):0u)|(c2_stress_pending[0]?0u:1u);
        right=(c2_stress_movement?(right&~1u):0u)|(c2_stress_pending[1]?0u:1u);keys=left|right;
        ++c2_stress_frames;
    }
    template<class Host> bool observe(Host& host){
        auto* world=host.world;
        auto& error=host.error;
        if(c2_stress)for(u32 side=0;side<2;++side){
            const auto& control=world->battle->fields[side].player->control;
            if(c2_stress_pending[side]&&control.charge==0&&
               (control.protection.current==64||control.protection.current==128)){
                error="C2 fixture released a different attack level";return false;
            }
            // release() gives C2 48 protection ticks, C3 64 and C4 128.
            // Charge reaching zero alone can also mean a deferred/no-op sample.
            if(c2_stress_pending[side]&&control.charge==0&&control.protection.current==48){
                if(c2_stress_casts[side])c2_stress_max_interval[side]=std::max(c2_stress_max_interval[side],c2_stress_frames-c2_stress_last_cast[side]);
                c2_stress_last_cast[side]=c2_stress_frames;
                c2_stress_pending[side]=false;++c2_stress_casts[side];
            }
        }
        return true;
    }
};
