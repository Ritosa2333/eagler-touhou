import {readdir, readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {printRuntimeInputs} from './runtime-inputs.mjs';

// Include all checked-in PC-98 resources in the assembly fingerprint.
export async function printPC98Inputs({port, disks = false, pmd = false}) {
  const baseline = JSON.parse(await readFile(resolve(port,'source-import.json'),'utf8'));
  // The import manifest also names artwork and audio supplied via --assets.
  // Fingerprint files present in this checkout. A precompiled core is required.
  const resources = new Set(baseline.resources.map(name => 'web/' + name));
  const inputs = ['source-import.json'];
  if (baseline.game === 'th01') inputs.push(
    'src/Menus.hpp', 'src/SoloWeb.cpp', 'src/multiplayer/State.hpp',
    'src/multiplayer/RoomWeb.cpp', 'src/multiplayer/RoomWeb.mjs');
  async function visit(directory, prefix) {
    let entries;
    try { entries = await readdir(directory, {withFileTypes:true}); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) throw Error('Source symlinks are not accepted');
      const name = `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        if (name === '../../common/families/pc98/sdl' || name === '../../common/families/pc98/room') continue;
        if (!/^(?:node_modules|\.cache|build|reports|__pycache__)$/.test(entry.name))
          await visit(resolve(directory,entry.name),name);
      } else if (resources.has(name) || /\.(?:m?js|cjs|html|css|json|cpp|c|h|hpp|inc|asm|nasm|wat|wasm|py|sh|rs|toml|lock)$/.test(entry.name)) inputs.push(name);
    }
  }
  for (const directory of ['web','scripts','patches','tools']) await visit(resolve(port,directory),directory);
  await visit(resolve(port,'../../common/browser'),'../../common/browser');
  await visit(resolve(port,'../../common/families/pc98'),'../../common/families/pc98');
  inputs.push('../../common/include/eagler/input/FrameInput.hpp',
    '../../common/include/eagler/netplay/FrameDriver.hpp',
    '../../common/include/eagler/netplay/JournalTimeline.hpp',
    '../../common/include/eagler/netplay/NetplayCore.hpp',
    '../../common/include/eagler/netplay/NetplayProtocol.hpp',
    '../../common/core/netplay/NetplayCore.cpp', '../../common/core/netplay/NetplayProtocol.cpp',
    '../../common/tests/fixtures/include/netplay/NetplayProtocolConfig.hpp',
    '../../tools/build/pc98-rollback.mjs');
  if (pmd) inputs.push('../../tools/build/pc98-pmd.mjs');
  if (disks) inputs.push('../../tools/build/pc98-disks.mjs','../../launcher/lib/pc98-disk-blocks.mjs');
  inputs.push('../../tools/build/pc98-inputs.mjs','../../tools/build/runtime-inputs.mjs');
  for (const resource of resources) if (resource.endsWith('.wasm')) inputs.push(resource);
  await printRuntimeInputs({workspace:port, root:port, sources:[], headers:inputs,
    flags:[`game=${baseline.game}`, 'assembly=managed-import', 'native-core=checked-in-precompiled', `source-baseline=${baseline.commit}`]});
}
