import assert from 'node:assert/strict';
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

test('the real progress table renders the committed SVG and check detects stale output without writing', () => {
  const project=fileURLToPath(new URL('../../',import.meta.url));
  const root=mkdtempSync(resolve(process.env.EAGLER_TEST_OUTPUT_DIR||tmpdir(),'progress-graphic-'));
  const copy=path=>{const target=resolve(root,path);mkdirSync(dirname(target),{recursive:true});copyFileSync(resolve(project,path),target);};
  try {
    for(const path of ['tools/docs/render-touhou-progress.mjs','docs/TOUHOU_PROGRESS.md','docs/touhou-progress.svg'])copy(path);
    const markdown=readFileSync(resolve(root,'docs/TOUHOU_PROGRESS.md'),'utf8');
    for(const match of markdown.matchAll(/<img src="(\.\.\/launcher\/docs\/assets\/game-covers\/thumbnails\/[^\"]+)"/g))copy('docs/'+match[1]);
    const svg=resolve(root,'docs/touhou-progress.svg'),before=readFileSync(svg),modified=statSync(svg).mtimeMs;
    const run=(...args)=>spawnSync(process.execPath,['tools/docs/render-touhou-progress.mjs',...args],{cwd:root,encoding:'utf8'});
    const valid=run('--check');assert.equal(valid.status,0,valid.stderr);
    assert.equal(statSync(svg).mtimeMs,modified);
    assert.deepEqual(readFileSync(svg),before);
    writeFileSync(svg,'<svg/>\n');
    const stale=run('--check');assert.equal(stale.status,1);assert.match(stale.stderr,/已过期/);
    assert.equal(readFileSync(svg,'utf8'),'<svg/>\n');
    assert.equal(run().status,0);assert.equal(readFileSync(svg,'utf8'),before.toString('utf8').replace(/\r\n/g,'\n'));
  }finally{rmSync(root,{recursive:true,force:true});}
});
