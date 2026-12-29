import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';

test('resource-only builds reuse published opening and miss assets while legacy packages remain optional',async()=>{
  const directory=await mkdtemp(resolve(tmpdir(),'th01-published-assets-'));
  try{
    const source=resolve(directory,'source'),assets=resolve(directory,'assets');
    await mkdir(resolve(source,'web'),{recursive:true});await mkdir(resolve(assets,'assets'),{recursive:true});
    await writeFile(resolve(source,'web/game.wasm'),new Uint8Array([0,97,115,109]));
    const run=()=>JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL('../../ports/th01/scripts/build-eagler.mjs',import.meta.url)),
      '--source='+source,'--assets='+assets,'--print-package-inputs'],{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe']})).inputs;
    assert.deepEqual(run().map(item=>item.path),['game.wasm']);
    for(const [name,bytes]of [['th01-opening.bin',Buffer.from('published opening')],['th01-miss.bin',Buffer.from('published miss')]]){
      await writeFile(resolve(assets,'assets',name),bytes);
      const row=run().find(item=>item.path==='assets/'+name);
      assert.equal(row?.bytes,bytes.length);assert.equal(row.sha256,createHash('sha256').update(bytes).digest('hex'));
    }
    await writeFile(resolve(assets,'assets/unrelated.bin'),'unrelated');
    assert.equal(run().some(item=>item.path.endsWith('unrelated.bin')),false);
  }finally{await rm(directory,{recursive:true,force:true});}
});
