import {mkdirSync, readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const root = resolve(import.meta.dirname, '..');
const common = resolve(process.env.EAGLER_COMMON_ROOT ?? resolve(root, '../../common'));
const imgui = resolve(common, 'third_party/imgui');
const sources = ['imgui.cpp', 'imgui_draw.cpp', 'imgui_widgets.cpp', 'imgui_tables.cpp', 'imgui_freetype.cpp'];
const practice = 'src/practice/PracticeUi.cpp';

export function practiceUiInputs() {
  const inputs = {[practice]: join(root, practice)};
  for (const file of [...sources, ...readdirSync(imgui).filter(name => /\.(?:h|inl)$/.test(name))])
    inputs['common/third_party/imgui/'+file] = join(imgui, file);
  for (const file of ['PracticeMobilePanels.hpp','PracticeNavigation.hpp','PracticeSpeed.hpp','PracticeSpeed.inc','PracticeKeyMonitor.hpp','PracticeKeyHud.inc'])
    inputs['common/include/eagler/thprac/'+file] = join(common, 'include/eagler/thprac', file);
  return inputs;
}

export function buildPracticeUi({output = resolve(process.env.TH128_PRACTICE_UI_OUTPUT ?? join(root, 'site/runtime'))} = {}) {
  mkdirSync(output, {recursive: true});
  const emcc = process.env.TH128_EMXX ?? 'em++';
  const args = [resolve(root, practice), ...sources.map(name => resolve(imgui, name)),
    '-I'+imgui, '-I'+resolve(common, 'include'), '-std=c++17', '-O2', '-fno-exceptions', '-fno-rtti',
    '-sUSE_FREETYPE=1', '-sMODULARIZE=1', '-sEXPORT_ES6=1', '-sENVIRONMENT=web,worker',
    '-sALLOW_MEMORY_GROWTH=1', '-sSTACK_SIZE=1048576', '-sEXPORTED_FUNCTIONS=_malloc,_free', '-sEXPORTED_RUNTIME_METHODS=HEAPU8',
    '--no-entry', '-o', resolve(output, 'thprac-ui-core.mjs')];
  const built = spawnSync(emcc, args, {stdio: 'inherit', shell: process.platform === 'win32'});
  if (built.error) throw built.error;
  if (built.status !== 0) throw Error(`TH128 ImGui build failed (${built.status ?? built.signal})`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) buildPracticeUi();
