import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {variants} from '../../th13/variants.mjs';
import {createHash} from 'node:crypto';

const fixture = resolve(import.meta.dirname, 'submission');
for (const {port, variant} of variants) {
  test(variant + ' | actual GraphicsDevice submission controls', {timeout: 120000}, t => {
    const dir = mkdtempSync(join(tmpdir(), 'th13-submission-'));
    t.after(() => rmSync(dir, {recursive: true, force: true}));
    const exe = join(dir, process.platform === 'win32' ? 'test.exe' : 'test');
    const compile=spawnSync('g++',['-std=c++17','-O2','-Wall','-Wextra','-Werror','-Wno-attributes',
      '-Wno-missing-field-initializers','-fno-exceptions','-fno-rtti','-ffp-contract=off',
      '-I'+join(fixture,'include'),'-I'+resolve(port,'web/cpp'),'-I'+resolve(port,'../../common/include'),join(fixture,'submission_test.cpp'),
      resolve(port,'web/cpp/sdl/GraphicsDevice.cpp'),resolve(port,'web/cpp/sdl/LanguagePack.cpp'),
      resolve(port,'web/cpp/game/TextureImage.cpp'),resolve(port,'web/cpp/game/AnmTextureDecode.cpp'),
      '-o',exe],{encoding:'utf8'});
    assert.equal(compile.status,0,compile.stdout+compile.stderr);
    const run=spawnSync(exe,[dir],{encoding:'utf8'});
    assert.equal(run.status,0,run.stdout+run.stderr);
    const records=readFileSync(join(dir,'base.jsonl'),'utf8').trimEnd().split('\n').map(JSON.parse);
    assert.equal(records[0].schema,'th13-submission-v2');assert.equal(records[0].content_hash,'sha256');
    let frame=0,seq=0;
    for(const r of records.slice(1,-1)) {assert.equal(r.frame,frame);assert.equal(r.seq,seq++);if(r.kind==='present')++frame;}
    assert.deepEqual(records.at(-1),{schema:'th13-submission-v2',kind:'complete',frames:frame,events:seq,complete:true,error:''});
    const draw=records.find(r=>r.kind==='draw');assert.equal(draw.vertices.length,6*28*2);
    const texture=draw.resources[0];
    assert.equal(texture.content,createHash('sha256').update(Buffer.alloc(16)).digest('hex'));
    const paths=[['vertices'],['vertices'],['state','pipeline'],['state','bindings'],['state','layout'],['state','viewport'],['state','matrices']];
    for(let m=1;m<=8;++m) {
      const mutated=readFileSync(join(dir,`mutation${m}.jsonl`),'utf8').trimEnd().split('\n').map(JSON.parse);
      if(m<=7){let a=draw,b=mutated.find(r=>r.kind==='draw');for(const key of paths[m-1]){a=a[key];b=b[key];}assert.notDeepEqual(a,b,`mutation ${m}`);}
      else {const update=mutated.find(r=>r.kind==='update');assert.equal(update.previous,0);assert.equal(update.resources[0].revision,1);assert.notEqual(update.resources[0].content,texture.content);}
    }
    assert.ok(run.stdout.includes('real write failure'));
    for(const line of run.stdout.split(/\r?\n/).filter(line=>line.startsWith('hash '))) {
      const [,n,hash]=line.split(' ');const bytes=Buffer.alloc(65);bytes[64]=1;
      assert.equal(hash,createHash('sha256').update(bytes.subarray(0,Number(n))).digest('hex'));
    }
  });
}
