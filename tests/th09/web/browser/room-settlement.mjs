// For the optional settlement phase of the real three-client retention run.
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';

const key = (page, actor, code, keyCode, down) => page.evaluate(
  ({actor, code, keyCode, down}) => rpc(actor, 'keyboard',
    {code, key: code === 'ShiftLeft' ? 'Shift' : code === 'KeyZ' ? 'z' : code,
      location: Number(code === 'ShiftLeft'), keyCode, down}),
  {actor, code, keyCode, down});

export async function selectHandicap(page, guest) {
  // Shift + Left at character selection lowers the guest's initial health.
  // Let the game process the held keys for a full selection interval.
  await guest.waitForFunction(() => {
    const p = Module._th09_title_status() / 4, s = Module.HEAPU32;
    return s[p + 2] === 8 && s[p + 3] === 1 && s[p + 5] >= 10;
  }, {timeout:30000});
  const begin = await guest.evaluate(() => Module.HEAPU32[Module._th09_title_status() / 4]);
  await key(page, 1, 'ShiftLeft', 16, true);
  await key(page, 1, 'ArrowLeft', 37, true);
  try {
    await guest.waitForFunction(begin => Module.HEAPU32[Module._th09_title_status() / 4] >= begin + 120,
      {timeout:30000}, begin);
  } finally {
    await key(page, 1, 'ArrowLeft', 37, false);
    await key(page, 1, 'ShiftLeft', 16, false);
  }
  await delay(300);
}

export async function checkSettlement(page, frames) {
  const read = () => Promise.all(frames.map(frame => frame.evaluate(() => {
    const fs = Module.FS, root = '/savesth09mp/replay', files = [];
    if (fs.readlink('/save') !== '/savesth09mp') throw Error('Lost the multiplayer save mount');
    function visit(path) {
      for (const name of fs.readdir(path)) {
        if (name === '.' || name === '..') continue;
        const file = path + '/' + name;
        if (fs.isDir(fs.stat(file).mode)) visit(file);
        else if (/\.(?:json|rpyx?)$/.test(name)) {
          const bytes = fs.readFile(file);
          const entry = {path:file.slice(root.length + 1), bytes:bytes.length};
          if (name.endsWith('.json')) entry.match = JSON.parse(new TextDecoder().decode(bytes));
          files.push(entry);
        }
      }
    }
    if (fs.analyzePath(root).exists) visit(root);
    return files;
  })));
  const empty = await read();
  assert.deepEqual(empty, [[], [], []], 'expected clean private save directories before settlement');
  // Play to an actual result without changing a match clock or forcing a win.
  const fire = down => key(page, 0, 'KeyZ', 90, down);
  const deadline = Date.now() + 300000;
  let recordings;
  try {
    do {
      await fire(true);
      await delay(1200);
      await fire(false);
      await delay(150);
      recordings = await read();
      if (recordings.slice(0, 2).every(files => files.some(f => f.match))) break;
    } while (Date.now() < deadline);
  } finally {
    await fire(false);
  }
  assert.deepEqual(recordings[2], [], 'a spectator must not own either player recording');
  const results = recordings.slice(0, 2).map((files, side) => {
    assert.equal(files.length, 2, 'one recording and one result per player');
    const replay = files.find(file => file.path.endsWith('.rpy'));
    assert.ok(replay?.bytes > 0 && replay.path.startsWith(side ? 'P1/' : 'P2/'),
      'each player stores the replay under the opponent name');
    const {match} = files.find(file => file.path === replay.path.replace(/\.rpy$/, '.json'));
    const {frames, names, winner, roundStarts} = match;
    assert.deepEqual(names, ['P1', 'P2']);
    assert.ok([0, 1].includes(winner) && frames > 0);
    assert.ok(roundStarts.length > 1 && roundStarts[0] === 0);
    assert.ok(roundStarts.every((value, i) => value < frames && (!i || value > roundStarts[i - 1])));
    return {frames, names, winner, roundStarts};
  });
  assert.deepEqual(results[0], results[1], 'both players agree on the outcome and replay boundaries');
  return results[0];
}
