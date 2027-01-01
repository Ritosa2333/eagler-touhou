import {readThsssFiles} from './thsss-storage';
import {replayStorageLocation, saveDirectoryLanguage, type SaveLanguage} from '../../src/launcher/replay-storage-policy.mts';
import type {Th09ReplayMatch} from '../../../common/formats/th09-replay.mjs';
import type {ProductId} from '../../src/contracts/product-catalog.mts';
import {gameIdForProduct, isMultiplayerProductId, PRODUCT_GAMES} from '../../src/contracts/product-catalog.mts';
import type {RuntimeService} from './runtime';
import {idbfsBytes, openIdbfsDatabase, type IdBfsEntry} from './idbfs';

export {saveDirectoryLanguage, type SaveLanguage};
export type LocalSaveReader=(product:ProductId,names:readonly string[],language?:SaveLanguage)=>Promise<File[]>;
export interface LocalManagedFile {path:string;size:number;bytes?:Uint8Array;replayMatch?:Th09ReplayMatch}
export type LocalFileSelection = string | ((path: string, size: number) => boolean);
const th10CloudScoreName = (language: string) => language === 'lang_zh-hans' ? 'scoreth10c.dat' : 'scoreth10.dat';
export const maxStoredFileBytes = 64 * 1024 * 1024;
export const maxHsobFileBytes = 16 * 1024 * 1024;
export const maxCheckpointBytes = 100 * 1024 * 1024 + 96;
export const isCheckpointPath = (path: string) => /^autosave\/save[0-3]_[0-4]\.dat$/.test(path);
export function managedFileLimit(product: ProductId, path: string) {
  if (product === 'hsob') return maxHsobFileBytes;
  return gameIdForProduct(product) === 'th15' && isCheckpointPath(path) ? maxCheckpointBytes : maxStoredFileBytes;
}
export const isManagedPath = (path: string) => !/^replay\//i.test(path) && !/\.rpyx?$/i.test(path);
export const isTh10Score = (name: string) => /^scoreth10c?\.dat$/.test(name);

