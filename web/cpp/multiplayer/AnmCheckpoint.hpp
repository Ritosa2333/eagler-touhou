#pragma once
#include "../game/AnmVm.hpp"
#include "../game/BitScan.hpp"
#include <cstddef>
#include <cstring>
#include <type_traits>

namespace th17::multiplayer {
class AnmCheckpoint {
    enum class GeometryKind { Empty, Trail, Other };
    struct TrailImage {
        AnmTrail data;
        u32 allocation_bytes;
    };
    // Curves are trivially copyable but have different sizes. The channel
    // order here matches the update mask in AnmInterpolators.
    using Curves=AnmInterpolators;
    static_assert(std::is_trivially_copyable_v<Curves> && std::is_standard_layout_v<Curves>);
    struct CurvePart {size_t offset,size;};
    static constexpr std::array<CurvePart,Curves::ChannelCount> curve_parts{{
        {offsetof(Curves,position),sizeof(Curves::position)},
        {offsetof(Curves,color),sizeof(Curves::color)},
        {offsetof(Curves,alpha),sizeof(Curves::alpha)},
        {offsetof(Curves,scale),sizeof(Curves::scale)},
        {offsetof(Curves,secondary_scale),sizeof(Curves::secondary_scale)},
        {offsetof(Curves,uv_scale),sizeof(Curves::uv_scale)},
        {offsetof(Curves,rotation),sizeof(Curves::rotation)},
        {offsetof(Curves,angle),sizeof(Curves::angle)},
        {offsetof(Curves,secondary_color),sizeof(Curves::secondary_color)},
        {offsetof(Curves,secondary_alpha),sizeof(Curves::secondary_alpha)},
        {offsetof(Curves,uv_x),sizeof(Curves::uv_x)},
        {offsetof(Curves,uv_y),sizeof(Curves::uv_y)},
    }};
    static constexpr u16 valid_mask=1u<<Curves::ChannelCount;
    static_assert(Curves::ChannelCount<16);
    AnmVmState state;
    size_t curve_offset;
    u16 curve_channels,curve_state;
    size_t geometry_index=0;
    GeometryKind geometry_kind=GeometryKind::Empty;
    static bool simple_geometry(const AnmGeometry& value)noexcept{
        return value.screen_vertices.empty()&&value.world_vertices.empty()&&!value.distortion&&
            !value.gather&&!value.overlay;
    }
public:
    struct Storage {
        std::vector<std::byte> curves;
        std::vector<TrailImage> trails;
        std::vector<AnmGeometry> other_geometry;

        size_t capacity_bytes()const noexcept{
            return curves.capacity()+trails.capacity()*sizeof(TrailImage)+
                other_geometry.capacity()*sizeof(AnmGeometry);
        }
        void clear(){
            curves.clear();trails.clear();other_geometry.clear();
        }
    };
    AnmCheckpoint(const AnmVm& vm,Storage& storage):state(vm),
        curve_offset(storage.curves.size()),curve_channels(u16(vm.interpolators.written_mask)),
        curve_state(u16(vm.interpolators.active_mask|(vm.interpolators.mask_valid?valid_mask:0))){
        // Keep exact state for every channel a script has written, including
        // expired timers. Unwritten channels always have their default value.
        const auto* curves=reinterpret_cast<const std::byte*>(&vm.interpolators);
        for(u32 bits=curve_channels;bits;bits&=bits-1){
            const auto part=curve_parts[trailing_zero_bits(bits)];
            const auto* begin=curves+part.offset;
            storage.curves.insert(storage.curves.end(),begin,begin+part.size);
        }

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
    }
    void restore(AnmVm& vm,const Storage& storage)const{
        static_cast<AnmVmState&>(vm)=state;

        static constexpr Curves defaults{};
        const auto* initial=reinterpret_cast<const std::byte*>(&defaults);
        auto& curves=vm.interpolators;
        auto* target=reinterpret_cast<std::byte*>(&curves);
        size_t offset=curve_offset;
        for(u32 bits=curve_channels|curves.written_mask;bits;bits&=bits-1){
            const u32 channel=trailing_zero_bits(bits);
            const auto part=curve_parts[channel];
            if(curve_channels&(1u<<channel)){
                std::memcpy(target+part.offset,storage.curves.data()+offset,part.size);
                offset+=part.size;
            }else{
                std::memcpy(target+part.offset,initial+part.offset,part.size);
            }
        }
        curves.written_mask=curve_channels;
        curves.active_mask=curve_state&(valid_mask-1);
        curves.mask_valid=curve_state&valid_mask;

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
    }
};
}
