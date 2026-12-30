import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';

// Match the launcher's capability check against the program under test.
// Older packages may predate the separate shell module.
export async function supportsTemporarySave(root) {
  try {
    const shell = await readFile(resolve(root, 'shell.mjs'), 'utf8');
    return /^export const temporarySaveVersion=1;$/m.test(shell);
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

export function assertSaveMount(event, temporary) {
  assert.equal(event?.event, 'ready', 'Expected runtime ready event');
  if (temporary) {
    assert.equal(event.temporarySave, true, 'Additional runtime must use a temporary save');
    assert.equal(event.temporarySaveVersion, 1, 'Unexpected temporary save protocol');
  } else {
    assert.ok(event.temporarySave === undefined || event.temporarySave === false,
      'Expected a persistent save');
  }
}

// Shared-page fixtures number epochs from one. Frames can finish in any order.
export async function assertRoomSaveMounts(page, count, {roomReturn = false} = {}) {
  const mounts = await page.evaluate(() => window.events.filter(e => e.event === 'ready'));
  for (let seat = 0; seat < count; seat++) {
    const event = mounts.find(e => e.epoch === seat + 1 && (!roomReturn || e.roomReturn));
    assertSaveMount(event, seat > 0);
  }
}
