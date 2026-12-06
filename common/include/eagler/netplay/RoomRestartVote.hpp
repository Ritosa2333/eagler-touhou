#pragma once

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#endif

namespace Netplay {
// A managed room handles the restart through its relay. Native and offline
// sessions keep their own pause-menu action.
inline bool RequestRoomRestart() {
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({
        const transport = globalThis.__eaglerPeerTransport;
        if (!transport?.restartVote) return 0;
        if (transport.route === 'spectator') return 1;
        const payload = {type: 'restart-request'};
        try {
            if (transport.signal?.readyState === WebSocket.OPEN || transport.route === 'rtc')
                transport.sendSignal(payload);
            else if (transport.relay?.readyState === WebSocket.OPEN)
                transport.relay.send(JSON.stringify(payload));
        } catch {}
        return 1;
    }) != 0;
#else
    return false;
#endif
}
}
