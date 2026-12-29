import assert from "node:assert/strict";
import test from "node:test";
import { createKeyOwners } from "../../../ports/thsss/THSSS.Browser/wwwroot/host/input/key-owners.mjs";
import { createTouchBridge } from "../../../ports/thsss/THSSS.Browser/wwwroot/host/input/touch-bridge.mjs";

function harness(options = {}, surface = "play", viewport) {
  const sent = [];
  const keys = createKeyOwners((name, down) => sent.push([name, down]));
  const shifts = [];
  const scene = { value: surface };
  let clock = 0;
  let acceptShift = true;
  const bridge = createTouchBridge({
    keys,
    surface: () => scene.value,
    options: () => options,
    viewport,
    shift(x, y, unlimited) {
      shifts.push([x, y, !!unlimited]);
      return acceptShift;
    },
    now: () => clock,
  });
  return {
    sent,
    shifts,
    keys,
    bridge,
    at(value) { clock = value; },
    scene,
    setAcceptShift(value) { acceptShift = value; },
  };
}

test("the fire latch holds Z only on a reported play surface", () => {
  const menu = harness({}, "menu");
  menu.bridge.controls({ fireEnabled: true, focusEnabled: false, bombSerial: 0, escapeSerial: 0, joystickX: 0, joystickY: 0 });
  assert.equal(menu.keys.isDown("Z"), false);
  const unknown = harness({}, null);
  unknown.bridge.controls({ fireEnabled: true, focusEnabled: false, bombSerial: 0, escapeSerial: 0, joystickX: 0, joystickY: 0 });
  assert.equal(unknown.keys.isDown("Z"), false);
});

test("shooting stays on until the fire latch is cleared", () => {
  const { bridge, keys, sent } = harness();
  bridge.controls({ fireEnabled: true, focusEnabled: false, bombSerial: 0, escapeSerial: 0, joystickX: 0, joystickY: 0 });
  bridge.direct({ type: "up", id: 1, x: 0.5, y: 0.5 });
  bridge.presented();
  assert.equal(keys.isDown("Z"), true);
  bridge.controls({ fireEnabled: false, focusEnabled: false, bombSerial: 0, escapeSerial: 0, joystickX: 0, joystickY: 0 });
  assert.equal(keys.isDown("Z"), false);
  assert.deepEqual(sent.filter(([name]) => name === "Z"), [["Z", true], ["Z", false]]);
  const resumed = harness();
  resumed.bridge.controls({ fireEnabled: true, focusEnabled: false, bombSerial: 0, escapeSerial: 0, joystickX: 0, joystickY: 0 });
  resumed.scene.value = "menu";
  resumed.bridge.presented();
  assert.equal(resumed.keys.isDown("Z"), false);
  resumed.scene.value = "play";
  resumed.bridge.presented();
  assert.equal(resumed.keys.isDown("Z"), true);
});

test("a launcher fire toggle does not shoot with touch controls disabled", () => {
  const { bridge, keys } = harness({ touchEnabled: false });
  bridge.controls({ fireEnabled: true, bombSerial: 0, escapeSerial: 0 });
  bridge.presented();
  assert.equal(keys.isDown("Z"), false);
});

test("disabled touch controls do not shift the ship from a play drag", () => {
  const play = harness({ touchEnabled: false, touchMovementMode: "touch", touchSensitivity: 100 });
  play.bridge.direct({ type: "down", id: 1, x: 0.2, y: 0.5 });
  play.bridge.direct({ type: "move", id: 1, x: 0.35, y: 0.5 });
  play.bridge.presented();
  assert.equal(play.shifts.length, 0);
});

test("a play drag shifts along the path and clears on lift", () => {
  const play = harness({ touchMovementMode: "touch", touchSensitivity: 100 });
  play.bridge.direct({ type: "down", id: 1, x: 0.2, y: 0.5 });
  play.bridge.direct({ type: "move", id: 1, x: 0.22, y: 0.5 });
  play.bridge.presented();
  assert.equal(play.shifts.length, 1);
  assert.ok(play.shifts[0][0] > 0);
  assert.equal(play.keys.isDown("Right"), false);
  play.bridge.direct({ type: "up", id: 1, x: 0.22, y: 0.5 });
  play.bridge.presented();
  assert.equal(play.shifts.length, 1);
});

