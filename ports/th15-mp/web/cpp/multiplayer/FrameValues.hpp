#pragma once
#include "../game/AnmVm.hpp"
#include <tuple>
#include <type_traits>
#include <utility>
namespace th15::multiplayer::frame_values {
template<class... T>auto copy(const std::tuple<T&...>& fields){return std::apply([](const auto&... v){return std::make_tuple(v...);},fields);}
inline void copy_vm(AnmVm& to,const AnmVm& from){
    if(to.error.empty()&&from.error.empty()&&to.geometry.empty()&&from.geometry.empty())static_cast<AnmVmState&>(to)=static_cast<const AnmVmState&>(from);
    else to=from;
}
// Deep overlays construct VMs when copied. A frame copy must not advance the
// live presentation identity allocator.
struct IdentityGuard {u64 value=AnmVm::presentation_counter;~IdentityGuard(){AnmVm::presentation_counter=value;}};
}
