import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import test from 'node:test';
import {runInputCase} from '../input/portable-cpp.mjs';

// Keep the actual host cleanup and window ownership check. SDL has already
// pumped the new window's key by the time the old session is being cleared.
function definition(source, name) {
  const start = source.search(new RegExp('void\\s+' + name + '\\s*\\(\\s*\\)\\s*\\{'));
  if (start >= 0) {
    let depth = 1;
    for (let i = source.indexOf('{', start) + 1; i < source.length; ++i) {
      if (source[i] === '{') ++depth;
      if (source[i] === '}' && !--depth) return source.slice(start, i + 1);
    }
  }
  throw Error('Missing input function ' + name);
}

for (const port of ['th08', 'th08-mp']) {
  test(port + ' clears its own keys without releasing a key in another window', async t => {
    const root = resolve(import.meta.dirname, '../..');
    const host = readFileSync(resolve(root, 'ports', port, 'web/cpp/sdl/GameHost.cpp'), 'utf8');
    const common = process.env.EAGLER_COMMON_ROOT || join(root, 'common');
    const input = readFileSync(join(common, 'include/eagler/input/SdlWindowInput.hpp'), 'utf8');
    const out = mkdtempSync(join(tmpdir(), 'th08-focus-'));
    t.after(() => rmSync(out, {recursive: true, force: true}));
    const source = join(out, 'reset.cpp');
    writeFileSync(source, `
#include <cassert>
#include <cstring>
bool physical;
int focus;
int SDL_GetKeyboardFocus() { return focus; }
void SDL_ResetKeyboard() { physical = false; }
namespace eagler::input {
bool GameWindowCanSampleInput() { return focus == 1; }
${definition(input, 'ResetGameKeyboard')}
}
struct Reset { void reset() {} } touch;
struct Key { bool hosted; } keyboard_map[1];
struct Runtime {
    unsigned char keys[256]{};
    unsigned char* keyboard_state() { return keys; }
    struct { struct { struct { Reset input; } practice; } session; } app;
} instance, *runtime = &instance;
void th08_reset_browser_keyboard() {}
void cancel_touch() {}
${definition(host, 'sdl_keys_clear')}
int main() {
    for (focus = 0; focus < 3; ++focus) {
        keyboard_map[0].hosted = physical = true;
        runtime->keys['Z'] = 128;
        sdl_keys_clear();
        assert(!keyboard_map[0].hosted && !runtime->keys['Z']);
        assert(physical == (focus == 2));
    }
}
`);
    await runInputCase(port, source);
  });
}
