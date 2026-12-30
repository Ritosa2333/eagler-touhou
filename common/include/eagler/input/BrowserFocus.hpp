#pragma once

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>

namespace eagler::input {

// SDL queues the same blur that a managed shell handles synchronously.
// By the time a game pumps it, fresh input may already belong to a
// refocused player. Keep the original reset for other embedders.
template<class Reset>
inline bool HandleBrowserFocusLoss(Reset reset) {
    const bool focused = EM_ASM_INT({
        try { return parent.document.hasFocus() && !parent.document.hidden ? 1 : 0; }
        catch (_) { return document.hasFocus() && !document.hidden ? 1 : 0; }
    });
    if (!focused || !EM_ASM_INT({ return Module["clearsInputOnBlur"] === true ? 1 : 0; })) reset();
    return !focused;
}

} // namespace eagler::input
#endif
