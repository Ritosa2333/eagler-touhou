import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {readFile} from 'node:fs/promises';import {projectCoopAudio} from '../tools/project-coop-audio.mjs';
const parse=createRequire(import.meta.url)('acorn').parse;
test('ship only original BGM/SE classes and their required helpers, never the ordinary/practice replay import',async()=>{const s=await readFile(new URL('../../th128/site/runtime/sound.mjs',import.meta.url),'utf8'),out=projectCoopAudio(s,parse);const ast=parse(out,{sourceType:'module',ecmaVersion:'latest'});assert.deepEqual(ast.body.filter(n=>n.type==='ExportNamedDeclaration').map(n=>n.declaration.id.name),['StageMusic','directSoundPanGains','GameSoundQueue']);assert.doesNotMatch(out,/thprac|import\s*\(/i);assert.throws(()=>projectCoopAudio(s.replace('class SoundIdentityHost','class UnknownHost'),parse));});

test('packaged co-op sound keeps the native PCM decoder',async()=>{
 const source=await readFile(new URL('../../th128/site/runtime/sound.mjs',import.meta.url),'utf8');
 const audio=parse(projectCoopAudio(source,parse),{sourceType:'module',ecmaVersion:'latest'});
 assert.ok(audio.body.some(node=>node.type==='FunctionDeclaration'&&node.id.name==='originalSoundPCM'));
});
