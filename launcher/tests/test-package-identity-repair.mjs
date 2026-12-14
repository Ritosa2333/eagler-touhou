import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {assertPackageIdentityRepair} from '../lib/package-identity-repair.mjs';
import {canonicalPackagePayload} from '../package/package-descriptor.mjs';

test('stale Package identities can be repaired only when game and resource content are unchanged',async()=>{
  const root=await mkdtemp(resolve(tmpdir(),'package-identity-repair-')),site=resolve(root,'site'),resources=resolve(root,'resources');
  await mkdir(site);await mkdir(resources);
  const hash='a'.repeat(64),before={schema:'eagler-touhou/package/1',game:'th01',gameVersion:'original',revision:'stale',
    runtimeRequirement:{protocol:'eagler-touhou/1',target:'th01',dataFile:'game-data',dataLayout:'sha256-'+hash},
    files:{'game-data':{source:'games/th01/game.data',target:'/th01.data',bytes:4,sha256:hash,revision:hash.slice(0,16)}},
    base:{files:['game-data']},components:{}};
  const revision=createHash('sha256').update(canonicalPackagePayload(before)).digest('hex').slice(0,16);
  const previous={package:{descriptor:'old.package.json',revision:'stale'},gameData:{path:'th01.data'}};
  const entry={...previous,package:{descriptor:`th01-${revision}.package.json`,revision}};
  const after={...before,revision},context={site,resources,game:'th01',previous,entry};
  try {
    await writeFile(resolve(site,'old.package.json'),JSON.stringify(before));
    const file=resolve(resources,entry.package.descriptor);
    await writeFile(file,JSON.stringify(after));
    await assertPackageIdentityRepair(context);
    await assert.rejects(assertPackageIdentityRepair({...context,entry:{...entry,gameData:{path:'changed.data'}}}),/game metadata/);
    await writeFile(file,JSON.stringify({...after,files:{...after.files,'game-data':{...after.files['game-data'],bytes:5}}}));
    await assert.rejects(assertPackageIdentityRepair(context),/only correct a stale revision/);
    await writeFile(file,JSON.stringify(after));await writeFile(resolve(site,'old.package.json'),JSON.stringify(after));
    await assert.rejects(assertPackageIdentityRepair({...context,previous:{...previous,package:{...previous.package,revision}}}),/only correct a stale revision/);
  } finally {await rm(root,{recursive:true,force:true});}
});