test("equal screen drags have equal sensitivity in every playfield direction", () => {
  for (const [width, height] of [[390, 720], [920, 420], [640, 480]]) {
    const fit = Math.min(width / 640, height / 480);
    for (const mode of ["touch", "touch-unlimited"]) {
      for (const focus of [false, true]) {
        const { bridge, shifts } = harness({ touchMovementMode: mode, touchSensitivity: 100 }, "play", () => ({ width, height }));
        bridge.controls({ focusEnabled: focus });
        for (const [dx, dy] of [[1, 0], [0, 1], [1, 1]]) {
          const x = 0.5 + dx / width;
          const y = 0.5 + dy / height;
          bridge.direct({ type: "down", id: 1, x: 0.5, y: 0.5 });
          bridge.direct({ type: "move", id: 1, x, y });
          bridge.presented();
          bridge.finishStep();
          bridge.direct({ type: "up", id: 1, x, y });
          const [actualX, actualY] = shifts.at(-1);
          const scale = (focus && mode === "touch" ? 2 / 4.5 : 1) / fit;
          assert.ok(Math.abs(actualX - dx * scale) < 0.001);
          assert.ok(Math.abs(actualY - dy * scale) < 0.001);
        }
        assert.equal(shifts.length, 3);
      }
    }
  }
});

test("menu swipe thresholds use the same screen distance on both axes", () => {
  const [width, height] = [390, 720];
  const { bridge, keys } = harness({}, "menu", () => ({ width, height }));
  bridge.direct({ type: "down", id: 1, x: 0.5, y: 0.5 });
  bridge.direct({ type: "move", id: 1, x: 0.5 + 16 / width, y: 0.5 });
  assert.equal(keys.isDown("Right"), true);
  bridge.direct({ type: "move", id: 1, x: 0.5, y: 0.5 + 16 / height });
  assert.equal(keys.isDown("Right"), false);
  assert.equal(keys.isDown("Down"), true);
});

test("focused drags reverse off a wall on the next step while still moving along it", () => {
  for (const direction of [-1, 1]) {
    const keys = createKeyOwners(() => {});
    const position = { x: direction < 0 ? 0 : 640, y: 200 };
    const moves = [];
    let blocked = null;
    const bridge = createTouchBridge({
      keys,
      surface: () => "play",
      options: () => ({ touchMovementMode: "touch", touchSensitivity: 100 }),
      shift(x, y) {
        moves.push(x);
        const nextX = Math.max(0, Math.min(640, position.x + x));
        blocked = { x: x - (nextX - position.x), y: 0 };
        position.x = nextX;
        position.y += y;
        return true;
      },
      residual() {
        const current = blocked;
        blocked = null;
        return current;
      },
    });
    const frame = () => {
      bridge.presented();
      bridge.finishStep();
    };
    bridge.controls({ focusEnabled: true });
    const wall = position.x;
    bridge.direct({ type: "down", id: 1, x: 0.5, y: 0.5 });
    bridge.direct({ type: "move", id: 1, x: 0.5 + direction * 0.25, y: 0.6 });
    frame();
    assert.equal(position.x, wall);
    assert.ok(position.y > 200);
    const y = position.y;
    frame();
    assert.equal(moves.at(-1), 0);
    assert.ok(position.y > y);
    bridge.direct({ type: "move", id: 1, x: 0.5 + direction * 0.24, y: 0.6 });
    const beforeReverse = { ...position };
    frame();
    assert.ok((position.x - wall) * direction < 0);
    assert.ok(Math.hypot(position.x - beforeReverse.x, position.y - beforeReverse.y) <= 2.00001);
  }
});

test("touch sensitivity scales a one-pixel drag within the shared 100-300 range", () => {
  for (const touchSensitivity of [100, 150, 300, 50, 350]) {
    const { bridge, shifts } = harness({ touchMovementMode: "touch", touchSensitivity });
    bridge.direct({ type: "down", id: 1, x: 0.5, y: 0.5 });
    bridge.direct({ type: "move", id: 1, x: 0.5 + 1 / 640, y: 0.5 });
    bridge.presented();
    assert.equal(shifts.length, 1);
    const dx = shifts[0][0];
    if (touchSensitivity >= 100 && touchSensitivity <= 300) {
      assert.ok(Math.abs(dx - touchSensitivity / 100) < 0.001);
    } else {
      assert.ok(dx >= 0.999 && dx <= 3.001);
    }
  }
});

