import fs from 'node:fs';
import path from 'node:path';
import {entry, root} from '../../th12/port.mjs';
const {parseReplay} = await import(new URL('src/replay.mjs', entry));

const replays = path.resolve(root, '../th12/replay');
const retail = path.join(root, 'local/retail');
const output = path.join(root, 'local/replays');
const files = [
  ...fs.readdirSync(replays).filter(n => n.endsWith('.rpy')).map(n => path.join(replays, n)),
  ...fs.readdirSync(retail).filter(n => /^demo\d\.rpy$/.test(n)).map(n => path.join(retail, n)),
];
if (!files.length) throw Error('No retail replays or demos found');
fs.mkdirSync(output, {recursive: true});
for (const file of files) {
  const bytes = fs.readFileSync(file);
  console.log(path.basename(file), bytes.subarray(0,36).toString('hex'));
  try {
    const data = Buffer.from(parseReplay(bytes).data);
    console.log('decoded', data.length, data.subarray(0,200).toString('hex'));
    fs.writeFileSync(path.join(output, path.basename(file) + '.bin'), data);
  } catch (error) {
    console.error('ERROR', error.message);
    process.exitCode = 1;
  }
}
