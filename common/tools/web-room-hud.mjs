import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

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
    imguiSources: ['imgui', 'imgui_draw', 'imgui_freetype', 'imgui_tables', 'imgui_widgets']
      .map(name => resolve(imgui, name + '.cpp')),
    sources: [
      ...['RoomChat', 'RoomHud', 'SdlImGuiOverlay', 'WebRoomHud']
        .map(name => resolve(overlay, name + '.cpp')),
      resolve(imgui, 'backends/imgui_impl_opengl3.cpp'),
    ],
    flags: ['-DEAGLER_WEB_ROOM_HUD=1', '-DIMGUI_IMPL_OPENGL_ES3', '-I' + resolve(imgui, 'backends'), '-I' + output],
    inputs: [fileURLToPath(import.meta.url), generator, contract, resolve(root, 'browser/room-hud-bridge.mjs')],
    header,
    generate() {
      const result = spawnSync(process.execPath, [generator, contract, header], {windowsHide:true, stdio:'inherit'});
      if (result.error) throw result.error;
      if (result.status !== 0) throw Error('Could not generate the room HUD quick chat table');
    },
  };
}
