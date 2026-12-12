#pragma once

namespace Netplay {

struct RoomCapabilities {
    bool nativeUdp = false;
    bool manualRouteConfirmation = false;
};

struct TransportProfile {
    const char *tag;
    const char *nativeTag;
    const char *replayPrefix;
    RoomCapabilities room;
};

} // namespace Netplay
