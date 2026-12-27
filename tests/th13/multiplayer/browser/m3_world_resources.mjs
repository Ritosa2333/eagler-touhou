export async function run(ctx) {
  const SEED = 47932;

  const seatState = (client, seat) =>
    client.page.evaluate(seat => JSON.parse(
      window.mod.UTF8ToString(window.mod._th13_debug_mp_seat_state(seat))), seat);
  const itemReport = client =>
    client.page.evaluate(() => window.mod.UTF8ToString(window.mod._th13_debug_item_report()));

  const openMpClient = async ({seats, characters}) =>
    ctx.openClient({kind: 'manual', seed: SEED,
                    query: `mp=${seats}&mpc=${characters.join(',')}`});

  const caseId = ctx.caseId ?? '';
  if (caseId.includes('target_all_consumers')) {
    const dual = await openMpClient({seats: 2, characters: [0, 0]});
    const single = await ctx.openClient({kind: 'manual', seed: SEED});
    try {
      const state0 = await seatState(dual, 0);
      ctx.assert(state0.seat_count === 2, `2 席会话 seat_count=${state0.seat_count}`);
      for (let frame = 0; frame < 90; ++frame) {
        const stageBefore = await dual.page.evaluate(() => window.mod._th13_debug_stage_frame());
        const okDual = await dual.page.evaluate(() => window.mod._th13_debug_frame());
        const okSingle = await single.page.evaluate(() => window.mod._th13_debug_frame());
        ctx.assert(okDual === 1 && okSingle === 1, `帧泵 ok@${frame}`);
        const stage = await dual.page.evaluate(() => window.mod._th13_debug_stage_frame());
        ctx.assert(stage === stageBefore + 1, `世界帧账 +1（${stageBefore}→${stage}）`);
        const m0 = await seatState(dual, 0), s0 = await seatState(single, 0);
        ctx.assert(m0.x === s0.x && m0.y === s0.y,
          `seat 0 轨迹一致@帧${frame}（mp=(${m0.x},${m0.y}) sp=(${s0.x},${s0.y})）`);
        ctx.assert(m0.phase === s0.phase && m0.invulnerable === s0.invulnerable,
          `seat 0 相位/无敌一致@帧${frame}`);
      }
      ctx.evidence.push('多席目标面：seat 0 与单席对照 90 帧逐帧一致');
    } finally {
      await dual.assertDelivery();
      await single.assertDelivery();
      await dual.close();
      await single.close();
    }
  } else if (caseId.includes('shared_pickup')) {
    const dual = await ctx.openClient({kind: 'manual', seed: SEED, replay: 'pickup_idle.rpy', query: 'mp=2&mpc=0,0'});
    try {
      const snapshot = async () => {
        const first = await seatState(dual, 0), second = await seatState(dual, 1);
        ctx.assert(first.seat_count === 2 && second.seat_count === 2 && first.seat === 0 && second.seat === 1,
          '按席位读到两个角色');
        const [rate, ...rows] = (await itemReport(dual)).trim().split('\n');
        ctx.assert(rate.startsWith('rate='), '道具池报告可读');
        const powerItems = [];
        for (const row of rows) {
          const match = /^item slot=(\d+) state=\d+ type=(\d+) pos=\(([^,]+),([^,]+),/.exec(row);
          ctx.assert(match, '无法读取道具位置：' + row);
          const [, slot, type, x, y] = match.map(Number);
          if (type === 1 || type === 3 || type === 8) powerItems.push({slot, type, x, y});
        }
        const stage = await dual.page.evaluate(() => window.mod._th13_debug_stage_frame());
        return {first, second, powerItems, stage};
      };
      const step = async held => {
        const accepted = await dual.page.evaluate(h => window.mod._th13_debug_mp_seat_input(1, h), held);
        ctx.assert(accepted === 1, '二号输入生效');
        ctx.assert(await dual.page.evaluate(() => window.mod._th13_debug_frame()) === 1, '推进拾取帧');
        return snapshot();
      };

      let before = await snapshot();
      const SHOOT = 0x01, UP = 0x10;
      for (let frame = 1; frame < Math.min(dual.total, 900); ++frame) {
        const now = await step(SHOOT | (before.second.y > 100 ? UP : 0));
        const [item] = before.powerItems;
        const distance = seat => Math.max(Math.abs(item.x - seat.x), Math.abs(item.y - seat.y));
        if (before.powerItems.length === 1 && item.type === 1 && now.powerItems.length === 0 &&
            distance(before.first) > 48 && distance(before.second) <= 32 &&
            !before.second.dead && !before.second.ghost && before.second.power <= 396) {
          const checkPower = ({first, second, stage}, at) => {
            ctx.assert(stage === at, '拾取前后必须连续推进，预期帧 ' + at + '，实际帧 ' + stage);
            ctx.equal([first.power, second.power], [before.first.power, before.second.power + 2],
              '道具 ' + item.slot + ' 应只给二号加 2，帧 ' + stage);
          };
          checkPower(now, before.stage + 1);
          checkPower(await step(0), before.stage + 2);
          ctx.evidence.push('小火力 ' + item.slot + ' 消失于帧 ' + now.stage + '，一号保持 ' +
            now.first.power + '，二号 ' + before.second.power + ' → ' + now.second.power + '，下一帧不再增加');
          return;
        }
        before = now;
      }
      throw new Error('未观测到只有二号能拾取的一枚小火力道具消失');
    } finally {
      await dual.assertDelivery();
      await dual.close();
    }
  } else {
    throw new Error(`m3_world_resources.mjs 不处理 case ${caseId}`);
  }
}
