#pragma once
#include "BitScan.hpp"
#include "BulletState.hpp"
#include <memory>
#include <vector>
namespace th17 {
namespace multiplayer { class FrameImage; }
struct BulletManagerHost:BulletSoundHost {virtual ~BulletManagerHost()=default;virtual BulletFrameHost& bullet(u32 slot)=0;virtual void prepare(u32 slot,BulletFrameContext& context)=0;virtual const std::string* failure()const noexcept{return nullptr;}};
class BulletManager final:public BulletEmissionHost {
public:
    static constexpr u32 capacity=2000,none=UINT32_MAX;
private:
    friend class BulletCheckpoint;
    struct Slot {
        BulletState state;
        std::shared_ptr<const BulletState> inactive_image;
        u32 free_next=UINT32_MAX,active_next=UINT32_MAX,active_previous=UINT32_MAX;
        bool active=false,pristine=true;
    };
    std::vector<Slot> slots;u32 free_head=UINT32_MAX,active_head=UINT32_MAX;
    BulletState pristine_state;
    std::array<u32,(capacity+31)/32> occupied{};
    struct FreeImage;
    std::shared_ptr<FreeImage> free_image;
    bool free_image_dirty=true;
    BulletManagerHost& host;
    u32 acquire()noexcept;
public:
    BulletFrameContext context;Rng* random=nullptr;float minimum_distance_squared=0;bool world_paused=false;
    BulletCancellationRewards cancellation_rewards;
    std::array<i32,20> graze_history{};
    std::string error;u32 visible_count=0;std::array<std::vector<u32>,6> draw_groups;
    explicit BulletManager(BulletManagerHost& host);
    void reset();void recycle(u32 slot)noexcept;
    bool emit(const BulletShooter&,float minimum_distance_squared)override;
    bool update();
    BulletState* state(u32 slot)noexcept{
        if(slot>=capacity)return nullptr;
        auto& entry=slots[slot];
        if(!entry.active&&!entry.pristine){entry.inactive_image.reset();free_image_dirty=true;}
        return &entry.state;
    }
    bool active(u32 slot)const noexcept{return slot<capacity&&slots[slot].active;}
    u32 first_active()const noexcept{return active_head;}
    u32 first_free()const noexcept{return free_head;}
    u32 next_active(u32 slot)const noexcept{return slot<capacity?slots[slot].active_next:none;}
    // Rectangle/full-field cancellation uses native storage order, which differs
    // from the update list. Skip empty slots without changing that order.
    u32 next_occupied(u32 start)const noexcept;
    template<class Visit> bool each_occupied(Visit visit){
        for(u32 word=0;word<occupied.size();++word){
            u32 remaining=occupied[word];
            while(remaining){
                const u32 bit=trailing_zero_bits(remaining);
                if(!visit(word*32+bit))return false;
                // A callback may release a slot or allocate a new bullet.
                // Resume at the same storage position as a scalar scan.
                remaining=bit==31?0:occupied[word]&(~u32(0)<<(bit+1));
            }
        }
        return true;
    }
    void save_rollback(multiplayer::FrameImage&);
};
}
