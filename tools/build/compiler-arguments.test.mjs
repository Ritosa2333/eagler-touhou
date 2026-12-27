import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {compilerArguments} from './compiler-arguments.mjs';

test('long Windows paths round-trip through the parser Emscripten uses',t=>{
 const output=mkdtempSync(join(tmpdir(),'eagler-compiler-args-'));
 t.after(() => rmSync(output, {recursive: true, force: true}));
 const args=['C:\\游戏 目录\\font.ttf','-DNAME="quoted"','',"single'quote.o",'trailing\\','tab\tvalue','line\nvalue',
  ...Array.from({length:1500},(_,i)=>`C:\\long source path\\${i}\\object.o`)];
 const encoded=compilerArguments(args,{compiler:'emcc.py',output,platform:'win32'});
 assert.equal(encoded.length,1);
 const decoded=JSON.parse(execFileSync(process.env.TH_PYTHON || 'python',['-c','import json,shlex,sys;print(json.dumps(shlex.split(open(sys.argv[1],encoding="utf-8").read())))',encoded[0].slice(1)],{encoding:'utf8'}));
 assert.deepEqual(decoded,args);
 assert.deepEqual(compilerArguments(args,{compiler:'emcc.py',output,platform:'linux'}),args);
});

test('invalid compiler arguments fail before creating a response file', () => {
  for (const args of [null, [1], ['a\0b']]) {
    assert.throws(() => compilerArguments(args, {compiler: 'emcc.py', platform: 'win32'}), TypeError);
  }
});
