import {FireControl} from './fire-control.js';
import {unpackTouch} from './touch-input.js';
import {createVersusPause} from './native-versus-pause.mjs';

// A spectator already has the four native arguments but still needs the
// confirmed touch and focus state applied alongside them.
export function applyMatchControls(engine, options, inputs) {
  inputs.forEach((value, seat) => {
    const t = unpackTouch(value);
    engine._th03_classic_touch?.(seat, t.active, t.begin || false, t.unlimited, t.x, t.y);
  });
  const focus = inputs.map(bits => options.focus !== false && !!(bits & 64));
  engine._th03_classic_assist_pair(...focus);
  return focus;
}

// Advance once per simulated frame, including re-simulation. Keep the room
// frame number as the rapid-fire clock even across menu pauses.
export function createMatchInput(engine, options) {
  const pause = createVersusPause(options);
  if (engine._th03_classic_prepare_pair) {
    const readMenu = () => {
      const at = engine._th03_classic_menu() >>> 2;
      const [owner, choice, allowed] = engine.HEAP32.subarray(at, at + 3);
      pause.restore({owner: owner < 0 ? null : owner, choice, allowed: !!allowed, previous: [0, 0]});
    };
    return {
      pause,
      capture() { return null; }, // Captured in th03_classic_capture.
      restore: readMenu,
      prepare(pair, frame) {
        const at = engine._th03_classic_prepare_pair(pair[0], pair[1], frame,
          engine._th03_classic_scene(), engine._th03_classic_surrender_allowed(), !!options.restartVote) >>> 2;
        const native = Array.from(engine.HEAP32.subarray(at, at + 4));
        const [seat, result, restart] = engine.HEAP32.subarray(at + 4, at + 7);
        readMenu();
        if (pause.state.owner !== null) {
          const menu = restart ? {paused: true, restartRequested: true, seat} : {paused: true};
          return {menu, native: null, focus: [false, false]};
        }
        const menu = result ? {paused: false, resumed: true, seat, result} : {paused: false};
        const surrender = result > 1 ? [seat, result === 3] : undefined;
        if (surrender) engine._th03_classic_surrender(...surrender);
        const appliedInputs = result ? [0, 0] : [...pair];
        const focus = applyMatchControls(engine, options, appliedInputs);
        return {menu, native, appliedInputs, focus, surrender};
      },
    };
  }
  // Standalone pages can still supply a pre-migration classic.js.
  const fire = [new FireControl(), new FireControl()];
  return {
    pause,
    capture() {
      return {fire: fire.map(item => ({...item.state})), pause: pause.capture()};
    },
    restore(snapshot) {
      fire.forEach((item, seat) => { item.state = {...snapshot.fire[seat]}; });
      pause.restore(snapshot.pause);
    },
    prepare(pair, frame) {
      const scene = engine._th03_classic_scene?.() ?? 9;
      const menu = pause.advance(pair, scene, engine._th03_classic_surrender_allowed?.() ?? true);
      if (menu.paused || menu.resumed) fire.forEach(item => item.reset());
      if (menu.paused) return {menu, native: null, focus: [false, false]};
      const surrender = menu.resumed && menu.result > 1 ? [menu.seat, menu.result === 3] : undefined;
      if (surrender) engine._th03_classic_surrender?.(...surrender);
      const appliedInputs = menu.resumed ? [0, 0] : [...pair];
      const focus = applyMatchControls(engine, options, appliedInputs);
      const [first, second] = appliedInputs.map((bits, seat) => {
        const rapid = !!(bits & 512), charge = !!(bits & 32);
        const shot = scene === 3
          ? fire[seat].selection(rapid, charge)
          : fire[seat].sample(rapid, charge, frame * 1000 / 60, !(bits & 1024));
        return (bits & 31) | (shot ? 32 : 0);
      });
      const system = first | (scene !== 9 && (appliedInputs[0] & 128) ? 0x1000 : 0)
        | (appliedInputs[0] & 256 ? 0x2000 : 0);
      const charge = (appliedInputs[0] & 32 ? 1 : 0) | (appliedInputs[1] & 32 ? 2 : 0);
      return {menu, native: [first, second, system, charge], appliedInputs, focus, surrender};
    },
  };
}
