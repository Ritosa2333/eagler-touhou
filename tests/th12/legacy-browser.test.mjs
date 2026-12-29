import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {setImmediate as settle} from 'node:timers/promises';
import {runInNewContext} from 'node:vm';
import {checkouts} from './checkouts.mjs';

const {parse} = createRequire(new URL('../../launcher/package.json', import.meta.url))('acorn');

for (const {directory, entry, variant, check} of checkouts) {
  // The legacy browser entry starts its full application on import. Exercise its
  // own functions without booting the renderer or requiring the original DATA.
  const source = readFileSync(new URL('site/game.mjs', entry), 'utf8');
  const {body} = parse(source, {ecmaVersion: 'latest', sourceType: 'module'});
  function bind(context, ...names) {
    const definitions = names.map(name => {
      const fn = body.find(node => node.type === 'FunctionDeclaration' && node.id.name === name);
      assert.ok(fn, `${directory}/site/game.mjs: missing ${name}`);
      return source.slice(fn.start, fn.end);
    });
    runInNewContext(definitions.join('\n'), context);
  }

  const cadence = await import(new URL('src/presentation-cadence.mjs', entry));
  function browserLoop(limitPresentationTo60) {
    let ticks = 0, captured = 0;
    const pictures = [];
    const context = {
      terminated: false, backgrounded: false, fatalError: false, viewportClockReset: false, last: 0,
      accumulator: 0, presentationInterval: 1000 / 60, presentationCadence: new cadence.PresentationCadence(),
      presentationLimiter: new cadence.PresentationLimiter(), ...cadence, runtimeOptions: {limitPresentationTo60},
      TICK: 1000 / 60, meter: {frame() {}}, loadingScreen: {advance() {}, renderOverlay() {}},
      ready: true, busy: false, session: null, model: {actions: [], state: {scene: 'playing'}},
      profile: {settings: {keyMap: {}}}, keyDown: () => false, previousPadUI: 0, logicalStep: 1000 / 60,
      captureThisTick: false, launched: false, multiplayer: null,
      tick() { ticks++; if (context.captureThisTick) captured = ticks; },
      present() { pictures.push(captured); }, requestAnimationFrame() {}, fail(error) { throw error; },
    };
    bind(context, 'interpolateGamePresentation', 'frame');
    return {context, pictures, ticks: () => ticks};
  }

  check('legacy browser loop keeps 60 Hz logic at 60, 120 and 144 Hz', () => {
    for (const hz of [60, 120, 144]) for (const limited of [false, true]) {
      const {context, pictures, ticks} = browserLoop(limited);
      for (let index = 1; index <= hz * 10; index++) context.frame(index * 1000 / hz);
      assert.ok(Math.abs(ticks() - 600) <= 1, `${hz} Hz limit ${limited}: ${ticks()} logic steps`);
      if (limited) assert.ok(Math.abs(pictures.length - 600) <= 1);
      else {
        assert.equal(pictures.length, hz * 10);
        assert.equal(context.interpolateGamePresentation(), hz > 60);
      }
      context.backgrounded = true;
      context.frame(20_000);
      assert.equal(context.accumulator, 0);
      context.backgrounded = false;
      context.frame(20_001);
      assert.ok(Math.abs(ticks() - 600) <= 1);
    }
  });

  check('a long browser frame presents the latest completed tick', () => {
    for (const interval of [150, 200, 250]) {
      const {context, pictures, ticks} = browserLoop(false);
      for (let n = 1; n <= 60; n++) {
        const before = ticks();
        context.frame(n * interval);
        assert.ok(ticks() > before);
        assert.equal(pictures.length, n);
        assert.equal(pictures.at(-1), ticks(), `${interval} ms frame ${n}`);
      }
    }
  });

  if (variant !== 'multiplayer') continue;
  const {TitleScenes} = await import(new URL('src/title-scenes.mjs', entry));
  check('room preview animates for minutes without loading a demo', () => {
    const model = new TitleScenes();
    let presentations = 0;
    const context = {roomPreview: true, model, presentation: {tick() { presentations++; }}};
    bind(context, 'tick');
    model.idleFrames = 1799;
    for (let frame = 0; frame < 60 * 180; frame++) {
      context.tick();
      assert.equal(model.state.scene, 'title');
      assert.ok(!model.actions.some(action => action.type === 'demo'));
    }
    assert.equal(presentations, 60 * 180);
    assert.equal(model.state.age, 60 * 180);
    model.enter('demo', 0, {readyAt: 0});
    context.tick();
    assert.equal(model.state.scene, 'title');
  });

  check('room Start cannot announce gameplay while its native launch is pending', async () => {
    const pending = Promise.withResolvers(), scenes = [];
    const context = {
      terminated: false, multiplayer: {active: false, launch: () => pending.promise}, initializeMultiplayer: async () => {},
      runtimeOptions: {}, multiplayerResult: false, roomPreview: true, launched: false, firstFrame: true, launchSerial: 0,
      clearKeys() {}, model: {enter: scene => scenes.push(scene), actions: []}, audio: {},
      core: {_th12_music_serial: () => 1}, stageMusic: {1: 'stage1'}, session: {stage: 1},
      playMusic: async () => {}, captureGamePresentation() {}, emit() {}, localization: {language: 'ja'},
      renderer: {spellWallClock: {reset() {}}}, console,
    };
    bind(context, 'launchRuntime');
    const launch = context.launchRuntime({launchSerial: 4});
    await settle();
    assert.equal(context.launched, false);
    assert.equal(context.launchSerial, 4);
    pending.resolve();
    await launch;
    assert.equal(context.launched, true);
    assert.deepEqual(scenes, ['playing']);
  });
}
