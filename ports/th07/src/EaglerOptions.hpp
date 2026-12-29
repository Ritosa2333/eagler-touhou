#pragma once

#include "inttypes.hpp"

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#elif defined(EAGLER_CALLBACK_HOST)
#include <eagler/input/NativeTouch.hpp>
#include <eagler/io/SdlCallbackLaunch.hpp>
#endif

namespace EaglerOptions
{
inline bool LimitPresentationTo60()
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({ return !!Module.eaglerOptions?.limitPresentationTo60; }) != 0;
#elif defined(EAGLER_CALLBACK_HOST)
    return eagler::io::callbackLaunch.limit60;
#else
    return false;
#endif
}

inline bool NetplayStage4BossChain()
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({ return !!Module.eaglerOptions?.netplayStage4BossChain; }) != 0;
#else
    return false;
#endif
}

inline bool TouchEnabled()
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({ return !!Module.eaglerOptions?.touchEnabled; }) != 0;
#elif defined(EAGLER_CALLBACK_HOST)
    return eagler::touch::Sample().enabled;
#else
    return true;
#endif
}

inline bool UnlimitedTouch()
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({ return !!Module.eaglerOptions?.unlimitedTouch; }) != 0;
#elif defined(EAGLER_CALLBACK_HOST)
    return eagler::touch::Sample().mode == 1;
#else
    return false;
#endif
}

inline bool TouchMovementIsJoystick()
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({ return (Module.eaglerOptions?.touchMovementMode || 'touch') === 'joystick'; }) != 0;
#elif defined(EAGLER_CALLBACK_HOST)
    return eagler::touch::Sample().mode == 2;
#else
    return false;
#endif
}

inline bool TouchMovementIsFreeJoystick()
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({ return (Module.eaglerOptions?.touchMovementMode || 'touch') === 'joystick-free'; }) != 0;
#elif defined(EAGLER_CALLBACK_HOST)
    return eagler::touch::Sample().mode == 3;
#else
    return false;
#endif
}

inline bool TouchMovementUsesJoystick()
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({
        const mode = Module.eaglerOptions?.touchMovementMode || 'touch';
        return mode === 'joystick' || mode === 'joystick-free';
    }) != 0;
#elif defined(EAGLER_CALLBACK_HOST)
    return eagler::touch::Sample().mode >= 2;
#else
    return false;
#endif
}

inline f32 TouchSensitivity()
{
#ifdef __EMSCRIPTEN__
    return static_cast<f32>(EM_ASM_DOUBLE({
        const value = Number(Module.eaglerOptions?.touchSensitivity);
        if (!Number.isFinite(value)) return 1.0;
        return Math.min(300, Math.max(100, value)) / 100.0;
    }));
#elif defined(EAGLER_CALLBACK_HOST)
    return eagler::touch::Sample().sensitivity;
#else
    return 1.0f;
#endif
}

inline bool DoubleTapBombEnabled()
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({ return !!Module.eaglerOptions?.doubleTapBombEnabled; }) != 0;
#elif defined(EAGLER_CALLBACK_HOST)
    return eagler::touch::Sample().doubleTap;
#else
    return false;
#endif
}

inline i32 TouchJoystickX()
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({ return Module.eaglerControls?.joystickX | 0; });
#elif defined(EAGLER_CALLBACK_HOST)
    return eagler::touch::Sample().joystickX;
#else
    return 0;
#endif
}

inline i32 TouchJoystickY()
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({ return Module.eaglerControls?.joystickY | 0; });
#elif defined(EAGLER_CALLBACK_HOST)
    return eagler::touch::Sample().joystickY;
#else
    return 0;
#endif
}

inline bool TouchBombZoneEnabled()
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({ return Module.eaglerOptions?.touchBombZoneEnabled !== false; }) != 0;
#elif defined(EAGLER_CALLBACK_HOST)
    return false;
#else
    return true;
#endif
}

inline bool AlwaysShowHitbox()
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({ return !!Module.eaglerOptions?.alwaysHitbox; }) != 0;
#elif defined(EAGLER_CALLBACK_HOST)
    return eagler::io::callbackLaunch.hitbox;
#else
    return false;
#endif
}

inline bool EnhanceLocalPlayerVisibility()
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({ return !!Module.eaglerOptions?.enhanceLocalPlayerVisibility; }) != 0;
#else
    return false;
#endif
}

