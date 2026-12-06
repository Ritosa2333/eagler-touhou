#pragma once
#include <algorithm>
#include <memory>
#include <memory_resource>
#include <array>
#include <cstddef>
#include <new>
#include <tuple>
#include <utility>
#include <vector>
#if TH17_ROOM_BENCHMARK
#include <cstdint>
#endif

namespace th17::multiplayer {
// Values are copied by type. Owners must keep reference targets alive until
// the image is discarded, and restore owning containers before their graphs.
class FrameImage {
    struct Step {
        virtual ~Step()=default;
        virtual bool restore()=0;
    };
    template<class F> struct Action final:Step {
        F action;
        explicit Action(F&& value):action(std::move(value)){}
        bool restore()override{return action();}
    };
    template<class... T> struct Values final:Step {
        std::tuple<T&...> targets;
        std::tuple<T...> data;
        explicit Values(T&... values):targets(values...),data(values...){}
        bool restore()override{targets=data;return true;}
    };
    struct Reusable {
        const void* type;
        explicit Reusable(const void* key):type(key){}
        virtual ~Reusable()=default;
        virtual void reset()=0;
    };
    template<class T> struct Storage final:Reusable {
        inline static const char key=0;
        T data;
        Storage():Reusable(&key){}
        void reset()override{data.reset();}
    };
public:
    class BufferPool {
        friend class FrameImage;
        std::vector<std::unique_ptr<Reusable>> available;
        auto find(const void* key){
            return std::find_if(available.begin(),available.end(),[key](const auto& buffer){return buffer->type==key;});
        }
    };
private:
    BufferPool local_pool;
    BufferPool* shared_pool=nullptr;
    std::vector<std::unique_ptr<Reusable>> buffers;
    // Most saves are small typed steps whose lifetime is the entire image.
    // Place them together and keep heap spill storage available for an image
    // with many enemies or projectiles without moving any stored step.
    static constexpr size_t step_storage_bytes=16*1024;
    alignas(std::max_align_t) std::array<std::byte,step_storage_bytes> step_bytes;
    std::pmr::monotonic_buffer_resource step_memory{step_bytes.data(),step_bytes.size()};
    std::vector<Step*> steps;

    template<class T,class... Args> void store_step(Args&&... args){
        // Reserve the pointer slot first. Once the typed step is live,
        // publishing its address must not need another allocation.
        if(steps.size()==steps.capacity())steps.reserve(steps.size()*2+8);
        void* slot=step_memory.allocate(sizeof(T),alignof(T));
        steps.push_back(new (slot) T(std::forward<Args>(args)...));
    }
    void release_steps(){
        // Steps own script leases and saved values. Destroy them before
        // clearing the arena or making the image's reusable buffers visible.
        for(auto* step:steps)std::destroy_at(step);
        steps.clear();
        step_memory.release();
    }
    BufferPool& pool(){return shared_pool?*shared_pool:local_pool;}
public:
    ~FrameImage(){release_steps();}
#if TH17_ROOM_BENCHMARK
    enum Payload { BulletState, BulletVisual, ItemVisual, IdleItemVisual, Animation, PayloadCount };
    std::array<std::uint32_t,PayloadCount> payload{};
    std::uint32_t unused_capacity=0;
    bool empty()const noexcept{return steps.empty();}
#endif
    // Bind before the first capture. The room's pool outlives its history.
    void use_buffer_pool(BufferPool& value){shared_pool=&value;}
    // A released image lends its buffers to the next capture. Live snapshots
    // still own their storage independently and can be restored in any order.
    template<class T> T& reuse(){
        auto& cache=pool();
        auto found=cache.find(&Storage<T>::key);
        if(found!=cache.available.end()){
            buffers.push_back(std::move(*found));
            cache.available.erase(found);
        }else{
            buffers.push_back(std::make_unique<Storage<T>>());
        }
        return static_cast<Storage<T>&>(*buffers.back()).data;
    }
    template<class F> void restore_with(F action){store_step<Action<F>>(std::move(action));}
    template<class... T> void save(T&... values){
        // Construct the snapshot in its final storage. Moving a closure that
        // contains inline projectile pools copies those entire arrays again.
        store_step<Values<T...>>(values...);
    }
    bool restore()const{
        for(const auto& step:steps)if(!step->restore())return false;
        return true;
    }
    void clear(){
        release_steps();
        if(!buffers.empty()){
            auto& cache=pool();
            for(auto& buffer:buffers){
                buffer->reset();
                auto found=cache.find(buffer->type);
                if(found==cache.available.end())cache.available.push_back(std::move(buffer));
                else *found=std::move(buffer);
            }
            buffers.clear();
        }
#if TH17_ROOM_BENCHMARK
        payload.fill(0);unused_capacity=0;
#endif
    }
};
}
