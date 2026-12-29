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
    }
  `, {includes: ['../../ports/' + port + '/portable/input', '../../common/include'].map(path => resolve(import.meta.dirname, path))});
});
