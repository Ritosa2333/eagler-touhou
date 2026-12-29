#pragma once

namespace Netplay {

struct RoomCapabilities {
    bool nativeUdp = false;
    bool manualRouteConfirmation = false;
    // Some ordered protocols use one reliable channel named <tag>-input
    // for both commands and frames. The usual split transport is unchanged.
    bool singleOrderedChannel = false;
    // The running room offers local wait/exit controls for input outages.
    bool waitOnInputLoss = false;

    static constexpr RoomCapabilities InteractiveRtc(bool manualConfirmation = false) {
        RoomCapabilities room;
        room.manualRouteConfirmation = manualConfirmation;
        room.waitOnInputLoss = true;
        return room;
    }

    static constexpr RoomCapabilities InteractiveUdp(bool manualConfirmation) {
        auto room = InteractiveRtc(manualConfirmation);
        room.nativeUdp = true;
        return room;
    }
};

struct TransportProfile {
    const char *tag;
    const char *nativeTag;
    const char *replayPrefix;
    RoomCapabilities room;
};

} // namespace Netplay
