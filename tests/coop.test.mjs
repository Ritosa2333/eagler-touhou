import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';

const harness = process.env.TH16_HARNESS ?? resolve(import.meta.dirname, 'build/harness');
const dat = process.env.TH16_DAT ?? resolve(import.meta.dirname, '../../../games/th16/original/th16.dat');

for (const count of [2, 3]) {
  test(`th16 ${count}P | 原生 HUD、独立季节、共享得分与残机和炸弹拾取、伤害与出局`, {
    skip: !existsSync(dat) && 'original th16.dat not present',
  }, () => {
    assert.equal(execFileSync(harness, ['coop', dat, String(count)], {encoding: 'utf8'}).trim(), 'ok');
  });
  test(`th16 ${count}P | 推把、独立结局和多人录像读写`, {
    skip: !existsSync(dat) && 'original th16.dat not present',
  }, () => {
    const directory = mkdtempSync(resolve(tmpdir(), 'th16mp-'));
    try {
      mkdirSync(resolve(directory, 'replay'));
      assert.equal(execFileSync(harness, ['coop-session', dat, String(count), directory], {encoding: 'utf8'}).trim(), 'ok');
      assert.deepEqual(readdirSync(resolve(directory, 'replay')).sort(), ['th16mp_01.rpy', 'th16mp_02.rpy']);
    } finally {
      rmSync(directory, {recursive: true, force: true});
    }
  });
}
