import assert from 'node:assert/strict';
import {join} from 'node:path';
import {buildRuntime, runtimeSources} from '../../../ports/th13-mp/portable/build.mjs';
import {PORT_ROOT, TEST_BUILD} from './serve.mjs';

const browser = 'cpp/sdl/BrowserRuntime.cpp';
const driver = join(import.meta.dirname, 'browser_runtime.cpp');
assert(runtimeSources.includes(browser));
await buildRuntime({
  out: TEST_BUILD,
  units: runtimeSources.map(source => source === browser ? driver : source),
  dependencies: [join(PORT_ROOT, 'web', browser)],
});
