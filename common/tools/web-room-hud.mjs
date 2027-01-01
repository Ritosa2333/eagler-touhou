import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export function roomHudFiles(root) {
  return new Map([
    ['room-hud-bridge.mjs',resolve(root,'browser/room-hud-bridge.mjs')],
    ['multiplayer-quick-chat-model.mjs',resolve(root,'browser/multiplayer-quick-chat-model.mts')],
    ['multiplayer-quick-chat.mjs',resolve(root,'contracts/multiplayer-quick-chat.mjs')],
    ['competition.mjs',resolve(root,'contracts/competition.mjs')],
  ]);
}

// Directory runtimes have a flat module layout. Ship the same browser model
// as the lobby, with no launcher dependencies or TypeScript in the runtime.
export function roomHudModule(source) {
  const text = readFileSync(source,'utf8');
  if (source.endsWith('.mts')) return stripTypeScriptTypes(text).replaceAll('../contracts/', './');
  return text.replace('./multiplayer-quick-chat-model.mts','./multiplayer-quick-chat-model.mjs');
}

// Listing build inputs must not generate files. Only generate the phrase table
// when the caller is ready to compile into its own output directory.
export function webRoomHudBuild(root, output) {
  const imgui = resolve(root, 'third_party/imgui');
  const overlay = resolve(root, 'src/overlay');
  const generator = resolve(root, 'tools/generate-native-quick-chat.mjs');
  const contract = resolve(root, 'contracts/multiplayer-quick-chat.mjs');
  const header = resolve(output, 'NativeQuickChat.hpp');
  return {
    imgui,
    overlay,
    // The release planner follows file names through this helper in both Git revisions.
    imguiSources: ['imgui.cpp', 'imgui_draw.cpp', 'imgui_freetype.cpp', 'imgui_tables.cpp', 'imgui_widgets.cpp']
      .map(name => resolve(imgui, name)),
    sources: [
      ...['RoomChat.cpp', 'RoomHud.cpp', 'SdlImGuiOverlay.cpp', 'WebRoomHud.cpp']
        .map(name => resolve(overlay, name)),
      resolve(imgui, 'backends/imgui_impl_opengl3.cpp'),
    ],
    flags: ['-DEAGLER_WEB_ROOM_HUD=1', '-DIMGUI_IMPL_OPENGL_ES3', '-I' + resolve(imgui, 'backends'), '-I' + output],
    inputs: [fileURLToPath(import.meta.url), generator, ...roomHudFiles(root).values()],
    header,
    generate() {
      const result = spawnSync(process.execPath, [generator, contract, header], {windowsHide:true, stdio:'inherit'});
      if (result.error) throw result.error;
      if (result.status !== 0) throw Error('Could not generate the room HUD quick chat table');
    },
  };
}
