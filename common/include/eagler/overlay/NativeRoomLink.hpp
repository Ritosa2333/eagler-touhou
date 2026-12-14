#pragma once

#include <eagler/netplay/NativeRoomTransport.hpp>
#include <eagler/overlay/ConnectionStatus.hpp>
#include <array>

namespace eagler::overlay {

// One history per live link. Changes of route or route revision start a new window.
class NativeRoomLink {
public:
    PeerHudStatus Observe(const Netplay::NativeRoomTransport::Link& link);

private:
    using Route = Netplay::NativeRoomTransport::Route;
    Route route_ = Route::Connecting;
    std::uint64_t revision_ = 0;
    std::array<unsigned,20> rtts_{};
    std::size_t count_ = 0, slot_ = 0;
};
}
