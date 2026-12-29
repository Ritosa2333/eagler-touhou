import assert from "node:assert/strict";
import test from "node:test";

import { createKeyOwners } from "../../../ports/thsss/THSSS.Browser/wwwroot/host/input/key-owners.mjs";
import { createGamepadKeys } from "../../../ports/thsss/THSSS.Browser/wwwroot/host/input/gamepad-keys.mjs";
import { createKeyboardInputBridge } from "../../../ports/thsss/THSSS.Browser/wwwroot/host/input/keyboard-input-bridge.mjs";

function connect(t, keys, sample) {
  const session = { protocol: "eagler-touhou/1", game: "thsss", epoch: 1, origin: "http://local" };
  createKeyboardInputBridge({ ...session, ready: () => true });
  globalThis.__eaglerGamepadMapping = {
    ...session, schema: "eagler-touhou/gamepad-input/1", enabled: () => true, clear() {},
    sample: seat => seat === 0 ? sample() : -1,
  };
  t.after(() => {
    delete globalThis.__eaglerGamepadMapping;
    delete globalThis.__eaglerGamepadInputBridge;
    delete globalThis.__eaglerKeyboardInputBridge;
  });
  return createGamepadKeys({ keys });
}

test("launcher gamepad bits become the same key names as the keyboard path", t => {
  const down = new Set();
  const keys = createKeyOwners((name, pressed) => {
    if (pressed) down.add(name);
    else down.delete(name);
  }, { sampleTaps: true });
  let bits = -1;
  const pad = connect(t, keys, () => bits);

  pad.presented();
  assert.deepEqual([...down], []);

  bits = 128 | 1; // right + shoot
  pad.presented();
  assert.equal(down.has("Right"), true);
  assert.equal(down.has("Z"), true);
  assert.equal(down.has("Left"), false);
  keys.finishStep();

  bits = 16 | 4; // up + focus
  pad.presented();
  assert.equal(down.has("Right"), false);
  assert.equal(down.has("Z"), false);
  assert.equal(down.has("Up"), true);
  assert.equal(down.has("ShiftKey"), true);
  keys.finishStep();

  bits = -1;
  pad.presented();
  assert.deepEqual([...down], []);

  bits = 128;
  globalThis.__eaglerGamepadMapping.epoch++;
  pad.presented();
  assert.deepEqual([...down], []);
});

test("cancel releases pad-owned keys without touching other owners", t => {
  const events = [];
  const keys = createKeyOwners((name, pressed) => events.push([name, pressed]), { sampleTaps: true });
  keys.setKey("Right", true, "key");
  const pad = connect(t, keys, () => 128 | 1);
  pad.presented();
  assert.equal(keys.isDown("Z"), true);
  keys.finishStep();
  pad.cancel();
  assert.equal(keys.isDown("Z"), false);
  assert.equal(keys.isDown("Right"), true);
  assert.deepEqual(events.filter(([name]) => name === "Right"), [["Right", true]]);
});
