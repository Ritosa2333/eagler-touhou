import {mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import {openAsBlob} from 'node:fs';
import {resolve,relative} from 'node:path';
import {createHash} from 'node:crypto';
import {inflateSync} from 'node:zlib';
import {gameplayIdentityFromEntries,openContentBundle,storyResource,RESOURCE_SCHEMA,validateResourceIndex,resourceFileName,SPLIT_SCHEMA} from '../lib/contracts/th075-content.mjs';

export async function prepareTh075Resources(args) {
const arg = key => args.find(value => value.startsWith('--' + key + '='))?.slice(key.length + 3);
if (['prepared','original','assets'].filter(key=>arg(key)).length !== 1 || !arg('output'))
  throw Error('Use --original=DIR, --assets=DIR or --prepared=DIR, with --output=DIR');
const scope = arg('scope') || 'all';
if (!['all','multiplayer'].includes(scope)) throw Error('Use --scope=all or --scope=multiplayer');
const source = resolve(arg('original') || arg('prepared') || arg('assets')), output = resolve(arg('output'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const files = [], identities = [];
await mkdir(output, {recursive: true});
async function put(path, bytes, original = {}) {
  const sha256 = hash(bytes);
  const file = {path, bytes:bytes.length, sha256, ...original};
  if (file.rawSha256 && !storyResource(path)) identities.push([path,file.rawSha256]);
  if (path.startsWith('/fonts/') || (scope === 'multiplayer' && (storyResource(path) || path === '/music/sys99_ed.ogg'))) return;
  await writeFile(resolve(output, scope === 'all' ? resourceFileName(file) : sha256 + '.bin'), bytes);
  files.push(file);
}
if (arg('original')) {
  const {th075Resources} = await import('../src/launcher/th075-retail.mjs');
  await th075Resources(await openAsBlob(resolve(source,'th075.dat')), await openAsBlob(resolve(source,'th075b.dat')), {
    async onResource(file,blob) {await put(file.path, new Uint8Array(await blob.arrayBuffer()), file.path.endsWith('.z') ? {rawBytes:file.rawBytes,rawSha256:file.rawSha256} : {});},
  });
} else {
  async function walk(directory) {
    const paths=[];
    for(const entry of await readdir(directory,{withFileTypes:true})) {
      const path=resolve(directory,entry.name);
      if(entry.isDirectory())paths.push(...await walk(path));
      else if(entry.isFile()&&entry.name.endsWith('.z'))paths.push('/'+relative(source,path).replaceAll('\\','/'));
    }
    return paths;
  }
  const bundle = arg('assets') ? {paths:['/music/catalog.bin',...await walk(resolve(source,'resources'))],read:path=>readFile(resolve(source,path.slice(1)))}
    : await openContentBundle(await openAsBlob(resolve(source,'th075.data')));
  for (const path of bundle.paths.sort()) {
    let bytes = await bundle.read(path);
    let original = {};
    if (path.endsWith('.z')) {
      if (bytes.length < 5) throw Error('Truncated th075 resource: '+path);
      const raw = inflateSync(bytes.subarray(4),{maxOutputLength:128*1024*1024});
      const size = new DataView(bytes.buffer,bytes.byteOffset,4).getUint32(0,true);
      if (!size || raw.length !== size) throw Error('Corrupt th075 resource: '+path);
      original = {rawBytes:raw.length,rawSha256:hash(raw)};
      if (scope === 'all') {
        const {compressTh075Resource}=await import('../src/launcher/th075-retail.mjs');
        const result=await compressTh075Resource(new Blob([raw]));
        const header=Buffer.alloc(4);header.writeUInt32LE(raw.length);
        bytes=Buffer.concat([header,Buffer.from(await result.blob.arrayBuffer())]);
      }
    }
    await put(path,bytes,original);
  }
}
const musicDirectory = resolve(arg('music') || resolve(source,'music'));
const music = (await readdir(musicDirectory).catch(error=>{if(error.code==='ENOENT'&&!arg('music'))return [];throw error;}))
  .filter(name => /^[a-z0-9_]+\.ogg$/.test(name)).sort();
for (const name of music) {
  await put('/music/' + name, await readFile(resolve(musicDirectory,name)));
}
const index = {schema:scope === 'all' ? RESOURCE_SCHEMA : SPLIT_SCHEMA, gameplayIdentity:await gameplayIdentityFromEntries(identities), files};
const manifest = Buffer.from(JSON.stringify(scope === 'all' ? validateResourceIndex(index) : index) + '\n');
const sha256 = hash(manifest), name = sha256 + '.json';
await writeFile(resolve(output, name), manifest);
if(scope==='all')await writeFile(resolve(output,'th075.resources.json'),manifest);
return {manifest:name,sha256,files:files.length};
}
