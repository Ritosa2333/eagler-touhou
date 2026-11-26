#pragma once
#include "../game/AnmVm.hpp"
#include "SnapshotCompare.hpp"
#include <type_traits>

namespace th17::multiplayer {
// Stable curves can survive several frames and slot reuse. Share only exact
// copies, including expired interpolation fields that later scripts can reuse.
class AnmCheckpoint {
    enum class GeometryKind { Empty, Trail, Other };
    struct TrailImage {
        AnmTrail data;
        u32 allocation_bytes;
    };
    AnmVmState state;
    std::shared_ptr<const AnmInterpolators> resting;
    size_t curve_index=0;
    size_t geometry_index=0;
    GeometryKind geometry_kind=GeometryKind::Empty;
    static bool simple_geometry(const AnmGeometry& value)noexcept{
        return value.screen_vertices.empty()&&value.world_vertices.empty()&&!value.distortion&&
            !value.gather&&!value.overlay;
    }
public:
    using Cache=std::weak_ptr<const AnmInterpolators>;
    struct Storage {
        std::vector<AnmInterpolators> changing;
        std::shared_ptr<const AnmInterpolators> last_resting;
        std::vector<TrailImage> trails;
        std::vector<AnmGeometry> other_geometry;

        size_t capacity_bytes()const noexcept{
            return changing.capacity()*sizeof(AnmInterpolators)+trails.capacity()*sizeof(TrailImage)+
                other_geometry.capacity()*sizeof(AnmGeometry);
        }
        void clear(){
            changing.clear();last_resting.reset();trails.clear();other_geometry.clear();
        }
    };
    static bool changing(const AnmVm& vm)noexcept{
        return !vm.interpolators.mask_valid||vm.interpolators.active_mask!=0;
    }
    AnmCheckpoint(const AnmVm& vm,Cache& cache,Storage& storage):state(vm){
        // Empty geometry needs no payload. Independent particle trails fit in
        // one buffer owned by the frame, including during mass cancellation.
        const auto& geometry=vm.geometry;
        const bool simple=simple_geometry(geometry);
        if(simple&&geometry.trail){
            geometry_index=storage.trails.size();
            storage.trails.push_back({*geometry.trail,geometry.allocation_bytes});
            geometry_kind=GeometryKind::Trail;
        }else if(!simple||geometry.allocation_bytes){
            geometry_index=storage.other_geometry.size();
            storage.other_geometry.push_back(geometry);
            geometry_kind=GeometryKind::Other;
        }
        if(changing(vm)){
            curve_index=storage.changing.size();
            storage.changing.push_back(vm.interpolators);
            return;
        }
        static_assert(std::is_trivially_copyable_v<AnmInterpolators>);
        const auto matches=[&](const auto& saved){
            return saved&&snapshot_equal<sizeof(AnmInterpolators)>(saved.get(),&vm.interpolators);
        };
        resting=cache.lock();
        if(!matches(resting)){
            if(!matches(storage.last_resting))
                storage.last_resting=std::shared_ptr<const AnmInterpolators>(new AnmInterpolators(vm.interpolators));
            resting=storage.last_resting;
            cache=resting;
        }
    }
    void restore(AnmVm& vm,Cache& cache,const Storage& storage)const{
        static_cast<AnmVmState&>(vm)=state;
        auto& geometry=vm.geometry;
        switch(geometry_kind){
        case GeometryKind::Empty:
            if(geometry.allocation_bytes||geometry.trail||!simple_geometry(geometry))geometry.clear();
            break;
        case GeometryKind::Trail:{
            const auto& saved=storage.trails[geometry_index];
            if(!simple_geometry(geometry))geometry.clear();
            if(geometry.trail)*geometry.trail=saved.data;
            else geometry.trail=std::make_unique<AnmTrail>(saved.data);
            geometry.allocation_bytes=saved.allocation_bytes;
            break;
        }
        case GeometryKind::Other:
            geometry=storage.other_geometry[geometry_index];
            break;
        }
        vm.interpolators=resting?*resting:storage.changing[curve_index];
        if(resting)cache=resting;
    }
};
}
