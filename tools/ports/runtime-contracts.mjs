import assert from 'node:assert/strict';
import {nodeChecks} from './required-tests.mjs';
import {cmakeShell, root, slash, targets} from './inputs.mjs';
import {selectedPortGames} from './port-selection.mjs';
import {readFileSync} from 'node:fs';
import {basename, resolve, relative} from 'node:path';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import {execFileSync} from 'node:child_process';
import {RUNTIME_PROTOCOL_COMMANDS, RUNTIME_PROTOCOL_COMMAND_BEHAVIOR, RUNTIME_PROTOCOL_EVENTS,
  TOUCH_SENSITIVITY_MIN, TOUCH_SENSITIVITY_MAX} from '../../launcher/lib/contracts/runtime-protocol.mjs';

const require = createRequire(new URL('../../launcher/package.json', import.meta.url));
const {parse} = require('acorn');

export const pc98Games = ['th01', 'th02', 'th03', 'th04'];

// Only declared, locally built Launcher shells participate. The sibling
// THSSS host has its own entry point outside this workspace contract.
export function protocolOwners(env = process.env) {
  const sources = targets({variant: env.EAGLER_PORT_CHECK_VARIANT}).filter(({game}) => game !== 'thsss');
  const games = selectedPortGames([...new Set(sources.map(({game}) => game))], env, 'runtime protocol');
  // PC-98 executes mode-specific launch sequences even in a shared directory.
  const selected = sources.filter(({game}) => games.includes(game));
  return [...Map.groupBy(selected, target => pc98Games.includes(target.game) ? target : target.directory).values()];
}

export function runtimeProtocolFiles(files, common) {
  const shell = files.find(path => basename(path) === 'shell.mjs');
  if (!shell) return files;
  const source = readFileSync(shell, 'utf8');
  if (!source.includes('runtime-inbox.mjs')) return files;
  const {body} = parse(source, {ecmaVersion: 'latest', sourceType: 'module'});
  const shared = body.some(node => node.type === 'ImportDeclaration' && node.source.value === './runtime-inbox.mjs');
  return shared ? [...files, resolve(common, 'browser/runtime-inbox.mjs')] : files;
}

export function runtimeSources(target) {
  if (target.recipe.kind === 'cmake') return {inline: true, files: [cmakeShell(target.directory)]};
  const owner = resolve(root, target.directory);
  const declared = runtimeModules(target).map(name => resolve(owner, name));
  const files = runtimeProtocolFiles(declared, resolve(root, 'common'));
  return {inline: false, files: files.map(path => slash(relative(owner, path)))};
}

function runtimeModules({game, variant}) {
  if (game === 'th143') return ['web/shell.mjs', 'web/main.js', 'web/host-motion.mjs'];
  if (pc98Games.includes(game)) return ['web/managed-shell.mjs', 'web/managed-input.mjs'];
  if (game === 'th05') return ['web/managed.mjs','web/shell.mjs','web/input.mjs'];
  if (game === 'th12') return ['src/managed-shell.mjs', 'src/managed-input.mjs', 'site/game-sdl.mjs'];
  if (game === 'th09') return ['web/sdl-runtime/managed.mjs'];
  if (game === 'th128' && variant === 'multiplayer') return ['site/managed-entry.mjs', 'runtime/managed-room.mjs', 'runtime/seat-input.mjs', 'runtime/managed-run.mjs', 'runtime/managed-spectator-playback.mjs'];
  if (game === 'th128') return ['site/import-entry.mjs','site/play.mjs','site/runtime/launcher-session.mjs',
    'site/runtime/gamepad-input.mjs','site/runtime/web-input.mjs','site/runtime/managed-dat-owner.mjs'];
  // TH13 owns its Host protocol and shared keyboard/gamepad bridge in these two
  // modules; it does not ship the older eagler-host.mjs split.
  if (game === 'th13') return ['web/sdl-runtime/shell.mjs', 'web/sdl-runtime/directory-keyboard.mjs'];
  if (game === 'thsss') return ['THSSS.Browser/wwwroot/shell.mjs', 'THSSS.Browser/wwwroot/eagler-host.mjs'];
  if (['th075', 'th15', 'th17', 'th19'].includes(game)) return ['web/sdl-runtime/shell.mjs'];
  return ['web/sdl-runtime/shell.mjs', 'web/sdl-runtime/eagler-host.mjs'];
}