test("a directional stick synthesizes arrow keys and free stick shifts at plane speed", () => {
  const stick = harness({ touchMovementMode: "joystick" });
  stick.bridge.controls({ fireEnabled: false, focusEnabled: false, bombSerial: 0, escapeSerial: 0, joystickX: 32767, joystickY: 0 });
  stick.bridge.presented();
  assert.equal(stick.shifts.length, 0);
  assert.equal(stick.keys.isDown("Right"), true);
  assert.equal(stick.keys.isDown("Left"), false);

  const free = harness({ touchMovementMode: "joystick-free" });
  free.bridge.controls({ fireEnabled: false, focusEnabled: false, bombSerial: 0, escapeSerial: 0, joystickX: 23170, joystickY: 23170 });
  free.bridge.presented();
  assert.equal(free.shifts.length, 1);
  assert.ok(free.shifts[0][0] > 0);
  assert.ok(free.shifts[0][1] > 0);
  assert.equal(free.shifts[0][2], false);
  assert.equal(free.keys.isDown("Right"), false);
  assert.equal(free.keys.isDown("Down"), false);
});

test("menu and dialogue surfaces keep stick arrows for UI navigation", () => {
  for (const mode of ["joystick", "joystick-free"]) {
    const menu = harness({ touchMovementMode: mode }, "menu");
    menu.bridge.controls({ fireEnabled: false, focusEnabled: false, bombSerial: 0, escapeSerial: 0, joystickX: 32767, joystickY: 0 });
    menu.bridge.presented();
    assert.equal(menu.shifts.length, 0);
    assert.equal(menu.keys.isDown("Right"), true);
    assert.equal(menu.keys.isDown("Left"), false);

    const dialogue = harness({ touchMovementMode: mode }, "dialogue");
    dialogue.bridge.controls({ fireEnabled: false, focusEnabled: false, bombSerial: 0, escapeSerial: 0, joystickX: 0, joystickY: -32767 });
    dialogue.bridge.presented();
    assert.equal(dialogue.shifts.length, 0);
    assert.equal(dialogue.keys.isDown("Up"), true);
    assert.equal(dialogue.keys.isDown("Down"), false);
  }
});

test("joystick modes keep menu direct-touch and never shift the ship from a play drag", () => {
  for (const mode of ["joystick", "joystick-free"]) {
    const menu = harness({ touchMovementMode: mode }, "menu");
    menu.bridge.controls({ fireEnabled: false, focusEnabled: false, bombSerial: 0, escapeSerial: 0, joystickX: 0, joystickY: 0 });
    menu.bridge.direct({ type: "down", id: 1, x: 0.5, y: 0.5 });
    menu.bridge.direct({ type: "move", id: 1, x: 0.5, y: 0.7 });
    menu.bridge.presented();
    assert.equal(menu.keys.isDown("Down"), true);
    assert.equal(menu.shifts.length, 0);
    menu.bridge.direct({ type: "up", id: 1, x: 0.5, y: 0.7 });
    assert.equal(menu.keys.isDown("Down"), false);

    menu.at(1000);
    menu.bridge.direct({ type: "down", id: 2, x: 0.2, y: 0.2 });
    menu.at(1100);
    menu.bridge.direct({ type: "up", id: 2, x: 0.2, y: 0.2 });
    assert.equal(menu.keys.isDown("Z"), true);
    menu.bridge.presented();
    menu.bridge.presented();
    assert.equal(menu.keys.isDown("Z"), false);

    const play = harness({ touchMovementMode: mode }, "play");
    play.bridge.controls({ fireEnabled: false, focusEnabled: false, bombSerial: 0, escapeSerial: 0, joystickX: 0, joystickY: 0 });
    play.bridge.direct({ type: "down", id: 1, x: 0.2, y: 0.5 });
    play.bridge.direct({ type: "move", id: 1, x: 0.6, y: 0.5 });
    play.bridge.presented();
    assert.equal(play.shifts.length, 0);
  }
});

test("a rejected shift keeps the queued drag for the next movable frame", () => {
  const play = harness({ touchMovementMode: "touch", touchSensitivity: 100 });
  play.bridge.direct({ type: "down", id: 1, x: 0.2, y: 0.5 });
  play.bridge.direct({ type: "move", id: 1, x: 0.22, y: 0.5 });
  play.setAcceptShift(false);
  play.bridge.presented();
  assert.equal(play.shifts.length, 1);
  play.setAcceptShift(true);
  play.bridge.presented();
  assert.equal(play.shifts.length, 2);
  assert.ok(play.shifts[1][0] > 0);
});

