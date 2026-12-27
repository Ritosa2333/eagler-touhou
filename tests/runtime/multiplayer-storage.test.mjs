import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {test} from 'node:test';
import {pathToFileURL} from 'node:url';
import {root, targets} from '../../tools/ports/inputs.mjs';

const {IDBFactory} = createRequire(resolve(root, 'launcher/package.json'))('fake-indexeddb');

function seed(db, name, records) {
  return new Promise((accept, reject) => {
    const request = db.open(name, 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore('files');
      for (const [key, bytes] of Object.entries(records)) store.put(Uint8Array.from(bytes), key);
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      request.result.close();
      accept();
    };
  });
}

function storage() {
  const events = [], files = new Map();
  return {
    events, files, idbfs: {},
    beforeMount: () => events.push('beforeMount'),
    sync: async populate => events.push(['sync', populate]),
    filesystem: {
      mkdirTree: path => events.push(['mkdir', path]),
      mount: (_, options, path) => events.push(['mount', path]),
      analyzePath: path => ({exists: files.has(path)}),
      writeFile: (path, bytes) => files.set(path, Array.from(bytes)),
    },
  };
}

for (const game of ['th08', 'th10']) {
  const [mp] = targets({game, variant: 'multiplayer'});
  const module = resolve(root, mp.directory, 'web/sdl-runtime/save-storage.mjs');
  const {initializeSaveStorage, migrateLegacySaves} = await import(pathToFileURL(module));
  const normal = '/saves' + game;
  const online = normal + '-multiplayer';
  const score = game === 'th08' ? 'score.dat' : 'scoreth10.dat';
  const replay = game === 'th08' ? 'th8' : 'th10';

  test(game + ' opens the room before accepting hosted keys and releases a repeated key once', () => {
    execFileSync(process.execPath, [resolve(import.meta.dirname, 'room-shell.mjs'), game],
      {windowsHide: true, timeout: 20000, stdio: 'inherit'});
  });

  test(game + ' rejects a mismatched save mode before mounting anything', async () => {
    for (const [runtimeVariant, compiled] of [['preview', 0], ['multiplayer', 0], ['normal', 1]]) {
      const io = storage();
      await assert.rejects(initializeSaveStorage({
        ...io, game, runtimeVariant, setCompiledVariant: value => Number(value === compiled),
      }), runtimeVariant === 'preview' ? /Unsupported runtimeVariant/ : /Runtime variant mismatch/);
      assert.deepEqual(io.events, []);
    }
  });

  test(game + ' multiplayer mounts its own saves and never reads legacy storage', async () => {
    const io = storage();
    const profile = await initializeSaveStorage({...io, game, runtimeVariant: 'multiplayer',
      setCompiledVariant: value => Number(value === 1)});
    assert.deepEqual(io.events, ['beforeMount', ['mkdir', online], ['mount', online], ['sync', true]]);
    assert.equal(profile.namespace, online);
    assert.equal(profile.relativeSave('replay/' + replay + '_02.rpyx'), 'replay/' + replay + '_02.rpyx');
    const indexedDB = new Proxy({}, {get() { assert.fail('Multiplayer opened the ordinary save database'); }});
    const prefix = game === 'th08' ? '' : '/jp';
    assert.equal(profile.relativeSave(online + prefix + '/' + score), score);
    if (game === 'th10') assert.equal(profile.relativeSave(online + '/jp/scoreth10c.dat'), 'scoreth10c.dat');
    assert.throws(() => profile.relativeSave(normal + prefix + '/' + score), /different runtime variant/);
    io.events.length = 0;
    assert.equal(await migrateLegacySaves(profile, {...io, indexedDB}), false);
    assert.deepEqual(io.events, []);
    assert.equal(io.files.size, 0);
  });

  test(game + ' legacy save reader keeps existing data and migrates valid files once', async () => {
    const io = storage();
    const profile = await initializeSaveStorage({...io, game, setCompiledVariant: value => Number(value === 0)});
    assert.deepEqual(io.events, ['beforeMount', ['mkdir', normal], ['mount', normal], ['sync', true]]);
    assert.equal(profile.variant, 'normal');
    assert.equal(profile.namespace, normal);
    const prefix = game === 'th08' ? normal : normal + '/jp';
    assert.equal(profile.root('jp'), prefix);
    assert.throws(() => profile.relativeSave(online + '/' + score), /different runtime variant/);
    assert.throws(() => profile.relativeSave('../' + score), /Invalid save path/);
    const recording = 'replay/' + replay + '_01.rpy';
    assert.equal(profile.relativeSave(prefix + '/' + recording.toUpperCase()), recording);
    const indexedDB = new IDBFactory();
    const database = game === 'th08' ? 'th08-native-1.00d' : 'th10-1.00a-jp';
    const config = game + '.cfg';
    io.files.set(prefix + '/' + config, [9]);
    await seed(indexedDB, database, {
      [score]: [1, 2], [config]: [3], [recording]: [4], [online + '/' + score]: [5],
    });
    if (game === 'th10') await seed(indexedDB, 'th10-1.00a-chs', {'scoreth10c.dat': [5, 6]});
    io.events.length = 0;
    const copied = [];
    const importReplayName = path => { copied.push(path); return path; };
    assert.equal(await migrateLegacySaves(profile, {...io, indexedDB, importReplayName}), true);
    assert.deepEqual(io.files.get(prefix + '/' + score), [1, 2]);
    assert.deepEqual(io.files.get(prefix + '/' + config), [9]);
    assert.deepEqual(io.files.get(prefix + '/' + recording), [4]);
    assert.equal(io.files.has(online + '/' + score), false);
    assert.deepEqual(copied.sort(), [config, recording, score, ...(game === 'th10' ? ['scoreth10c.dat'] : [])].sort());
    if (game === 'th10') assert.deepEqual(io.files.get(normal + '/chs/scoreth10c.dat'), [5, 6]);
    assert.equal(io.files.has(normal + '/.migration-v3'), true);
    assert.deepEqual(io.events.filter(([op]) => op === 'sync'), [['sync', false]]);
    const completed = new Proxy({}, {get() { assert.fail('Migration ran twice'); }});
    assert.equal(await migrateLegacySaves(profile, {...io, indexedDB: completed, importReplayName}), false);
  });

  if (game === 'th10') test('th10 hint files stay within the selected mode and language', async () => {
    for (const [variant, base, other] of [['normal', normal, online], ['multiplayer', online, normal]]) {
      const profile = await initializeSaveStorage({...storage(), game, runtimeVariant: variant,
        setCompiledVariant: value => Number(value === Number(variant === 'multiplayer'))});
      for (const lang of ['jp', 'chs']) {
        assert.equal(profile.root(lang), base + '/' + lang);
        for (const name of ['hint/hint_user.txt', 'hint/hint_auto.txt']) {
          assert.equal(profile.relativeSave(profile.root(lang) + '/' + name), name);
          assert.throws(() => profile.relativeSave(other + '/' + lang + '/' + name), /different runtime variant/);
        }
      }
      assert.throws(() => profile.root('fr'), /Invalid save language/);
      for (const path of ['hint/../th10.cfg', 'hint/other.txt']) assert.throws(() => profile.relativeSave(path), /Invalid save path/);
    }
  });
}
