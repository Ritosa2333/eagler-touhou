import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import test from 'node:test';
import {runInputCase} from '../input/portable-cpp.mjs';
import {definition} from './host-input.mjs';

for (const port of ['th08', 'th08-mp']) {
  test(port + ' direct gamepad waits for neutral without leaking shot-slow', async t => {
    const root = resolve(import.meta.dirname, '../..');
    const cpp = resolve(root, 'ports', port, 'web/cpp');
    const host = readFileSync(join(cpp, 'sdl/GameHost.cpp'), 'utf8');
    const runtime = readFileSync(join(cpp, 'platform/BrowserRuntime.hpp'), 'utf8');
    const common = process.env.EAGLER_COMMON_ROOT || join(root, 'common');
    const pads = readFileSync(join(common, 'include/eagler/input/LauncherGamepad.hpp'), 'utf8');
    const out = mkdtempSync(join(tmpdir(), 'th08-pad-'));
    t.after(() => rmSync(out, {recursive: true, force: true}));
    const source = join(out, 'controller.cpp');
    writeFileSync(source, `
#include <algorithm>
#include <array>
#include <cassert>
#include "game/InputController.cpp"

using SDL_JoystickID = unsigned;
struct SDL_Joystick { SDL_JoystickID id = 1; } gamepad;
SDL_Joystick* SDL_GetGamepadJoystick(SDL_Joystick& pad) { return &pad; }
SDL_JoystickID SDL_GetJoystickID(SDL_Joystick* pad) { return pad->id; }
bool focused = true;
bool* SDL_GetKeyboardFocus() { return &focused; }

namespace eagler::input {
bool GameWindowCanSampleInput() { return focused; }
struct Pads {
    struct Seat {
        bool blocked = true;
        SDL_JoystickID joystick = 0;
        ${definition(pads, 'Accept')}
    };
    std::array<Seat, 2> seats_{};
    bool enabled_ = false, menu_ = false;
    ${definition(pads, 'Enabled')}
    ${definition(pads, 'AcceptJoystick')}
    ${definition(pads, 'CaptureMenu')}
};
Pads& Gamepads() { static Pads pads; return pads; }
${definition(pads, 'JoystickAllowed')}
}

using namespace th08;
struct Runtime {
    struct {
        struct { GameConfiguration display_config; } session;
        struct { struct { u8 controller_state[128]{}; } context; } title;
    } app;
    InputController input;
    ControllerSnapshot pad;
    ${definition(runtime, 'controller_state')}
    ${definition(runtime, 'controller_active')}
    ${definition(runtime, 'cancel_controller')}
} instance, *runtime = &instance;
${definition(host, 'filter_controller')}

int main() {
    auto& config = runtime->app.session.display_config;
    for (auto& button : config.controller) button = -1;
    config.controller[0] = 1;
    config.controller[1] = 0;
    config.shot_slow = 1;
    auto sample = [&](int x = 0, int index = -1) {
        u8 buttons[32]{};
        if (index >= 0) buttons[index] = 128;
        runtime->controller_state(x, 0, buttons, 32, true);
        filter_controller();
        return runtime->input.controller(0, runtime->pad, config);
    };
    auto& menu = runtime->app.title.context.controller_state;
    assert(!sample(0, 5) && !menu[5]); // Unbound buttons still reach the setup menu.
    assert(!sample(0, 0) && !menu[0]);
    assert(!sample(500) && !sample(-500) && !sample(499));
    assert(sample(500) == Right && sample(-500) == Left);
    assert(!sample(0, 5) && menu[5]);
    assert(sample(0, 0) == Bomb);
    auto hold = [&] {
        for (int n = 1; n <= 12; ++n)
            assert(sample(0, 1) == (n < 10 ? Shoot : Shoot | Focus));
    };
    hold();
    assert(sample() == Focus && !sample()); // Normal release keeps the original tail.
    hold();
    focused = false;
    assert(!sample() && !sample(0, 1));
    focused = true;
    assert(!sample(0, 1) && !sample());
    hold();
    auto& pads = eagler::input::Gamepads();
    pads.CaptureMenu(true);
    assert(!sample() && !sample(0, 0) && !menu[0]);
    pads.CaptureMenu(false);
    assert(!sample(0, 1) && !sample());
    hold();
    ++gamepad.id;
    assert(!sample()); // First sample from a replacement is already neutral.
    hold();
}
`);
    await runInputCase(port, source, ['-I' + cpp]);
  });
}
