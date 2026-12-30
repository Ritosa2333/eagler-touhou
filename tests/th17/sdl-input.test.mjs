import {test} from 'node:test';
import {resolve} from 'node:path';
import {runNativeCpp} from '../../launcher/tests/support/native-cpp.mjs';

for (const port of ['th17','th17-mp']) test(port + ' repeated launcher snapshots preserve a drag and changing movement mode releases it', async () => {
  await runNativeCpp(`
    #include "TouchController.hpp"
    #include <cassert>
    using namespace touhou::input;

    int main() {
      TouchController controls;
      TouchState stage;
      stage.context = 1;
      stage.instance = 3;
      stage.ready = true;
      stage.x = 100;
      stage.y = 120;
      stage.fast = 4;
      assert(controls.set_mode(1));
      controls.unlimited = true;
      controls.pointer(0, 7, .25f, .5f, 1, stage, false);
      controls.pointer(1, 7, .375f, .5f, 2, stage, false);
      assert(!controls.set_mode(1));
      auto drag = controls.sample(stage, 3, false, false);
      assert(drag.motion == 2 && drag.x == 180 && drag.y == 120);

      controls.controls(true, false, 8, 0, 0, 0);
      assert(controls.sample(stage, 4, false, false).keys['X']);
      assert(controls.set_mode(3));
      controls.controls(true, false, 8, 0, 0, 0);
      auto idle = controls.sample(stage, 5, false, false);
      assert(!idle.motion && !idle.keys['X'] && idle.keys['Z']);
      controls.controls(true, false, 8, 0, 32767, 0);
      auto stick = controls.sample(stage, 6, false, false);
      assert(stick.motion == 1 && stick.x == 104 && stick.y == 120);

      // A title-screen tap cannot confirm a second time in the next submenu.
      TouchState menu;
      menu.instance = 23;
      controls.pointer(0, 8, .5f, .5f, 7, menu, false);
      controls.pointer(2, 8, .5f, .5f, 8, menu, false);
      assert(controls.sample(menu, 9, false, false).keys['Z']);
      ++menu.instance;
      assert(!controls.sample(menu, 10, false, false).keys['Z']);

      // Losing the slow finger preserves the active drag. A late up cannot
      // arm a double tap, but the next genuine pair must still trigger Bomb.
      TouchController touch;
      touch.two_finger = touch.double_tap = true;
      touch.pointer(0, 1, .25f, .5f, 11, stage, false);
      touch.pointer(0, 2, .75f, .5f, 12, stage, false);
      assert(touch.sample(stage, 13, false, false).keys[16]);
      touch.cancel_pointer(2);
      touch.pointer(2, 2, .75f, .5f, 14, stage, false);
      touch.pointer(1, 1, .375f, .5f, 15, stage, false);
      const auto move = touch.sample(stage, 16, false, false);
      assert(move.motion == 1 && move.x == 180 && !move.keys[16]);
      touch.pointer(0, 2, .75f, .5f, 17, stage, false);
      assert(!touch.sample(stage, 18, false, false).keys['X']);
      touch.pointer(2, 2, .75f, .5f, 19, stage, false);
      touch.pointer(0, 3, .75f, .5f, 20, stage, false);
      touch.cancel_pointer(1);
      const auto bomb = touch.sample(stage, 21, false, false);
      assert(!bomb.motion && bomb.keys['X']);

      // The two-finger menu action cannot turn into a one-finger confirm.
      touch.pointer(0, 1, .5f, .5f, 22, menu, false);
      touch.pointer(0, 2, .5f, .5f, 23, menu, false);
      touch.cancel_pointer(2);
      touch.pointer(2, 1, .5f, .5f, 24, menu, false);
      const auto interrupted = touch.sample(menu, 25, false, false);
      assert(!interrupted.keys['Z'] && !interrupted.keys[27]);
      touch.pointer(0, 1, .5f, .5f, 26, menu, false);
      touch.pointer(2, 1, .5f, .5f, 27, menu, false);
      touch.cancel_pointer(2);
      assert(touch.sample(menu, 28, false, false).keys['Z']);
      touch.pointer(0, 1, .5f, .5f, 29, menu, false);
      touch.cancel_pointer(1);
      assert(!touch.sample(menu, 30, false, false).keys['Z']);
    }
  `, {includes: ['../../ports/' + port + '/portable/input', '../../common/include'].map(path => resolve(import.meta.dirname, path))});
});