/** Check presence only. The inactive score is never read for a launch. */
export async function th10LegacyScore(product: 'th10' | 'th10mp', language: string, factory: IDBFactory) {
  if (language !== 'lang_zh-hans') return null;
  const {database: name, root} = replayStorageLocation(product, language);
  const database = await openIdbfsDatabase(factory, name);
  if (!database) return null;
  try {
    return await new Promise<'only' | 'both' | null>((resolve, reject) => {
      const transaction = database.transaction('FILE_DATA', 'readonly');
      const store = transaction.objectStore('FILE_DATA');
      const legacy = store.getKey(`${root}/scoreth10c.dat`);
      const active = store.getKey(`${root}/${PRODUCT_GAMES.th10.storage.scoreFile}`);
      transaction.oncomplete = () => resolve(legacy.result === undefined ? null : active.result === undefined ? 'only' : 'both');
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {database.close();}
}

/** Browse committed user files without starting a native instance. */
export async function readLocalManagedFiles(product:ProductId,language:string,factory:IDBFactory,selection?:LocalFileSelection):Promise<LocalManagedFile[]> {
  const path = typeof selection === 'string' ? selection : undefined;
  if(path !== undefined)validLocalSaveNames([path]);
  if (product === 'thsss') {
    const files = await readThsssFiles(factory, name => isManagedPath(name) && (!path || name === path));
    if (!selection) return files.map(({path, size}) => ({path, size}));
    return typeof selection === 'function' ? files.filter(file => selection(file.path, file.size)) : files;
  }
  if(product==='th128') {
    if(path && path!=='scoreth128.dat')return [];
    const file=await (await import('../../../ports/th128/site/runtime/native-score-file.mjs')).readNativeScoreFile(factory);
    return file?[{path:'scoreth128.dat',size:file.bytes.length,...(path?{bytes:file.bytes}:{})}]:[];
  }
  const {database:name,root}=replayStorageLocation(product,language),database=await openIdbfsDatabase(factory,name);
  if(!database)return [];
  try {
    return await new Promise<LocalManagedFile[]>((resolve,reject)=>{
      const transaction=database.transaction('FILE_DATA','readonly'),store=transaction.objectStore('FILE_DATA'),files:LocalManagedFile[]=[];
      let problem:unknown;
      const collect=(key:string,entry:IdBfsEntry|undefined)=>{
        if(!entry || !key.startsWith(root+'/') || (entry.mode&0xf000)!==0x8000)return;
        const relative=key.slice(root.length+1);
        if (!isManagedPath(relative)) return;
        const bytes=idbfsBytes(entry.contents);if(!bytes)throw Error('Invalid local file contents');
        if (typeof selection === 'function' && !selection(relative, bytes.length)) return;
        if(files.length>=4096 || selection && bytes.length>managedFileLimit(product,relative))throw Error('Local file exceeds the size limit');
        files.push({path:relative,size:bytes.length,...(selection?{bytes}:{} )});
      };
      if(path) {
        const request=store.get(root+'/'+path);
        request.onsuccess=()=>{try{collect(root+'/'+path,request.result);}catch(error){problem=error;transaction.abort();}};
      } else {
        const request=store.openCursor();request.onsuccess=()=>{
          try{const cursor=request.result;if(!cursor)return;if(typeof cursor.key === 'string')collect(cursor.key,cursor.value);cursor.continue();}
          catch(error){problem=error;transaction.abort();}
        };
      }
      transaction.oncomplete=()=>resolve(files);
      transaction.onerror=transaction.onabort=()=>reject(problem??transaction.error??Error('Could not read local files'));
    });
  }finally{database.close();}
}
export function validLocalSaveNames(names:readonly string[]) {
  if(!names.length||names.length>12||new Set(names).size!==names.length||names.some(name=>name.length>128||name.startsWith('/')||name.includes('\\')||name.split('/').some(part=>!part||part==='.'||part==='..')))throw new Error('Invalid save filenames');
}
export function validateLocalSaveFile(bytes:Uint8Array,total:number) {
  if(!bytes.length||bytes.length>4*1024*1024||total>8*1024*1024)throw new Error('Local save exceeds the upload limit');
}
// Cloud manifests can distinguish the two languages by name. The Web
// game distinguishes them by directory and uses the same filename in both.
// Resolve this before reading so an unused legacy file is never included.
export function localSaveTargets(product: ProductId, names: readonly string[], language: string) {
  if (product !== 'th10' && product !== 'th10mp') return names.map(name => ({name, path: name}));
  const score = PRODUCT_GAMES.th10.storage.scoreFile;
  const preferred = th10CloudScoreName(language);
  const label = names.includes(preferred) ? preferred : score;
  return names.filter(name => !isTh10Score(name) || name === label)
    .map(name => ({name, path: name === label ? score : name}));
}
function localSaveFiles(files:{name:string;bytes:Uint8Array;modifiedAt?:number}[]) {
  return files.map(file=>new File([new Uint8Array(file.bytes)],file.name,{type:'application/octet-stream',lastModified:file.modifiedAt&&file.modifiedAt>0&&file.modifiedAt<=8.64e15?file.modifiedAt:0}));
}
/** Reads one committed transaction. Runtime remains the only IDBFS writer. */
export async function readLocalSaveFiles(product:ProductId,names:readonly string[],language:string,factory:IDBFactory) {
  validLocalSaveNames(names);
  if (product === 'thsss') {
    const files = await readThsssFiles(factory, path => isManagedPath(path) && names.includes(path));
    let total = 0;
    return localSaveFiles(files.map(({path, bytes}) => {
      total += bytes.length;
      validateLocalSaveFile(bytes, total);
      return {name: path, bytes};
    }));
  }
  if(product==='th128') {
    const files=names.includes('scoreth128.dat')?await readLocalManagedFiles(product,language,factory,'scoreth128.dat'):[];
    return files.map(file=>new File([new Uint8Array(file.bytes!)],file.path,{type:'application/octet-stream',lastModified:0}));
  }
  const {database:databaseName,root}=replayStorageLocation(product,language),database=await openIdbfsDatabase(factory,databaseName);
  if(!database)return [];
  try {
    const files=await new Promise<{name:string;bytes:Uint8Array;modifiedAt?:number}[]>((resolve,reject)=>{
      const transaction=database.transaction('FILE_DATA','readonly'),store=transaction.objectStore('FILE_DATA'),files:{name:string;bytes:Uint8Array;modifiedAt?:number}[]=[];
      let total=0,problem:unknown;
      for(const {name, path} of localSaveTargets(product, names, language)) {
        const request=store.get(`${root}/${path}`);
        request.onsuccess=()=>{
          try {
            const entry=request.result as IdBfsEntry|undefined;if(!entry)return;
            if((entry.mode&0xf000)!==0x8000)throw new Error('Invalid local save entry');
            const bytes=idbfsBytes(entry.contents);if(!bytes)throw new Error('Invalid local save contents');
            total+=bytes.length;validateLocalSaveFile(bytes,total);files.push({name,bytes,modifiedAt:Number.isFinite(Number(entry.timestamp))?Number(entry.timestamp):0});
          }catch(error){problem=error;transaction.abort();}
        };
      }
      transaction.onerror=transaction.onabort=()=>reject(problem??transaction.error??new Error('Could not read local saves'));
      transaction.oncomplete=()=>resolve(files);
    });
    return localSaveFiles(files);
  } finally {database.close();}
}

export async function collectLocalSaveFiles({product,names,language,indexedDB,runtime}: {
  product:ProductId;names:readonly string[];language:string;indexedDB:IDBFactory;runtime:RuntimeService|null;
}) {
  validLocalSaveNames(names);
  const current=runtime?.getSnapshot(),variant=isMultiplayerProductId(product)?'multiplayer':'normal';
  if(!runtime||!current?.ready||current.game!==gameIdForProduct(product)||current.runtimeVariant!==variant||
    current.saveLanguage!==saveDirectoryLanguage(product,language))return readLocalSaveFiles(product,names,language,indexedDB);
  return runtime.withFileSession(gameIdForProduct(product),async access=>{
    await access.sync();const files:{name:string;bytes:Uint8Array;modifiedAt?:number}[]=[];let total=0;
    for(const {name, path} of localSaveTargets(product, names, language)) {
      try {
        const response=await access.send('read',{path});
        if(!Array.isArray(response.bytes)||response.bytes.length>4*1024*1024)throw new Error('Invalid Runtime save contents');
        for(let index=0;index<response.bytes.length;index++)if(!Object.prototype.hasOwnProperty.call(response.bytes,index)||!Number.isInteger(response.bytes[index])||response.bytes[index]<0||response.bytes[index]>255)throw new Error('Invalid Runtime save contents');
        const bytes=new Uint8Array(response.bytes);total+=bytes.length;validateLocalSaveFile(bytes,total);files.push({name,bytes});
      }catch(error){if(!(error&&typeof error==='object'&&'errno'in error&&error.errno===44))throw error;}
    }
    const persisted=await readLocalSaveFiles(product,names,language,indexedDB).catch(()=>[]);
    for(const file of files){
      const saved=persisted.find(item=>item.name===file.name);if(!saved||saved.size!==file.bytes.length)continue;
      const bytes=new Uint8Array(await saved.arrayBuffer());
      if(bytes.every((value,index)=>value===file.bytes[index]))file.modifiedAt=saved.lastModified;
    }
    return localSaveFiles(files);
  },{readOnly:true,runtimeVariant:variant,epoch:current.epoch??undefined});
}
