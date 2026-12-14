import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {isGameId} from '../product-catalog.mjs';
import {canonicalPackagePayload,validatePackageDescriptor} from '../package/package-descriptor.mjs';

/** Correct an existing stale revision while preserving every resource declaration. */
export async function assertPackageIdentityRepair({site,resources,game,previous,entry}) {
  if (!isGameId(game) || !previous?.package || !entry?.package ||
      !new RegExp(`^${game}-[a-f0-9]{16}\\.package\\.json$`).test(entry.package.descriptor ?? '') ||
      !isDeepStrictEqual({...previous,package:null},{...entry,package:null})) {
    throw Error('Package identity repair changed game metadata');
  }
  const before=validatePackageDescriptor(JSON.parse(await readFile(resolve(site,previous.package.descriptor),'utf8')));
  const bytes=await readFile(resolve(resources,entry.package.descriptor));
  const after=validatePackageDescriptor(JSON.parse(bytes));
  const payload=canonicalPackagePayload(before);
  const revision=createHash('sha256').update(payload).digest('hex').slice(0,16);
  if (before.game!==game || after.game!==game || payload!==canonicalPackagePayload(after) ||
      before.revision!==previous.package.revision || before.revision===revision ||
      after.revision!==revision || entry.package.revision!==revision ||
      entry.package.descriptor!==`${game}-${revision}.package.json`) {
    throw Error('Package identity repair must only correct a stale revision');
  }
  return bytes;
}
