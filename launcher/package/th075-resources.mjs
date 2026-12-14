import {RESOURCE_SCHEMA,RESOURCE_LAYOUT,validateResourceIndex,resourceFileName,openContentBundle,storyResource,gameplayIdentityFromEntries} from '../lib/contracts/th075-content.mjs';
import {sha256Hex} from './package-integrity.mjs';
import {readPackageGeneration,readPackageObject,readPackageObjectKeys,readVerifiedPackageObjectBySha256,putPackageResourceObjects,packageObjectMatches} from './package-store.mjs';
import {fetchPackageFile} from './package-installer.mjs';

export const TH075_RESOURCE_TARGET = '/th075.resources.json';
export const isTh075Resources = generation => generation?.game === 'th075' && generation.descriptor?.runtimeRequirement?.th075Resources === 1;

/** Presence inventory for the download UI; gameplay still verifies every read. */
export async function readTh075ResourceStatus(generation,{indexedDBFactory}={}) {
  if(!isTh075Resources(generation))throw Error('Invalid th075 resource generation');
  const rows=Object.entries(generation.descriptor.files).filter(([,file])=>/^\/(?:resources|music)\//.test(file.target));
  const identifiers=rows.flatMap(([id,file])=>[file.sha256&&`obj-${file.sha256}`,generation.files?.[id]?.revision===file.revision&&generation.files[id].objectId]).filter(Boolean);
  const keys=await readPackageObjectKeys(identifiers,{indexedDBFactory});
  const files=rows.map(([fileId,file])=>({fileId,path:file.target,bytes:file.bytes??null,sha256:file.sha256??null,
    present:keys.has(`obj-${file.sha256}`)||(generation.files?.[fileId]?.revision===file.revision&&keys.has(generation.files[fileId].objectId))}));
  const unique=[...new Map(files.map(file=>[file.sha256||file.fileId,file])).values()];
  const size=values=>values.every(file=>file.bytes!==null)?values.reduce((total,file)=>total+file.bytes,0):null;
  const cached=unique.filter(file=>file.present);
  return {files,totalObjects:unique.length,cachedObjects:cached.length,totalBytes:size(unique),cachedBytes:size(cached)};
}

/** Reuse the normal Package descriptor and Store; only the index is mandatory. */
export async function th075ResourcePackage(index, {layout=RESOURCE_LAYOUT,sourceBase='games/th075/resources/'} = {}) {
  index = validateResourceIndex(index);
  const blob = new Blob([JSON.stringify(index)+'\n']), sha256 = await sha256Hex(blob);
  if(blob.size>1024*1024)throw Error('th075 resource index exceeds size limit');
  const files = {'game-data':{source:sourceBase+'index.json',target:TH075_RESOURCE_TARGET,bytes:blob.size,sha256,revision:sha256.slice(0,16)}};
  const resources = [], music = [];
  for (const [i,file] of index.files.entries()) {
    const id = `resource-${i}`;
    files[id] = {...file,source:sourceBase+resourceFileName(file),target:file.path,revision:file.sha256.slice(0,16)};
    (file.path.endsWith('.ogg') ? music : resources).push(id);
  }
  return {descriptor:{schema:'eagler-touhou/package/1',game:'th075',gameVersion:'original',revision:sha256,
    runtimeRequirement:{protocol:'eagler-touhou/1',target:'th075',dataFile:'game-data',dataLayout:layout,th075Resources:1},
    files,base:{files:['game-data']},components:{resources:{type:'resource',files:resources},...(music.length?{ogg:{type:'music',files:music}}:{})}},
    payloads:new Map([['game-data',blob]])};
}

export async function splitTh075DataPackage(generation,{readData,signal,compressResource,onProgress}={}) {
  const data=await readData(generation,{preferBlob:true}), old=await openContentBundle(data.blob || data.buffer), files=[],payloadsByPath=new Map(),identities=[];
  const {normalizeTh075Resource}=await import('../src/launcher/th075-retail.mjs');
  const paths=old.paths.filter(path=>!path.startsWith('/fonts/'));
  onProgress?.({completed:0,total:paths.length});
  for (const path of paths) {
    signal?.throwIfAborted();
    let blob=new Blob([await old.read(path)]),original={};
    if(path.endsWith('.z')) {
      const normalized=await normalizeTh075Resource(new Uint8Array(await blob.arrayBuffer()),{signal,compressResource});
      blob=normalized.blob;original={rawBytes:normalized.rawBytes,rawSha256:normalized.rawSha256};
      if(!storyResource(path))identities.push([path,normalized.rawSha256]);
    }
    signal?.throwIfAborted();
    files.push({path,bytes:blob.size,sha256:await sha256Hex(blob),...original});payloadsByPath.set(path,blob);
    onProgress?.({completed:files.length,total:paths.length});
  }
  signal?.throwIfAborted();
  const converted=await th075ResourcePackage({schema:RESOURCE_SCHEMA,files,gameplayIdentity:await gameplayIdentityFromEntries(identities)});
  const {descriptor,payloads}=converted;
  if(generation.descriptor.gameVersion)descriptor.gameVersion=generation.descriptor.gameVersion;
  for(const [id,file]of Object.entries(descriptor.files))if(id!=='game-data')payloads.set(id,payloadsByPath.get(file.target));
  const oldData=generation.descriptor.runtimeRequirement?.dataFile || 'game-data';
  for(const [id,file]of Object.entries(generation.descriptor.files)) {
    if(id===oldData||Object.values(descriptor.files).some(row=>row.target===file.target))continue;
    if(descriptor.files[id])throw Error('th075 migration file identifier collision');
    descriptor.files[id]=file;
  }
  descriptor.base.files=[...new Set([...descriptor.base.files,...generation.descriptor.base.files.filter(id=>id!==oldData)])];
  descriptor.components={...generation.descriptor.components,...descriptor.components};
  return converted;
}

/** The caller supplies the session guard before and after every asynchronous read. */
export async function openTh075ManagedResources(generation,{readData,readResource,fetchImpl=fetch,baseUrl,checkCurrent=()=>{},indexedDBFactory}={}) {
  if (!isTh075Resources(generation)) throw Error('Invalid th075 resource generation');
  const storeOptions={indexedDBFactory};
  const data=await readData(generation);checkCurrent();
  const buffer=data.buffer || await data.blob.arrayBuffer();
  const primary=generation.descriptor.files[data.fileId];
  if(buffer.byteLength>1024*1024||buffer.byteLength!==primary.bytes||await sha256Hex(buffer)!==primary.sha256)throw Error('Corrupt th075 resource index');
  checkCurrent();
  const index=validateResourceIndex(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer)));
  const declared=new Map(Object.entries(generation.descriptor.files).map(([id,file])=>[file.target,{id,file}]));
  for (const file of index.files) {
    const row=declared.get(file.path);
    if (!row || row.file.sha256!==file.sha256 || row.file.bytes!==file.bytes) throw Error('th075 index and Package differ');
  }
  const pending=new Map(), verified=new Map();
  return {paths:[...index.files.map(file=>file.path),...Object.values(generation.descriptor.files).filter(f=>f.target.endsWith('.ogg')).map(f=>f.target)],
    gameplayIdentity:index.gameplayIdentity,
    async read(path,signal) {
      signal?.throwIfAborted();
      checkCurrent();
      const row=declared.get(path);
      if (!row || !path.startsWith('/resources/') && !path.startsWith('/music/')) throw Error('Undeclared th075 resource: '+path);
      const {id,file}=row;
      let task=pending.get(file.sha256 || id);
      if (!task) {
        task=(async()=>{
          const local=await readResource(generation,id);checkCurrent();
          if (local) {
            if (file.sha256 && await sha256Hex(local.buffer)!==file.sha256) throw Error('Corrupt th075 local resource: '+path);
            return new Uint8Array(local.buffer);
          }
          if (!file.sha256 || !Number.isSafeInteger(file.bytes)) throw Error('th075 resource is not available: '+path);
          const owner=await readPackageGeneration('th075',generation.id,storeOptions);checkCurrent();
          if (!owner) throw Error('th075 resource owner was retired');
          const objectId=`obj-${file.sha256}`;
          let stored=await readPackageObject(objectId,storeOptions);
          if (stored && verified.get(objectId)!==file.sha256) {
            if (!await packageObjectMatches(stored,file.bytes,file.sha256)) stored=null;
            else verified.set(objectId,file.sha256);
          }
          if (!stored) {
            stored=await readVerifiedPackageObjectBySha256(file.sha256,file.bytes,storeOptions);checkCurrent();
            const bytes=stored ? stored.data || await stored.blob.arrayBuffer()
              : await fetchPackageFile(file,baseUrl,{fetchImpl,signal});
            if (!bytes) throw Error('Missing th075 resource: '+path);
            signal?.throwIfAborted();checkCurrent();
            await putPackageResourceObjects('th075',generation.id,[{fileId:id,value:bytes}],storeOptions);checkCurrent();
            return new Uint8Array(bytes instanceof Blob?await bytes.arrayBuffer():bytes);
          }
          checkCurrent();
          return new Uint8Array(stored.data || await stored.blob.arrayBuffer());
        })().finally(()=>pending.delete(file.sha256 || id));
        pending.set(file.sha256 || id,task);
      }
      const result=await task;signal?.throwIfAborted();checkCurrent();return result;
    },
  };
}
