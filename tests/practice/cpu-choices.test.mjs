import test from 'node:test';
import {resolve} from 'node:path';
import {runNativeCpp} from '../../launcher/tests/support/native-cpp.mjs';
import {runtimeTestTargets} from '../../tools/ports/runtime-targets.mjs';

for (const {variant, directory} of await runtimeTestTargets({game: 'th08'})) {
  test(`th08 ${variant} practice menu offers three CPU choices in every language`, async () => {
    await runNativeCpp(`#include "PracticeUiLabels.hpp"
#include <cassert>
#include <cstring>

int main() {
  for (const char* label : th08::practice_THPRAC_SELECT_CPU_COMBO) {
    for (int item = 0; item < 3; ++item) {
      assert(*label);
      label += std::strlen(label) + 1;
    }
    assert(!*label);
  }
}
`, {includes: [resolve(import.meta.dirname, '../..', directory, 'web/cpp/game')]});
  });
}