inline bool TouchFocusUsesTwoFingers()
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({ return (Module.eaglerOptions?.touchFocusMode || 'hold-button') === 'two-finger'; }) != 0;
#elif defined(EAGLER_CALLBACK_HOST)
    return eagler::touch::Sample().twoFinger;
#else
    return true;
#endif
}

inline bool TouchFocusButtonEnabled()
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({ return !!Module.eaglerControls?.focusEnabled; }) != 0;
#elif defined(EAGLER_CALLBACK_HOST)
    return eagler::touch::Sample().focus;
#else
    return false;
#endif
}

inline bool TouchFireEnabled()
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({ return Module.eaglerControls?.fireEnabled !== false; }) != 0;
#elif defined(EAGLER_CALLBACK_HOST)
    return eagler::touch::Sample().fire;
#else
    return true;
#endif
}

inline i32 TouchBombSerial()
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({ return Module.eaglerControls?.bombSerial | 0; });
#elif defined(EAGLER_CALLBACK_HOST)
    return eagler::touch::Sample().bomb;
#else
    return 0;
#endif
}

inline i32 TouchEscapeSerial()
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({ return Module.eaglerControls?.escapeSerial | 0; });
#elif defined(EAGLER_CALLBACK_HOST)
    return eagler::touch::Sample().escape;
#else
    return 0;
#endif
}

// The shell is the single Web keyboard owner. SDL's native scancodes remain
// the desktop/fallback owner; OR-ing both can resurrect a released modifier.
inline bool BrowserKeyboardAvailable()
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({ return typeof Module.eaglerResetBrowserKeyboard === 'function' ? 1 : 0; }) != 0;
#else
    return false;
#endif
}

// -1 keeps desktop/older-shell input on its existing physical owner.
inline int BrowserKeyboardScanState(int scancode)
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({ return globalThis.__eaglerKeyboardInputBridge?.scancodeState($0) ?? -1; }, scancode);
#else
    (void)scancode;
    return -1;
#endif
}

inline u16 BrowserKeyboardBits()
{
#ifdef __EMSCRIPTEN__
    return static_cast<u16>(EM_ASM_INT({
        if (!Module.eaglerControls) return 0;
        const held = Module.eaglerControls.keyboardBits | 0;
        const pulse = Module.eaglerControls.keyboardPulseBits | 0;
        Module.eaglerControls.keyboardPulseBits = 0;
        return held | pulse;
    }));
#else
    return 0;
#endif
}

inline u16 BrowserGamepadDirectionBits()
{
#ifdef __EMSCRIPTEN__
    return static_cast<u16>(EM_ASM_INT({
        if (!navigator.getGamepads) return 0;
        const pads = navigator.getGamepads();
        let bits = 0;
        for (const pad of pads) {
            if (!pad || !pad.buttons || pad.buttons.length < 16) continue;
            const id = String(pad.id || 0);
            // Real gamepads remain exclusively owned by SDL's selected
            // g_Supervisor.controller. This browser-side path only repairs
            // Android devices such as NX87 that expose keyboard D-pad keys as
            // a Gamepad API device and therefore never emit KeyboardEvent.
            if (!/keyboard|\bkb\b/i.test(id)) continue;
            if (pad.buttons[12]?.pressed) bits |= 1 << 4;
            if (pad.buttons[13]?.pressed) bits |= 1 << 5;
            if (pad.buttons[14]?.pressed) bits |= 1 << 6;
            if (pad.buttons[15]?.pressed) bits |= 1 << 7;
        }
        return bits;
    }));
#else
    return 0;
#endif
}

inline void ResetBrowserKeyboard()
{
#ifdef __EMSCRIPTEN__
    EM_ASM({
        if (typeof Module.eaglerResetBrowserKeyboard === 'function') Module.eaglerResetBrowserKeyboard();
        else if (Module.eaglerControls) {
            Module.eaglerControls.keyboardBits = 0;
            Module.eaglerControls.keyboardPulseBits = 0;
        }
    });
#endif
}

inline bool ReplayViewerEnabled()
{
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({ return !!Module.eaglerOptions?.replayViewer; }) != 0;
#else
    return false;
#endif
}

inline bool MultiplayerStorageEnabled()
{
#if defined(__EMSCRIPTEN__) && defined(TH_ENABLE_MULTIPLAYER_GAMEPLAY)
    // Storage follows the downloaded runtime variant, not the current room or
    // Replay mode. An MP binary must never read or write the ordinary save
    // tree even when it is launched outside an active LAN session.
    return true;
#else
    return false;
#endif
}
} // namespace EaglerOptions
