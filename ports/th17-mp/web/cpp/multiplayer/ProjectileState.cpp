#include "FrameImage.hpp"
#include "../game/BulletManager.hpp"
#include "../game/EnemyManager.hpp"

namespace th17 {
namespace {
// MSVC has no __builtin_popcount, and POPCNT is not a baseline x64 instruction.
u32 population_count(u32 word) noexcept {
#ifdef _MSC_VER
    word-=(word>>1)&0x55555555u;
    word=(word&0x33333333u)+((word>>2)&0x33333333u);
    word=(word+(word>>4))&0x0f0f0f0fu;
    return (word*0x01010101u)>>24;
#else
    return u32(__builtin_popcount(word));
#endif
}
}
struct BulletManager::FreeImage {
    struct Entry {u16 index;std::shared_ptr<const BulletState> state;};
    std::vector<Entry> recycled;
    u32 pristine_head=none;
};

void BulletManager::save_rollback(multiplayer::FrameImage& image){
    image.save(free_head,active_head,occupied,context,minimum_distance_squared,world_paused,
        cancellation_rewards,graze_history,error,visible_count);
    static_assert(capacity <= UINT16_MAX);
    struct Active {
        u16 index;
        BulletState state;
        Active(u16 i,const BulletState& value):index(i),state(value){}
    };
    struct Snapshot {
        std::vector<Active> active;
        decltype(BulletManager::draw_groups) draw_groups;
        void reset(){
            // A dense story pattern can keep over 700 bullets alive. Keep one
            // spare at that size so clearing an image does not force another
            // large allocation during the next repair.
            constexpr size_t maximum_cached_bytes=768*1024;
            if(active.capacity()*sizeof(Active)>maximum_cached_bytes){
                *this=Snapshot{};
                return;
            }
            active.clear();
            for(auto& group:draw_groups)group.clear();
        }
    };
    auto& snapshot=image.reuse<Snapshot>();
    auto& active=snapshot.active;
    snapshot.draw_groups=draw_groups;
    size_t active_count=0;
    for(u32 word:occupied)active_count+=population_count(word);
    active.reserve((active_count+31)/32*32);
    for(u32 index=active_head;index!=none;index=slots[index].active_next)
        active.emplace_back(u16(index),slots[index].state);
    if(free_image_dirty){
        // Multiple frames can share an unchanged free list. Keep a spare
        // even between speculative bursts, and fork before changing a list
        // retained by an earlier frame.
        if(!free_image||!free_image.unique())free_image=std::make_shared<FreeImage>();
        auto& saved=*free_image;
        saved.recycled.clear();
        // Allocation removes the head and recycling prepends a used slot.
        // The untouched suffix stays in its original descending order.
        u32 index=free_head;
        for(;index!=none&&!slots[index].pristine;index=slots[index].free_next){
            auto& slot=slots[index];
            if(!slot.inactive_image)slot.inactive_image=std::make_shared<const BulletState>(slot.state);
            saved.recycled.push_back({u16(index),slot.inactive_image});
        }
        saved.pristine_head=index;
        free_image_dirty=false;
    }
#if TH17_ROOM_BENCHMARK
    image.payload[image.BulletState]=u32(active.capacity()*sizeof(Active)+
        free_image->recycled.capacity()*sizeof(FreeImage::Entry));
#endif
    image.restore_with([this,checkpoint=&snapshot,free=free_image]{
        // A clean generation already describes every free slot and link.
        // Older or edited generations restore in place to keep host references stable.
        if(free_image_dirty||free_image!=free){
            const auto pristine_head=free->pristine_head;
            for(u32 index=pristine_head;index!=none&&!slots[index].pristine;--index){
                auto& slot=slots[index];
                slot.active=false;slot.active_next=slot.active_previous=none;
                slot.free_next=index-1;
                slot.state=pristine_state;slot.inactive_image.reset();slot.pristine=true;
            }
            u32 next=pristine_head;
            for(auto cached=free->recycled.rbegin();cached!=free->recycled.rend();++cached){
                auto& slot=slots[cached->index];
                slot.active=false;slot.active_next=slot.active_previous=none;
                slot.free_next=next;
                next=cached->index;
                if(slot.inactive_image!=cached->state)slot.state=*cached->state;
                slot.inactive_image=cached->state;slot.pristine=false;
            }
            free_image=free;free_image_dirty=false;
        }
        u32 previous=none;
        for(const auto& entry:checkpoint->active){
            auto& slot=slots[entry.index];
            slot.state=entry.state;slot.inactive_image.reset();slot.pristine=false;
            slot.active=true;slot.free_next=slot.active_next=none;slot.active_previous=previous;
            if(previous!=none)slots[previous].active_next=entry.index;
            previous=entry.index;
        }
        draw_groups=checkpoint->draw_groups;
        return true;
    });
}

void EnemyManager::save_rollback(multiplayer::FrameImage& image){
    image.save(active,world,timer,next_identifier,rate,background_delta,error);
    for(const auto& enemy:active){
        image.save(enemy->state,enemy->error);
        image.restore_with([enemy,scripts=enemy->scripts.snapshot(),error=enemy->scripts.error]{
            if(!enemy->scripts.restore(scripts))return false;
            enemy->scripts.error=error;
            return true;
        });
    }
}
}
