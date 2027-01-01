import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';

const harness = process.env.TH16_HARNESS ?? resolve(import.meta.dirname, 'build/harness');
const dat = process.env.TH16_DAT ?? resolve(import.meta.dirname, '../../../games/th16/original/th16.dat');

test('th16 | 联机节拍在半帧边界稳定推进，高刷追帧不合并绘制', () => {
  const steps = times => execFileSync(harness, ['room-clock', ...times.map(String)], {encoding: 'utf8'})
    .trim().split(',').map(Number);
  // 一次延迟后连续准时回调，在 1.5 帧边界两侧抖动。
  assert.deepEqual(steps([0, 0.0249, 0.0417, 0.0583, 0.0751, 0.0916]), [1, 1, 1, 1, 1, 1]);
  for (const hz of [60, 120, 144, 240]) {
    const ticks = steps(Array.from({length: hz * 2 + 1}, (_, i) => Math.round(i * 10000 / hz) / 10000));
    assert.equal(ticks.reduce((a, b) => a + b), 121);
    assert.equal(Math.max(...ticks), 1);
  }
  // 分别漏掉约 10 和 12 个逻辑帧。高刷恢复后每次最多出一帧，一秒内追回停顿。
  for (const resume of [40, 49]) {
    const ticks = steps([0, 1 / 240, ...Array.from({length: 241 - resume}, (_, i) => (resume + i) / 240)]);
    assert.equal(ticks.reduce((a, b) => a + b), 61);
    assert.equal(Math.max(...ticks), 1);
  }
  assert.deepEqual(steps([0, 0.0042, 0.0375, 0.0417, 0.0458, 2]), [1, 0, 1, 1, 0, 1]);
  // 高刷落后三步才预送触点，追平后恢复空闲采样。休眠后首次刷新恢复常规采样。
  const sampling = times => execFileSync(harness, ['room-clock', '--sampling', ...times.map(String)],
    {encoding: 'utf8'}).trim().split(',');
  assert.deepEqual(sampling([0, 0.0042, 0.0708, 0.075, 0.0792, 0.0833, 0.0875, 0.0917, 2]),
    ['regular', 'idle', 'catch-up', 'fast', 'fast', 'fast', 'fast', 'idle', 'regular']);
  assert.deepEqual(sampling([0, 0.0167, 0.1]), ['regular', 'regular', 'regular']);
  for (const hz of [30, 45, 60]) {
    const times = Array.from({length: hz * 2 + 1}, (_, i) => String(i / hz));
    const ticks = execFileSync(harness, ['room-clock', '--predicted', ...times], {encoding: 'utf8'})
      .trim().split(',').map(Number);
    const total = ticks.reduce((a, b) => a + b);
    assert.equal(total, hz === 60 ? 121 : 120, `${hz} Hz 战斗仅保留最后一帧等待确认`);
  }
});

test('th16 | 多人录像定位到首卡结算时，计时、画面、曲目和战斗状态与顺播一致', {
  skip: !existsSync(dat) && 'original th16.dat not present',
}, () => {
  const directory = mkdtempSync(resolve(tmpdir(), 'th16mp-'));
  try {
    mkdirSync(resolve(directory, 'replay'));
    const result = execFileSync(harness, ['coop-playback', dat, directory], {encoding: 'utf8'}).trim().split(/\r?\n/);
    assert.equal(result.length, 2);
    assert.match(result[0], /^1501 4809134 \d+ \d+ \d+ th16_03\.wav /);
    assert.equal(result[1], result[0]);
  } finally {
    rmSync(directory, {recursive: true, force: true});
  }
});

for (const count of [2, 3]) {
  test(`th16 ${count}P | 自机狙按发射点选择最近的可操作玩家，被弹和复活时重新选人`, {
    skip: !existsSync(dat) && 'original th16.dat not present',
  }, () => {
    assert.equal(execFileSync(harness, ['coop-aim', dat, String(count)], {encoding: 'utf8'}).trim(), 'ok');
  });
  for (let seat = 1; seat <= count; ++seat) test(`th16 ${count}P | ${seat}P 出局跨面续关，放炸弹后激光和秋季子机跟随自机`, {
    skip: !existsSync(dat) && 'original th16.dat not present',
  }, () => {
    assert.equal(execFileSync(harness, ['coop-continue', dat, String(count), String(seat)], {encoding: 'utf8'}).trim(), 'ok');
  });
  test(`th16 ${count}P | 判定点跟随视角，淡化队友子机、射弹和炸弹光圈`, {
    skip: !existsSync(dat) && 'original th16.dat not present',
  }, () => {
    assert.equal(execFileSync(harness, ['coop-visuals', dat, String(count)], {encoding: 'utf8'}).trim(), 'ok');
  });
  test(`th16 ${count}P | 季节道具独立显示、拾取、擦弹与伤害分配`, {
    skip: !existsSync(dat) && 'original th16.dat not present',
  }, () => {
    assert.equal(execFileSync(harness, ['coop-season', dat, String(count)], {encoding: 'utf8'}).trim(), 'ok');
  });
  test(`th16 ${count}P | 按席位增加火力、自动收点、转赠与救援`, {
    skip: !existsSync(dat) && 'original th16.dat not present',
  }, () => {
    assert.equal(execFileSync(harness, ['coop-items', dat, String(count)], {encoding: 'utf8'}).trim(), 'ok');
  });
  test(`th16 ${count}P | 原生 HUD、独立季节、共享得分与残机和炸弹拾取、伤害与出局`, {
    skip: !existsSync(dat) && 'original th16.dat not present',
  }, () => {
    assert.equal(execFileSync(harness, ['coop', dat, String(count)], {encoding: 'utf8'}).trim(), 'ok');
  });
  for (const [command, label, slots] of [
    ['coop-session', '推把、独立结局和多人录像读写', ['th16mp_01.rpy', 'th16mp_02.rpy']],
    ['coop-rollback', '回滚、弹种切换、插值、季节解放与挑战模式的被弹和录像规则', ['th16mp_01.rpy']],
  ]) test(`th16 ${count}P | ${label}`, {
    skip: !existsSync(dat) && 'original th16.dat not present',
  }, () => {
    const directory = mkdtempSync(resolve(tmpdir(), 'th16mp-'));
    try {
      mkdirSync(resolve(directory, 'replay'));
      assert.equal(execFileSync(harness, [command, dat, String(count), directory], {encoding: 'utf8'}).trim(), 'ok');
      assert.deepEqual(readdirSync(resolve(directory, 'replay')).sort(), slots);
    } finally {
      rmSync(directory, {recursive: true, force: true});
    }
  });
}
