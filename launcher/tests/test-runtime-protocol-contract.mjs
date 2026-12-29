import {test} from 'vitest';
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PRODUCT_GAMES } from "../lib/contracts/product-catalog.mjs";
import {
  RUNTIME_PROTOCOL_COMMANDS,
  RUNTIME_PROTOCOL_COMMAND_BEHAVIOR,
  RUNTIME_PROTOCOL_EVENTS,
  TOUCH_SENSITIVITY_MAX,
  TOUCH_SENSITIVITY_MIN,
} from "../lib/contracts/runtime-protocol.mjs";
import { runtimeProtocolFiles } from '../../tools/ports/runtime-contracts.mjs';
import { workspacePath } from "../lib/workspace-layout.mjs";
import {execFileSync} from 'node:child_process';
import {nodeChecks} from '../../tools/ports/required-tests.mjs';
import {resolve} from 'node:path';

test('th12 runtime protocol and touch', () => {
  const file = resolve(import.meta.dirname, '../../tests/th12/managed-adapter.test.mjs');
  const {executable, args} = nodeChecks([file], ['managed protocol:', 'managed touch:']);
  execFileSync(executable, args, {encoding: 'utf8', windowsHide: true});
});

test("runtime protocol contract", async () => {
/** L0 static contract. Preconditions: workspace Runtime Shell sources.
 * Mutation: none. Proves the shared command/event vocabulary remains present.
 * Does NOT prove message execution, browser lifecycle, payload semantics or gameplay. */







const shellSources = Object.fromEntries(Object.entries(PRODUCT_GAMES).map(([game, product]) => [game,
  game === "hsob" || game === "thsss" ? []
    : product.runtimeFileLayout === "directory"
    ? game === "th09"
      ? [workspacePath(game, `web`, "sdl-runtime", "managed.mjs")]
      : ["th075", "th15"].includes(game) ? [workspacePath(game, `web`, "sdl-runtime", "shell.mjs")] : [
        workspacePath(game, `web`, "sdl-runtime", "shell.mjs"),
        workspacePath(game, `web`, "sdl-runtime", "eagler-host.mjs"),
      ]
    : [workspacePath(game, "resources", "shell.html")],
]));

assert.deepEqual(Object.keys(shellSources), Object.keys(PRODUCT_GAMES));
for (const [game, paths] of Object.entries(shellSources)) {
  if (game === 'th05') {
    for (const owner of ['th05','th05mp']) execFileSync(process.execPath,['--test',workspacePath(owner,'tests/managed-adapter.test.mjs')],{encoding:'utf8',windowsHide:true});
    continue;
  }
  if (game === 'th12') continue;
  if (game === 'hsob' || game === 'thsss') {
    // Import-only / sibling-host titles keep protocol owners outside this ports tree.
    continue;
  }
  const files = runtimeProtocolFiles(paths, workspacePath("common"));
  const source = (await Promise.all(files.map(path => readFile(path, "utf8")))).join("\n");
  assert.match(source, /runtimeEpoch/, `${game}: Runtime shell must bind protocol traffic to a navigation epoch`);
  assert.match(source, /\.epoch\s*!==\s*epoch|message\.epoch\s*!==\s*epoch/,
    `${game}: Runtime shell must reject Host commands from another navigation epoch`);
  const directoryRuntime = PRODUCT_GAMES[game].runtimeFileLayout === "directory";
  if (directoryRuntime) {
    assert.ok(source.includes(`Math.max(${TOUCH_SENSITIVITY_MIN},Math.min(${TOUCH_SENSITIVITY_MAX},`),
      `${game}: directory Runtime touch normalization must share the ${TOUCH_SENSITIVITY_MIN}-${TOUCH_SENSITIVITY_MAX}% contract`);
    assert.ok(new RegExp(`(?:sensitivity|touchSensitivity)>=${TOUCH_SENSITIVITY_MIN}&&[\\w.]+<=${TOUCH_SENSITIVITY_MAX}`).test(source),
      `${game}: live touch sensitivity must reject values outside the shared contract`);
  } else {
    assert.ok(source.includes(`touchSensitivity < ${TOUCH_SENSITIVITY_MIN}`) && source.includes(`touchSensitivity > ${TOUCH_SENSITIVITY_MAX}`),
      `${game}: preload Runtime touch validation must share the ${TOUCH_SENSITIVITY_MIN}-${TOUCH_SENSITIVITY_MAX}% contract`);
    const nativeOptions = await readFile(workspacePath(game, "src", "EaglerOptions.hpp"), "utf8");
    assert.ok(nativeOptions.includes(`Math.max(${TOUCH_SENSITIVITY_MIN}, value)`) && nativeOptions.includes(`Math.min(${TOUCH_SENSITIVITY_MAX},`),
      `${game}: native touch sensitivity owner must not retain a hidden range below the Launcher/Runtime contract`);
  }
  for (const command of RUNTIME_PROTOCOL_COMMANDS) {
    const games = RUNTIME_PROTOCOL_COMMAND_BEHAVIOR[command].games;
    if (games && !games.includes(game)) continue;
    const pattern = new RegExp(`case\\s+["']${command.replaceAll("-", "\\-")}["']`);
    assert.ok(pattern.test(source), `${game}: shared command missing: ${command}`);
  }
  for (const event of RUNTIME_PROTOCOL_EVENTS) {
    const escaped = event.replaceAll("-", "\\-");
    const present = new RegExp(`emit\\(["']${escaped}["']`).test(source) ||
      (event === "ready" && /event:\s*["']ready["']/.test(source));
    assert.ok(present, `${game}: shared event missing: ${event}`);
  }
}
console.log(`Runtime protocol L0: PASS (${Object.keys(shellSources).length} games, ${RUNTIME_PROTOCOL_COMMANDS.length} commands, ${RUNTIME_PROTOCOL_EVENTS.length} events)`);
});
