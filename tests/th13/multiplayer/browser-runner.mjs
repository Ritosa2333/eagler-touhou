import {createHash} from 'node:crypto';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {basename, dirname, join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {request} from './request.mjs';
import {openingReplay} from '../replay/fixture.mjs';
import {loadChromium} from './validation/chromium.mjs';
import {verifyRuntimeDelivery} from '../../../tools/browser/verified-runtime.mjs';
import {installPcmProbe, installSfxStartProbe, samplePcm} from '../../../tools/browser/audio-output-probe.mjs';
import {startServe, TEST_BUILD as BUILD_DIR, REPO_ROOT} from './serve.mjs';
import {spawn} from 'node:child_process';

const ARTIFACT = '/artifacts/test/th13-sdl.mjs';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

class CaseFailure extends Error {}

async function loadBuildIdentity(files) {
  const buildJsonPath = join(BUILD_DIR, 'build.json');
  let buildJson;
  try {
    buildJson = JSON.parse(await readFile(buildJsonPath, 'utf8'));
  } catch (error) {
    throw new CaseFailure(`run node tests/th13/multiplayer/build.mjs to create the test build: ${buildJsonPath} (${error.message})`);
  }
  if (typeof buildJson.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(buildJson.sha256))
    throw new CaseFailure('build.json has no sha256');
  if (!buildJson.sourceFiles || typeof buildJson.sourceFiles !== 'object' ||
      !Object.keys(buildJson.sourceFiles).length)
    throw new CaseFailure('build has no source identity inventory');
  for (const file of [...files, join(import.meta.dirname, 'browser_runtime.cpp')]) {
    if (buildJson.sourceFiles[file] !== sha256(await readFile(file)))
      throw new CaseFailure('多人包未包含本次输入 ' + file);
  }
  const wasmBytes = await readFile(join(BUILD_DIR, 'th13-sdl.wasm'));
  const wasmSha = sha256(wasmBytes);
  if (buildJson.sha256 !== wasmSha)
    throw new CaseFailure(`build input changed: build.json.sha256 ${buildJson.sha256} != on-disk wasm ${wasmSha}`);
  const scriptBytes = await readFile(join(BUILD_DIR, 'th13-sdl.mjs'));
  if (sha256(scriptBytes) !== buildJson.loaderSha256)
    throw new CaseFailure('加载脚本与本次构建不符');
  return {buildJson, wasmBytes, wasmSha, scriptBytes};
}

const CHROMIUM_ARGS = ['--no-sandbox', '--disable-dev-shm-usage',
  process.env.TH13_ANGLE === 'gl' ? '--use-angle=gl' : '--use-angle=swiftshader',
  ...(process.env.TH13_ANGLE === 'gl' ? ['--ignore-gpu-blocklist', '--disable-gpu-sandbox'] : []),
  '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required',
  '--force-color-profile=srgb'];

async function openClient(ctx, {kind, seed, replay = basename(openingReplay), sht = 'pl00a.sht', stage = 0, query = '', init = null} = {}) {
  const {browser, server, build, counters} = ctx;
  const context = await browser.newContext({viewport: {width: 800, height: 560}});
  await context.addInitScript(value => { globalThis.__th13_boot_seed = value; }, seed);
  if (init) await context.addInitScript({content: init});
  await context.addInitScript(installPcmProbe);
  await context.addInitScript(installSfxStartProbe);
  const page = await context.newPage();
  const consoleLines = [];
  page.on('console', message => consoleLines.push(message.type() + ' ' + message.text()));
  page.on('pageerror', error => consoleLines.push('pageerror ' + error.message));
  const verified = await verifyRuntimeDelivery(page, {
    scriptUrl: server.origin + ARTIFACT,
    scriptBytes: build.scriptBytes,
    wasmName: 'th13-sdl.wasm',
    wasmBytes: build.wasmBytes,
  });
  const url = `${server.origin}/th13-debug.html?artifact=${ARTIFACT}&replay=${encodeURIComponent(replay)}` +
              `&sht=${encodeURIComponent(sht)}&stage=${stage}` + (query ? `&${query}` : '');
  await page.goto(url, {waitUntil: 'domcontentloaded'});
  await page.waitForFunction('!!window.__th13_debug || !!window.__th13_debug_failed',
                             null, {timeout: 240000});
  const failed = await page.evaluate('window.__th13_debug_failed ?? null');
  if (failed) {
    throw new CaseFailure(`debug page failed to boot (${kind}): ${failed}\n` +
                          consoleLines.slice(-20).join('\n'));
  }
  const missing = await page.evaluate(() =>
    ['seat_input', 'snapshot_capture', 'replay_begin', 'bench_start']
      .filter(name => typeof window.mod['_th13_debug_mp_' + name] !== 'function'));
  if (missing.length) throw new CaseFailure('Missing multiplayer test drivers ' + missing.join(', '));
  const bootSeed = await page.evaluate('window.mod._th13_boot_seed()');
  if (bootSeed !== seed) {
    throw new CaseFailure(`boot seed override did not take effect (${kind}): ` +
                          `seen ${bootSeed}, configured ${seed}`);
  }
  counters.clients += 1;
  const total = await page.evaluate('window.__th13_debug.total');

  const client = {
    kind, page, verified, consoleLines, bootSeed, total,
    assertDelivery: async () => {
      await verified.assertComplete();
      for (const receipt of verified.receipts) {
        const isScript = receipt.kind === 'script';
        const expectedSha = isScript ? sha256(build.scriptBytes) : build.wasmSha;
        const expectedBytes = isScript ? build.scriptBytes.length : build.wasmBytes.length;
        ctx.assert(receipt.sha256 === expectedSha,
          `${kind} 客户端送达 ${receipt.kind} sha256 与构建产物一致（${receipt.bytes}B）`);
        ctx.assert(receipt.bytes === expectedBytes,
          `${kind} 客户端送达 ${receipt.kind} 字节数与构建产物一致（${receipt.bytes}B）`);
      }
      const wasmReceipts = verified.receipts.filter(r => r.kind === 'wasm');
      ctx.assert(wasmReceipts.length === 1, `${kind} 客户端恰收到一次 wasm 响应`);
      ctx.servedWasm.add(wasmReceipts[0].sha256);
    },
    probe: () => page.evaluate(() => {
      const ptr = window.mod._th13_probe_state() / 4;
      return Array.from(window.mod.HEAP32.subarray(ptr, ptr + 16));
    }),
    frame: () => page.evaluate(() => window.mod._th13_frame()),
    pump: async ({count, snap = []} = {}) => {
      if (kind !== 'manual') throw new CaseFailure('pump() only supports manual clients');
      return page.evaluate(({count, snap}) => {
        const mod = window.mod;
        const err = () => mod.UTF8ToString(mod._th13_error());
        const read = () => {
          const ptr = mod._th13_probe_state() / 4;
          return Array.from(mod.HEAP32.subarray(ptr, ptr + 16));
        };
        const records = [];
        for (let i = 0; i < count; ++i) {
          const stageBefore = mod._th13_debug_stage_frame();
          if (!mod._th13_debug_frame())
            throw new Error('帧泵失败@' + mod._th13_debug_replay_frame() + '：' + err());
          if (mod._th13_debug_stage_frame() === stageBefore)
            throw new Error('场景冻结@' + stageBefore + '（输入流耗尽或场景停滞）');
          const frame = mod._th13_frame();
          const record = {frame, probe: read()};
          if (snap.includes(frame))
            record.url = document.getElementById('canvas').toDataURL('image/png');
          records.push(record);
        }
        return records;
      }, {count, snap});
    },
    startRaf: async (targets) => {
      if (kind !== 'raf') throw new CaseFailure('startRaf() only supports raf clients');
      return page.evaluate(targets => {
        const mod = window.mod;
        window.__raf = {records: [], pending: [...targets], done: [], failure: null, paused: false};
        mod.onGameFrame = (ok, milliseconds, ticks) => {
          const state = window.__raf;
          if (state.failure || state.paused) return;
          try {
            if (!ok) throw new Error('rAF 帧体失败 ticks=' + ticks);
            if (ticks === 0) return;
            const frame = mod._th13_frame();
            const ptr = mod._th13_probe_state() / 4;
            state.records.push({
              frame, ticks, milliseconds,
              probe: Array.from(new Int32Array(mod.HEAP32.buffer, ptr * 4, 16)),
            });
            const next = state.pending[0];
            if (next !== undefined && frame >= next) {
              state.done.push({target: next, frame, ticks});
              state.pending.shift();
              if (!state.pending.length) {
                state.paused = true;
                mod._th13_loop_pause(1);
              }
            }
          } catch (error) {
            state.failure = String(error && error.message || error);
            try { mod._th13_loop_pause(1); state.paused = true; } catch (_) {}
          }
        };
        mod._th13_loop_start();
        return mod._th13_frame();
      }, targets);
    },
    rafState: () => page.evaluate(() => ({
      records: window.__raf.records,
      pending: window.__raf.pending,
      done: window.__raf.done,
      failure: window.__raf.failure,
      paused: window.__raf.paused,
      frame: window.mod._th13_frame(),
    })),
    waitRafTargets: async (targets, timeoutMs = 300000) => {
      const began = Date.now();
      for (;;) {
        const state = await client.rafState();
        if (state.failure) throw new CaseFailure(`rAF 客户端帧体失败：${state.failure}`);
        if (state.paused && state.pending.length === 0) return state;
        if (Date.now() - began > timeoutMs)
          throw new CaseFailure(`rAF 客户端未在时限内抵达目标帧 ${JSON.stringify(targets)}：` +
                                `done=${JSON.stringify(state.done)} frame=${state.frame}`);
        await new Promise(done => setTimeout(done, 250));
      }
    },
    resumeAudio: () => page.evaluate(() => window.mod._th13_debug_audio_resume()),
    loopPause: enabled => page.evaluate(v => window.mod._th13_loop_pause(v ? 1 : 0), enabled),
    audioStats: () => page.evaluate(() => ({...(window.mod.th13Audio ?? {})})),
    sfxMark: () => page.evaluate(() => globalThis.__sfxStarts.length),
    sfxSlice: from => page.evaluate(from => globalThis.__sfxStarts.slice(from).map(
      e => ({when: e.when, peak: e.peak, channels: e.channels})), from),
    audioObserveEnable: () => page.evaluate(() => window.mod._th13_debug_audio_observe(1)),
    audioTake: () => page.evaluate(() => window.mod.UTF8ToString(window.mod._th13_debug_audio_take())),
    close: async () => {
      await context.close();
    },
  };
  return client;
}

async function startRelay({inject = {}} = {}) {
  const relayEntry = join(REPO_ROOT, 'services/relay/src/netplay-relay.mjs');
  const relay = spawn(process.execPath, [relayEntry], {
    cwd: REPO_ROOT,
    env: {...process.env, EAGLER_NETPLAY_RELAY_HOST: '127.0.0.1',
          EAGLER_NETPLAY_RELAY_PORT: '0',
          EAGLER_NETPLAY_GAMEPLAY_RELAY_FALLBACK: '1',
          ...inject},
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  relay.stdout.on('data', chunk => { log += chunk; });
  relay.stderr.on('data', chunk => { log += chunk; });
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new CaseFailure(
      `relay startup timeout: ${log.slice(-500)}`)), 15000);
    relay.stdout.on('data', chunk => {
      const match = String(chunk).match(/listening ws:\/\/127\.0\.0\.1:(\d+)/);
      if (match) { clearTimeout(timer); resolve(Number(match[1])); }
    });
    relay.once('exit', code => {
      clearTimeout(timer);
      reject(new CaseFailure(`relay exited ${code}: ${log.slice(-500)}`));
    });
  });
  return {
    url: `ws://127.0.0.1:${port}`,
    port,
    log: () => log,
    close: () => { relay.kill(); },
  };
}

