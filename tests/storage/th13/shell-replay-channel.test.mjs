import test from 'node:test';
import assert from 'node:assert/strict';
import {loadRuntime} from '../../th13/managed-runtime.mjs';
import {variants} from '../../th13/variants.mjs';

function storageFor(seed = {}) {
  const values = new Map(Object.entries(seed));
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  };
}

for (const {variant} of variants) {
  const check = (label, run) => test(variant + ' | ' + label, run);
  async function open(t, seed, core = {}) {
    const storage = storageFor(seed);
    const runtime = await loadRuntime(t, {variant, storage, core});
    const launch = async () => {
      await runtime.send('configure', {music: 'none', options: {}});
      await runtime.send('launch');
    };
    return {...runtime, storage, launch};
  }

  check('接受存档和录像文件，拒绝越界路径', async t => {
    const {send} = await open(t);
    for (const [path, normalized] of [
      ['replay/th13_07.rpyx', 'replay/th13_07.rpyx'],
      ['REPLAY/TH13_udAB12.RPY', 'replay/th13_udab12.rpy'],
      ['/savesth13/scoreth13.dat', 'scoreth13.dat'],
    ]) {
      await send('write', {path, bytes: [1]});
      assert.deepEqual((await send('read', {path: normalized})).bytes, [1]);
    }
    for (const path of ['replay/foo.rpy', 'replay/th13_123.rpy', 'replay/th13_udabc.rpy',
      'replay/sub/th13_01.rpy', 'replay/', '../replay/th13_01.rpy', 'save/th13_01.rpy',
      'replay/th13_udabcd.rpyexe', ''])
      assert.match((await send('read', {path}, false)).error, /存档路径无效/, path);
  });

  check('list 合成 scoreth13.dat 与 replay 索引', async t => {
    const {send} = await open(t, {
      'th13.scoredat': Buffer.from('SAVE!').toString('base64'),
      'th13.replays': JSON.stringify([{name: 'th13_15.rpy', size: 1234, ts: 2},
        {name: 'th13_udzz99.rpy', size: 55, ts: 3}]),
      'th13.replay.th13_15.rpy': Buffer.from('REPLAY15').toString('base64'),
    });
    assert.deepEqual((await send('list')).files,
      [{path: 'scoreth13.dat', size: 5},
               {path: 'replay/th13_15.rpy', size: 1234},
               {path: 'replay/th13_udzz99.rpy', size: 55}]);
    assert.deepEqual((await (await open(t)).send('list')).files, []);
  });

  check('replay write/read roundtrip、覆盖与 remove', async t => {
    const {send, storage} = await open(t);
    const bytes = Array.from(Buffer.from('t13r-replay-bytes'));
    await send('write', {path: 'replay/th13_15.rpy', bytes});
    assert.deepEqual((await send('read', {path: 'replay/th13_15.rpy'})).bytes, bytes);
    assert.equal(storage.getItem('th13.replay.th13_15.rpy'), Buffer.from(bytes).toString('base64'));
    const [entry] = JSON.parse(storage.getItem('th13.replays'));
    assert.equal(entry.name, 'th13_15.rpy');
    assert.equal(entry.size, bytes.length);
    assert.equal(typeof entry.ts, 'number');
    const bytes2 = Array.from(Buffer.from('t13r-replay-bytes-v2'));
    await send('write', {path: 'replay/th13_15.rpy', bytes: bytes2});
    assert.equal(JSON.parse(storage.getItem('th13.replays')).length, 1);
    assert.deepEqual((await send('read', {path: 'replay/th13_15.rpy'})).bytes, bytes2);
    assert.match((await send('read', {path: 'replay/th13_01.rpy'}, false)).error, /文件不存在/);
    await send('remove', {path: 'replay/th13_15.rpy'});
    assert.equal(storage.getItem('th13.replay.th13_15.rpy'), null);
    assert.deepEqual(JSON.parse(storage.getItem('th13.replays')), []);
    assert.match((await send('read', {path: 'replay/th13_15.rpy'}, false)).error, /文件不存在/);
    assert.match((await send('remove', {path: 'replay/th13_15.rpy'}, false)).error, /文件不存在/);
  });

  check('launched 守卫与空/超大文件拒收', async t => {
    const launched = await open(t);
    await launched.launch();
    assert.match((await launched.send('write', {path: 'replay/th13_15.rpy', bytes: [1]}, false)).error, /请先退出游戏/);
    assert.match((await launched.send('write', {path: 'scoreth13.dat', bytes: [1]}, false)).error, /请先退出游戏/);
    assert.match((await launched.send('remove', {path: 'replay/th13_15.rpy'}, false)).error, /请先退出游戏/);
    const {send} = await open(t);
    assert.match((await send('write', {path: 'replay/th13_15.rpy', bytes: []}, false)).error, /文件大小无效/);
    assert.match((await send('write', {path: 'replay/th13_15.rpy',
      bytes: new Uint8Array(64 * 1024 * 1024 + 1)}, false)).error, /文件大小无效/);
    assert.match((await send('write', {path: 'replay/th13_15.rpy',
      bytes: new Uint8Array(1024 * 1024 + 1)}, false)).error, /录像文件过大/);
    assert.match((await send('write', {path: 'th13.cfg', bytes: [1]}, false)).error, /不支持写入此文件/);
    assert.match((await send('read', {path: 'th13.cfg'}, false)).error, /文件不存在/);
  });

  check('scoreth13.dat 键迁移：写读走 th13.scoredat，旧 th13.save 仅回退读', async t => {
    const {send, storage} = await open(t);
    const save = Array.from(Buffer.from('scoredat-new-format'));
    await send('write', {path: 'scoreth13.dat', bytes: save});
    assert.equal(storage.getItem('th13.scoredat'), Buffer.from(save).toString('base64'));
    assert.deepEqual((await send('read', {path: 'scoreth13.dat'})).bytes, save);
    assert.deepEqual((await send('list')).files,
      [{path: 'scoreth13.dat', size: save.length}]);
    const {send: send2, storage: storage2} = await open(t, {'th13.save': Buffer.from('legacy-th13-save').toString('base64')});
    assert.deepEqual((await send2('read', {path: 'scoreth13.dat'})).bytes,
      Array.from(Buffer.from('legacy-th13-save')));
    assert.deepEqual((await send2('list')).files,
      [{path: 'scoreth13.dat', size: Buffer.from('legacy-th13-save').length}]);
    await send2('write', {path: 'scoreth13.dat', bytes: Array.from(Buffer.from('fresh'))});
    assert.deepEqual((await send2('read', {path: 'scoreth13.dat'})).bytes,
      Array.from(Buffer.from('fresh')));
    await send2('remove', {path: 'scoreth13.dat'});
    assert.equal(storage2.getItem('th13.scoredat'), null);
    assert.equal(storage2.getItem('th13.save'), null);
    assert.match((await send2('read', {path: 'scoreth13.dat'}, false)).error, /存档不存在/);
    assert.deepEqual((await send2('list')).files, []);
    await send2('remove', {path: 'scoreth13.dat'});
  });

  check('总量护栏：超 5MiB 逐出最旧，正写入条目不逐出', async t => {
    const {send, storage} = await open(t);
    const chunk = new Array(900 * 1024).fill(0x41);
    for (const slot of ['01', '02', '03', '04', '05', '06'])
      await send('write', {path: `replay/th13_${slot}.rpy`, bytes: chunk});
    const index = JSON.parse(storage.getItem('th13.replays'));
    assert.equal(index.length, 4);
    assert.deepEqual(index.map(entry => entry.name),
      ['th13_03.rpy', 'th13_04.rpy', 'th13_05.rpy', 'th13_06.rpy']);
    assert.equal(storage.getItem('th13.replay.th13_01.rpy'), null);
    for (const slot of ['03', '04', '05', '06'])
      assert.deepEqual((await send('read', {path: `replay/th13_${slot}.rpy`})).bytes, chunk);
  });

  check('restoreReplaysToCatalog 按索引回灌 catalog、缺 blob 跳过', async t => {
    const calls = [];
    const core = {
      _malloc: size => size,
      allocateUTF8: name => name,
      HEAPU8: {set: (bytes, ptr) => calls.push(['set', ptr, bytes.length])},
      _th13_replay_import: (ptr, size, namePtr) => {
        calls.push(['import', namePtr, size]);
        return 1;
      },
      _th13_replay_import_error: () => 0,
      UTF8ToString: () => '',
      _free: () => {},
    };
    const {launch, send, core: game} = await open(t, {
      'th13.replays': JSON.stringify([{name: 'th13_21.rpy', size: 8, ts: 1},
        {name: 'th13_07.rpy', size: 5, ts: 2}]),
      'th13.replay.th13_21.rpy': Buffer.from('replay-A').toString('base64'),
    }, core);
    await launch();
    assert.deepEqual(calls, [['set', 8, 8], ['import', 'th13_21.rpy', 8]]);
    game.onReplaySaved('TH13_04.RPY', Uint8Array.of(10, 20));
    assert.deepEqual((await send('read', {path: 'replay/th13_04.rpy'})).bytes, [10, 20]);
  });
}
