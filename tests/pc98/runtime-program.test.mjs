import {strict as assert} from 'node:assert';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import test from 'node:test';
import {multiplayerProgram} from '../../common/families/pc98/runtime-program.mjs';

const installed=process.env.PC98_TEST_PROGRAMS;
for (const [game,path] of Object.entries({
    th01:'game.wasm', th02:'native/soew-full.wasm', th03:'native-classic.wasm',
    th04:'vendor/dosbox-x/wdosbox-x-rollback-tracked.wasm',
})) {
    const entry=game+'.html';
    test(game+' declares the game execution independently of rollback helpers',()=>{
        const file={bytes:123,sha256:'b'.repeat(64)};
        const files={[entry]:file,'rollback-core.wasm':file};
        assert.throws(()=>multiplayerProgram(game,files),/Missing/);
        assert.throws(()=>multiplayerProgram(game,{...files,[path]:{...file,bytes:0}}),/Invalid/);
        assert.throws(()=>multiplayerProgram(game,{[path]:file}),/Missing/);
        assert.deepEqual(multiplayerProgram(game,{...files,[path]:file}),{
            product:game+'mp',entry,execution:{path,...file},
        });
    });
    test(game+' packaged entry and gameplay module match the declaration',{
        skip:!installed&&'Set PC98_TEST_PROGRAMS to a directory with th0X/build-eagler',
    },async()=>{
        const root=join(installed,game,'build-eagler');
        const manifest=JSON.parse(await readFile(join(root,'manifest.json')));
        assert.equal(manifest.game,game);
        assert.deepEqual(manifest.multiplayer,multiplayerProgram(game,manifest.files));
        for(const name of [entry,path]) {
            const bytes=await readFile(join(root,name));
            assert.deepEqual(manifest.files[name],{bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
            if(name===path) assert(WebAssembly.validate(bytes));
        }
    });
}