async function main() {
  const args = request('browser', process.argv.slice(2));
  const cases = args.selected;
  const build = await loadBuildIdentity(args.files);

  const chromium = await loadChromium();
  const server = await startServe({replays: dirname(openingReplay)});
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    headless: true,
    args: CHROMIUM_ARGS,
  });

  const counters = {clients: 0};
  const servedWasm = new Set();
  const runtimeFacts = {transportPaths: new Set(), rollbackCount: 0, maxRollbackDistance: 0};
  const log = (...items) => console.log('[acceptance]', ...items);

  const reported = [];
  let failedCase = null;
  try {
    for (const entry of cases) {
      const startedAt = Date.now();
      const caseCtx = {
        browser, server, build, servedWasm, log,
        caseId: entry.id,
        clients: 0,
        assertions: 0,
        evidence: [],
        openClient: options => openClient(
          {browser, server, build, counters, servedWasm, assert: makeAssert(caseCtx)},
          options),
        samplePcm: page => samplePcm(page),
        startRelay: options => startRelay(options),
        noteRuntime(facts) {
          if (!facts) return;
          for (const path of facts.transportPaths ?? [])
            if (typeof path === 'string' && path) runtimeFacts.transportPaths.add(path);
          if (Number.isInteger(facts.rollbackCount))
            runtimeFacts.rollbackCount =
              Math.max(runtimeFacts.rollbackCount, facts.rollbackCount);
          if (Number.isInteger(facts.maxRollbackDistance))
            runtimeFacts.maxRollbackDistance =
              Math.max(runtimeFacts.maxRollbackDistance, facts.maxRollbackDistance);
        },
        assert: null,
        equal(actual, expected, message) {
          const same = typeof expected === 'object' && expected !== null
            ? JSON.stringify(actual) === JSON.stringify(expected)
            : actual === expected;
          caseCtx.assert(same, `${message}（actual=${JSON.stringify(actual)?.slice(0, 200)} ` +
                               `expected=${JSON.stringify(expected)?.slice(0, 200)}）`);
        },
      };
      const makeAssert = context => (condition, message) => {
        if (!condition) throw new CaseFailure(message);
        context.assertions += 1;
      };
      caseCtx.assert = makeAssert(caseCtx);

      let passed = true, errorText = null;
      try {
        for (const {name, file} of entry.files) {
          const module = await import(pathToFileURL(file));
          if (typeof module.run !== 'function')
            throw new CaseFailure(`case file ${name} does not export run(ctx)`);
          log(`case ${entry.id}: file ${name}`);
          const before = caseCtx.assertions;
          await module.run(caseCtx);
          if (caseCtx.assertions === before) throw new CaseFailure('case executed no assertions: ' + name);
        }
      } catch (error) {
        passed = false;
        errorText = String(error && error.message || error);
        failedCase = failedCase ?? {id: entry.id, error: errorText};
      }
      reported.push({
        id: entry.id,
        passed,
        assertions: caseCtx.assertions,
        evidence: [
          `files=${entry.files.map(f => f.name).join(',')} elapsedMs=${Date.now() - startedAt}`,
          ...caseCtx.evidence,
          ...(passed
            ? [`真实执行：${caseCtx.assertions} 条原子断言全部通过`]
            : [`失败：${errorText}`]),
        ],
      });
      log(`case ${entry.id}: ${passed ? 'PASS' : 'FAIL'} (${caseCtx.assertions} assertions)`);
      if (!passed) break;
    }
  } finally {
    await browser.close().catch(() => {});
    await server.close().catch(() => {});
  }

  const runtime = {
    wasmSha256: build.wasmSha,
    servedWasmSha256: servedWasm.size === 1 ? [...servedWasm][0] : null,
    clients: counters.clients,
    transportPaths: [...runtimeFacts.transportPaths].sort(),
    rollbackCount: runtimeFacts.rollbackCount,
    maxRollbackDistance: runtimeFacts.maxRollbackDistance,
  };
  let exitCode = 0;
  if (failedCase) {
    exitCode = 1;
    log(`FAILED case ${failedCase.id}: ${failedCase.error}`);
  } else if (servedWasm.size !== 1 || [...servedWasm][0] !== build.wasmSha) {
    exitCode = 1;
    log(`FAILED served wasm identity: ${[...servedWasm].join(',')} vs build ${build.wasmSha}`);
  } else {
    log(`PASS through=${args.through} cases=${reported.length} clients=${counters.clients} ` +
        `wasm=${build.wasmSha.slice(0, 12)}…`);
  }
  const report = {
    schema: 'th13/mp-workflow-test/v1',
    layer: 'browser',
    through: args.through,
    sourceDigest: args.sourceDigest,
    skipped: 0,
    cases: reported,
    runtime,
    ...(failedCase ? {failure: failedCase.error} : {}),
  };
  await mkdir(dirname(resolve(args.report)), {recursive: true});
  await writeFile(args.report, JSON.stringify(report, null, 2) + '\n', {flag: 'wx'});
  return exitCode;
}

main().then(code => process.exit(code), error => {
  console.error('acceptance: ' + (error && error.message || error));
  process.exit(1);
});
