import {createHash} from 'node:crypto';

// Independent EPC98PK1 fixture. Bad offsets and corrupted payloads exercise
// the manifest and deferred integrity checks separately.
export function contentPack(game, paths, payload, {offset = 0, body} = {}) {
  const sha256 = createHash('sha256').update(payload).digest('hex');
  const files = paths.map((path, i) => ({
    path, offset: offset + i * payload.length, bytes: payload.length, sha256,
  }));
  const manifest = Buffer.from(JSON.stringify({schema: 'eagler-touhou/pc98-content/1', game, files}));
  const header = Buffer.alloc(12);
  header.write('EPC98PK1');
  header.writeUInt32LE(manifest.length, 8);
  return Buffer.concat([header, manifest, body ?? Buffer.concat(paths.map(() => payload))]);
}