function runCheck(id, checks, files, operation, {complete = true, level = 'source-contract'} = {}) {
  try {
    operation();
    return {id, status: 'passed', level, checks, files, complete};
  } catch (error) {
    return {id, status: 'failed', level, checks, files, complete, error: error.message};
  }
}

/** Select only the requested checks, without executing unrelated test programs. */
export async function checkRuntimeSource(options, requested) {
  const checks = await runtimeChecks(options);
  if (requested === undefined) return checks.map(check => check.run());
  if (!requested.length || new Set(requested).size !== requested.length)
    throw new Error('Expected a nonempty list of distinct source checks');
  const selected = requested.map(id => {
    const check = checks.find(item => item.id === id);
    if (!check) throw new Error(`${options.game}/${options.variant}: missing check ${id}`);
    return check;
  });
  return selected.map(check => check.run());
}

/** Each source owner is checked separately, including separate MP owners. */
async function runtimeChecks({game, variant, product, directory, nativeFiles, root, runtime}) {
  function result(id, ...args) {
    return {id, run: () => runCheck(id, ...args)};
  }
  function runTests(tests, ...names) {
    const {executable, args} = nodeChecks(tests, names);
    execFileSync(executable, args, {cwd: resolve(root, directory), encoding: 'utf8', windowsHide: true});
  }
  const {files, inline} = runtime;
  const read = name => readFileSync(resolve(root, directory, name), 'utf8').replaceAll('\r\n', '\n');
  const source = files.map(read).join('\n');
  const nativeBodies = nativeFiles.map(path => ({path, text:readFileSync(path, 'utf8')}));
  const native = nativeBodies.map(item => item.text).join('\n');
  const records = [];
  if (game === 'th143') {
    const {checkTh143Host} = await import('../../tests/th143/web-host.test.mjs');
    const inputs = [...files.map(name => directory + '/' + name), 'tests/th143/web-host.test.mjs', 'tests/th143/fixture.mjs'];
    return [
      ['runtime-protocol', ['RUNTIME-01', 'RUNTIME-02', 'RUNTIME-03']],
      ['touch-sensitivity', ['TOUCH-14']],
      ['native-gamepad', ['INPUT-04']],
    ].map(([id, checks]) => result(id, checks, inputs, () => checkTh143Host(directory, id),
      {level: 'module', complete: false}));
  }
  if (pc98Games.includes(game)) {
    const testFile = '../../tests/pc98/managed-adapter.test.mjs';
    const rows = [
      ['runtime-protocol', ['RUNTIME-01', 'RUNTIME-02', 'RUNTIME-03'], 'protocol'],
      ['touch-sensitivity', ['TOUCH-14'], 'touch'],
      ['native-gamepad', ['INPUT-04'], 'gamepad'],
    ].map(([id, checks, name]) => result(id, checks, [...files, testFile],
      () => runTests([testFile], `${game}/${variant} pc98 ${name}:`)));
    if (game === 'th02') {
      const dataTest = 'tests/native-data.test.mjs';
      rows.push(result('native-data', ['PACKAGE-02'], ['web/managed-data.mjs', dataTest],
        () => runTests([dataTest])));
    }
    if (game === 'th03') {
      const tests = ['tests/native-lockstep.test.mjs', 'tests/native-rollback.test.mjs'];
      rows.push(result('native-runtime-tests', ['RUNTIME-01', 'RUNTIME-02', 'RUNTIME-03'],
        [...files, ...tests], () => runTests(tests)));
    }
    return rows;
  }
  if (game === 'th05') {
    const testFile='tests/managed-adapter.test.mjs';
    const rows=[['runtime-protocol',['RUNTIME-01','RUNTIME-02','RUNTIME-03'],'managed protocol:'],['touch-sensitivity',['TOUCH-14'],'managed touch:'],['practice-toggle',['PRACTICE-01'],'managed practice:']];
    const results = rows.map(([id, checks, pattern]) => result(id, checks, [...files, testFile],
      () => runTests([testFile], pattern)));
    results.push(result('native-gamepad',['INPUT-04'],nativeFiles.map(path=>relative(resolve(root,directory),path).replaceAll('\\','/')),()=>{assert.match(native,/BrowserGamepadState\(/);assert.match(native,/ApplyGamepadVirtualKeys\(/);}));
    return results;
  }
  if (game === 'th12') {
    const testFile='../../tests/th12/managed-adapter.test.mjs';
    return [
      ['runtime-protocol',['RUNTIME-01','RUNTIME-02','RUNTIME-03'],'managed protocol:'],
      ['touch-sensitivity',['TOUCH-14'],'managed touch:'],
      ['native-gamepad',['INPUT-04'],'managed gamepad:'],
    ].map(([id, checks, pattern]) => result(id, checks, [...files, testFile], () => runTests([testFile], pattern)));
  }
  if (game === 'thsss') {
    const shell = 'THSSS.Browser/wwwroot/shell.mjs';
    const touch = 'THSSS.Browser/wwwroot/host/input/touch-bridge.mjs';
    const pad = 'THSSS.Browser/wwwroot/host/input/gamepad-keys.mjs';
    const bridge = 'THSSS.Browser/wwwroot/host/input/keyboard-input-bridge.mjs';
    const padTest = 'THSSS.Browser/tests/input/gamepad-keys.test.mjs';
    return [
      result('runtime-protocol', ['RUNTIME-01', 'RUNTIME-02', 'RUNTIME-03'], [shell, 'THSSS.Browser/wwwroot/eagler-host.mjs'], () => {
        const source = read(shell);
        assert.match(source, /runtimeEpoch/, 'Runtime must bind messages to its navigation epoch');
        assert.match(source, /message\.epoch\s*!==\s*epoch/, 'Runtime must reject a retired epoch');
        for (const command of RUNTIME_PROTOCOL_COMMANDS) {
          const games = RUNTIME_PROTOCOL_COMMAND_BEHAVIOR[command].games;
          if (games && !games.includes(game)) continue;
          assert.match(source, new RegExp(`command\\s*===\\s*["']${command}["']`), `Missing command: ${command}`);
        }
        for (const event of RUNTIME_PROTOCOL_EVENTS) {
          if (event === 'transfer') continue;
          assert.ok(new RegExp(`emit\\(["']${event}["']`).test(source) ||
            (event === 'ready' && /event:\s*["']ready["']/.test(source)), `Missing event: ${event}`);
        }
      }),
      result('touch-sensitivity', ['TOUCH-14'], [touch], () => {
        const text = read(touch);
        assert.match(text, /Math\.max\(\s*100,\s*Math\.min\(\s*300/);
        assert.match(text, />=\s*100\s*&&\s*[\w.]+\s*<=\s*300/);
      }),
      result('native-gamepad', ['INPUT-04'], [pad, bridge, padTest], () => {
        assert.match(read(pad), /__eaglerGamepadInputBridge/);
        assert.match(read(pad), /bridge\.sample\(/);
        assert.match(read(bridge), /__eaglerGamepadInputBridge\s*=\s*Object\.freeze/);
        runTests([padTest]);
      }),
    ];
  }
  const th13ManagedShellTest = 'tests/managed-shell.test.mjs';
  const protocolFiles = game === 'th13' ? [...files, th13ManagedShellTest] : files;
  if (game === 'th128' && variant === 'multiplayer') {
    return [
      ['runtime-protocol',['RUNTIME-01','RUNTIME-02','RUNTIME-03'],['tests/managed-room.test.mjs','tests/coop-room.test.mjs']],
      ['native-gamepad',['INPUT-04'],['tests/seat-input.test.mjs','tests/managed-menu-input.test.mjs']],
      ['spectator-playback',['MP-06','MP-07'],['tests/managed-spectator-run.test.mjs','tests/managed-spectator-playback.test.mjs']],
    ].map(([id, checks, tests]) => result(id, checks, [...files, ...tests], () => runTests(tests)));
  }
  if (game === 'th128') {
    return [
      ['runtime-protocol',['RUNTIME-01','RUNTIME-02','RUNTIME-03'],['tests/launcher-session/managed-entry.test.mjs','tests/launcher-session/runtime-mount.test.mjs']],
      ['native-gamepad',['INPUT-04'],['tests/web-input/gamepad-stage.test.mjs','tests/web-input/gamepad-eight-way.test.mjs']],
      ['touch-sensitivity',['TOUCH-14'],['tests/thprac128/upstream-touch.test.mjs','tests/thprac128/full-touch-page.test.mjs']],
    ].map(([id,checks,tests])=>result(id,checks,[...files,...tests],()=>{
      if (id === 'native-gamepad') assert.ok(native.includes('int th128_world_input('));
      runTests(tests);
    }));
  }
  records.push(result('runtime-protocol', ['RUNTIME-01', 'RUNTIME-02', 'RUNTIME-03'], protocolFiles, () => {
    assert.match(source, /runtimeEpoch/, 'Runtime must bind messages to its navigation epoch');
    assert.match(source, /\.epoch\s*!==\s*epoch|message\.epoch\s*!==\s*epoch/, 'Runtime must reject a retired epoch');
    for (const command of RUNTIME_PROTOCOL_COMMANDS) {
      const games = RUNTIME_PROTOCOL_COMMAND_BEHAVIOR[command].games;
      if (games && !games.includes(game)) continue;
      assert.match(source, new RegExp(`case\\s+["']${command}["']`), `Missing command: ${command}`);
    }
    for (const event of RUNTIME_PROTOCOL_EVENTS) {
      assert.ok(new RegExp(`emit\\(["']${event}["']`).test(source) ||
        (event === 'ready' && /event:\s*["']ready["']/.test(source)), `Missing event: ${event}`);
    }
    if (game === 'th13') {
      runTests([th13ManagedShellTest], 'managed frame callback reports the actual SDL audio queue');
    }
  }));
  const touchFiles = inline ? [...protocolFiles, 'src/EaglerOptions.hpp'] : protocolFiles;
  records.push(result('touch-sensitivity', ['TOUCH-14'], touchFiles, () => {
    if (!inline) {
      assert.ok(source.includes(`Math.max(${TOUCH_SENSITIVITY_MIN},Math.min(${TOUCH_SENSITIVITY_MAX},`));
      assert.match(source, new RegExp(`(?:sensitivity|touchSensitivity)>=${TOUCH_SENSITIVITY_MIN}&&[\\w.]+<=${TOUCH_SENSITIVITY_MAX}`));
    } else {
      assert.ok(source.includes(`touchSensitivity < ${TOUCH_SENSITIVITY_MIN}`));
      assert.ok(source.includes(`touchSensitivity > ${TOUCH_SENSITIVITY_MAX}`));
      // Exercise the JS actually embedded by Emscripten, including conversion
      // from the Launcher's percent to the motion multiplier consumed by C++.
      const native = read('src/EaglerOptions.hpp');
      const adapter = /\bTouchSensitivity\s*\(\s*\)\s*\{[^}]*?EM_ASM_DOUBLE\s*\(\s*\{([\s\S]*?)\}\s*\)/.exec(native);
      assert.ok(adapter, 'Missing native touch sensitivity adapter');
      const sensitivity = runInNewContext(`Module => {${adapter[1]}}`);
      for (const [percent, expected] of [
        [undefined, 1], [NaN, 1], [Infinity, 1], [237, 2.37],
        [TOUCH_SENSITIVITY_MIN - 1, 1], [TOUCH_SENSITIVITY_MIN, 1],
        [TOUCH_SENSITIVITY_MAX, 3], [TOUCH_SENSITIVITY_MAX + 1, 3],
      ]) {
        const actual = sensitivity({eaglerOptions: {touchSensitivity: percent}});
        assert.equal(actual, expected, `Motion multiplier for ${percent}%`);
      }
    }
    if (game === 'th13') {
      runTests([th13ManagedShellTest], 'managed touch settings', 'managed direct touch');
    }
  }));
  const th13NativePadFiles = game === 'th13'
    ? nativeBodies.filter(item => /BrowserGamepadState\(|ApplyGamepadVirtualKeys\(/.test(item.text))
      .map(item => relative(resolve(root,directory),item.path).replaceAll('\\','/'))
    : [];
  const padFiles = game === 'th13'
    ? [...th13NativePadFiles, 'web/sdl-runtime/directory-keyboard.mjs', 'tests/gamepad-bridge.test.mjs']
    : nativeBodies.filter(item => /BrowserGamepadState\(|ApplyGamepadVirtualKeys\(|SDL_GetGamepadButton|SDL_GetGamepadAxis/.test(item.text))
      .map(item => relative(resolve(root,directory),item.path).replaceAll('\\','/'));
  records.push(result('native-gamepad', ['INPUT-04'], padFiles, () => {
    if (game === 'th13') {
      // The published browser bridge is necessary but not sufficient: the
      // compiled Runtime must consume the Launcher-owned gamepad state through
      // the same native contract as TH11/TH15/TH20. A shell-only bridge with a
      // native SDL joystick sampler would leave the browser mapping unread.
      assert.match(native, /BrowserGamepadState\(/, 'Compiled native source must sample the Launcher gamepad owner');
      assert.match(native, /ApplyGamepadVirtualKeys\(/, 'Compiled native source must deliver normalized gamepad actions');
      // TH13 consumes the Launcher's canonical gamepad mapping through the
      // shared browser bridge instead of reading SDL gamepad state natively.
      // Keep the source-shape assertions and execute the real bridge so a
      // renamed schema, stale epoch, or permissive sample() cannot pass.
      assert.match(source, /__eaglerGamepadInputBridge\s*=\s*Object\.freeze\(\s*\{\s*schema:\s*'eagler-touhou\/gamepad-input\/1'/);
      assert.match(source, /value\.schema\s*===\s*'eagler-touhou\/gamepad-input\/1'/);
      assert.match(source, /value\.protocol\s*===\s*protocol/);
      assert.match(source, /value\.game\s*===\s*game/);
      assert.match(source, /value\.epoch\s*===\s*epoch/);
      assert.match(source, /value\.origin\s*===\s*origin/);
      assert.match(source, /typeof value\.sample\s*===\s*'function'/);
      assert.match(source, /typeof value\.clear\s*===\s*'function'/);
      assert.match(source, /typeof value\.enabled\s*===\s*'function'/);
      runTests(['tests/gamepad-bridge.test.mjs']);
    } else if (['th11', 'th15', 'th17', 'th19', 'th20'].includes(game)) {
      assert.match(native, /BrowserGamepadState\(/, 'Compiled native source must sample the Launcher gamepad owner');
      assert.match(native, /ApplyGamepadVirtualKeys\(/, 'Compiled native source must deliver normalized gamepad actions');
    } else {
      assert.match(native, /SDL_GetGamepadButton/, 'Compiled native source must read normalized gamepad buttons');
      assert.match(native, /SDL_GetGamepadAxis/, 'Compiled native source must read normalized gamepad axes');
    }
  }));
  if (!inline && (game === 'th17' || product.features.focusHitbox !== false)) {
    const file = `web/sdl-runtime/${game === 'th09' ? 'managed.mjs' : 'shell.mjs'}`;
    records.push(result('always-hitbox-abi', ['RUNTIME-06'], [file], () => {
      const text = read(file);
      const ast = parse(text, {ecmaVersion: 'latest', sourceType: 'module'});
      const name = ['th08', 'th10', 'th20'].includes(game) ? 'applyOptions' : 'apply';
      const declaration = ast.body.find(node => node.type === 'FunctionDeclaration' && node.id?.name === name);
      assert.ok(declaration, `Missing option application owner: ${name}`);
      const symbol = {th08:'sdl_touch_display', th09:'_th09_always_hitbox', th10:'application_touch_display',
        th11:'th11_always_hitbox', th15:'_th15_always_hitbox', th17:'_th17_always_hitbox', th20:'sdl_always_hitbox'}[game];
      assert.match(native, new RegExp(`\\b${symbol.replace(/^_/, '')}\\s*\\(`), `Missing native option endpoint: ${symbol}`);
      for (const enabled of [false, true, false]) {
        const calls = [];
        const core = new Proxy({}, {get: (_, key) => (...args) => {if (key === symbol) calls.push(args.at(-1)); return 0;}});
        const context = {core, Module:{}, options:{alwaysHitbox:enabled}, app:1, music:false, launched:false,
          multiplayer:null, multiplayerRuntime:variant === 'multiplayer', runtimeBuild:{multiplayer:variant === 'multiplayer'}, applyTouchOptions(){}, practice:null,
          touchPolicy(){return 0;}, fileExists(){return false;}, root(){return '/save';}};
        runInNewContext(text.slice(declaration.start, declaration.end) + `;${name}()`, context);
        assert.deepEqual(calls, [enabled ? 1 : 0], 'The real option adapter must forward the exact value');
      }
    }, {complete:false}));
  }
  return records;
}
