import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {installBossResistance} from '../../../common/browser/pc98-boss-resistance.mjs';
import {installNetPause} from '../../../common/browser/pc98-net-pause.mjs';
import {installChallengeHud} from '../../../common/browser/pc98-challenge-hud-install.mjs';
import {Fat12} from '../../../ports/th04/web/solo-fat12.js';
import {bossResistance, prepareHud} from '../../../ports/th04/web/netplay/challenge.mjs';
import {installDimBody} from '../../../ports/th04/web/managed-dim-body.mjs';

const web = new URL('../../../ports/th04/web/', import.meta.url);
const read = name => readFileSync(new URL(name, web));
const overlays = JSON.parse(read('netplay/native-pause-overlay.json')).languages;
for (const lang of ['cn', 'jp']) {
  const suffix = lang === 'jp' ? '-jp' : '';
  const patch = JSON.parse(read('patch' + suffix + '.json'));
  const disk = new Fat12(gunzipSync(read('th04-coop' + suffix + '.hdi.gz')));
  const main = disk.read(disk.find('GENSO/MAIN.EXE'));
  installBossResistance(main, bossResistance, patch);
  const paused = installNetPause(main, overlays[lang]);
  for (const challenge of [false, true]) {
    const source = challenge ? installChallengeHud(paused, prepareHud, patch).bytes : paused;
    const image = installDimBody(source, patch, challenge);
    const start = (image[8] + 256 * image[9] + patch.code_segment) * 16;
    process.stdout.write(image.subarray(start, start + 0x10000));
  }
}