test("a screen tap confirms once and does not hold Z", () => {
  const unknown = harness({ touchMovementMode: "touch" }, null);
  unknown.bridge.controls({ fireEnabled: true, focusEnabled: false, bombSerial: 0, escapeSerial: 0, joystickX: 0, joystickY: 0 });
  assert.equal(unknown.keys.isDown("Z"), false);
  unknown.bridge.direct({ type: "down", id: 1, x: 0.4, y: 0.4 });
  unknown.at(40);
  unknown.bridge.direct({ type: "up", id: 1, x: 0.4, y: 0.4 });
  assert.equal(unknown.keys.isDown("Z"), true);
  // First presented keeps the edge for the game frame; the next clears it.
  unknown.bridge.presented();
  assert.equal(unknown.keys.isDown("Z"), true);
  unknown.bridge.presented();
  assert.equal(unknown.keys.isDown("Z"), false);

  const play = harness({ touchMovementMode: "touch" }, "play");
  play.bridge.controls({ fireEnabled: true, focusEnabled: false, bombSerial: 0, escapeSerial: 0, joystickX: 0, joystickY: 0 });
  play.bridge.direct({ type: "down", id: 1, x: 0.4, y: 0.4 });
  play.at(40);
  play.bridge.direct({ type: "up", id: 1, x: 0.4, y: 0.4 });
  play.bridge.presented();
  assert.equal(play.keys.isDown("Z"), true);
});

test("menu tap, swipe, and play double-tap use one edge each", () => {
  const menu = harness({ doubleTapBombEnabled: true }, "menu");
  menu.bridge.direct({ type: "down", id: 1, x: 0.5, y: 0.5 });
  menu.bridge.direct({ type: "move", id: 1, x: 0.5, y: 0.56 });
  assert.equal(menu.keys.isDown("Down"), true);
  menu.bridge.presented();
  assert.equal(menu.keys.isDown("Down"), true);
  menu.bridge.direct({ type: "move", id: 1, x: 0.5, y: 0.52 });
  assert.equal(menu.keys.isDown("Down"), false);
  menu.bridge.direct({ type: "move", id: 1, x: 0.5, y: 0.7 });
  menu.bridge.presented();
  assert.equal(menu.keys.isDown("Down"), true);
  menu.bridge.direct({ type: "up", id: 1, x: 0.5, y: 0.7 });
  assert.equal(menu.keys.isDown("Down"), false);
  assert.equal(menu.keys.isDown("Z"), false);

  menu.at(1000);
  menu.bridge.direct({ type: "down", id: 2, x: 0.2, y: 0.2 });
  menu.at(1100);
  menu.bridge.direct({ type: "up", id: 2, x: 0.2, y: 0.2 });
  assert.equal(menu.keys.isDown("Z"), true);
  menu.bridge.presented();
  assert.equal(menu.keys.isDown("Z"), true);
  menu.bridge.presented();
  assert.equal(menu.keys.isDown("Z"), false);

  const play = harness({ doubleTapBombEnabled: true, touchMovementMode: "touch" }, "play");
  play.bridge.direct({ type: "down", id: 1, x: 0.4, y: 0.4 });
  play.at(30);
  play.bridge.direct({ type: "up", id: 1, x: 0.4, y: 0.4 });
  play.at(80);
  play.bridge.direct({ type: "down", id: 2, x: 0.41, y: 0.4 });
  play.at(100);
  play.bridge.direct({ type: "up", id: 2, x: 0.41, y: 0.4 });
  assert.equal(play.keys.isDown("X"), true);
  assert.equal(play.keys.isDown("Z"), false);
  play.bridge.presented();
  assert.equal(play.keys.isDown("X"), true);
  play.bridge.presented();
  assert.equal(play.keys.isDown("X"), false);
});

test("unlimited touch places the ship when the host accepts the shift", () => {
  const { bridge, shifts, keys } = harness({ touchMovementMode: "touch-unlimited", touchSensitivity: 100 });
  bridge.direct({ type: "down", id: 1, x: 0.2, y: 0.5 });
  bridge.direct({ type: "move", id: 1, x: 0.3, y: 0.5 });
  bridge.presented();
  assert.equal(shifts.length, 1);
  assert.ok(Math.abs(shifts[0][0] - 64) < 0.001);
  assert.equal(shifts[0][1], 0);
  assert.equal(shifts[0][2], true);
  assert.equal(keys.isDown("Right"), false);
});
