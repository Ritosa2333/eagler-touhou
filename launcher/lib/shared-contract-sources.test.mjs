import assert from 'node:assert/strict';
import {mkdtemp, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {test} from 'node:test';
import {pathToFileURL} from 'node:url';
import {copySharedContractOutputs} from './shared-contract-sources.mjs';

for (const contractsOnly of [true, false]) {
  test('published contracts resolve in an empty ' + (contractsOnly ? 'contracts' : 'client') + ' build', async t => {
    const assets = await mkdtemp(join(tmpdir(), 'shared-contracts-'));
    t.after(() => rm(assets, {recursive:true, force:true}));
    await copySharedContractOutputs(resolve(import.meta.dirname, '..'), assets, {contractsOnly});
    const load = path => import(pathToFileURL(join(assets, path)));
    for (const file of await readdir(assets, {recursive:true})) {
      if (file.endsWith('.mjs')) await load(file);
    }
    const {isPc98StockProduct} = await load('contracts/pc98-initial-stock.mjs');
    assert.deepEqual(['th02mp','th04mp','th02','th05mp'].map(isPc98StockProduct), [true,true,false,false]);
  });
}
