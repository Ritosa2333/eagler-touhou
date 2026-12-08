import {OwnedReplayStore,th128UserReplayName} from './sound.mjs';
import {readNativeScoreFile} from './native-score-file.mjs';
const ROOT='replay/',DB='th128-owned-replays-v1',MAX=16*1024*1024;
function fail(message,errno='invalid-field'){return Object.assign(new Error(message),{errno});}
function pathFor(slot){return ROOT+'th128_'+String(slot).padStart(2,'0')+'.rpy';}
export function ownedReplaySlot(path){
 if(typeof path!=='string'||!/^replay\//.test(path))throw fail('Unsupported Replay slot path');
 const name=path.slice(ROOT.length);
 if(th128UserReplayName.test(name))return name.toLowerCase();
 const match=/^th128_(\d{2})\.rpy$/i.exec(name);
 if(!match||Number(match[1])>=25)throw fail('Unsupported Replay slot path');
 return Number(match[1]);
}
async function hasReplayStore(indexedDB){
 if(typeof indexedDB?.databases!=='function')throw fail('Replay storage enumeration is unavailable','unavailable');
 return (await indexedDB.databases()).some(row=>row.name===DB);
}
function replayEntries({rows,users}){
 return [...rows.flatMap((row,i)=>row?[{path:pathFor(i),row}]:[]),
  ...users.map(row=>({path:ROOT+row.fileName,row}))];
}
export async function readOwnedReplayFiles(indexedDB,path){
 const slot=path===undefined?null:ownedReplaySlot(path);
 if(!await hasReplayStore(indexedDB))return [];
 const store=new OwnedReplayStore(indexedDB);
 try{
   if(slot!==null){
    const row=await (typeof slot==='number'?store.readNumberedReplay(slot):store.readUserReplay(slot));
    return row?[{path,bytes:row.bytes,size:row.bytes.length}]:[];
   }
   const [rows,users]=await Promise.all([store.observe(),store.observeUserReplays()]);
   return replayEntries({rows,users}).map(({path,row})=>({
   path,bytes:row.bytes,size:row.bytes.length,
  }));
 }finally{store.close();}
}
export function createReplayFileBridge({indexedDB=globalThis.indexedDB,crypto=globalThis.crypto,signal,isCurrent=()=>true}={}){
 const controller=new AbortController(),abort=()=>controller.abort();let store=null,closed=false,busy=false;
 signal?.addEventListener('abort',abort,{once:true});
 function current(){if(closed||signal?.aborted||controller.signal.aborted||!isCurrent())throw new DOMException('Replay file owner cancelled','AbortError');}
 function actualStore(){if(!store)store=new OwnedReplayStore(indexedDB,crypto);return store;}
 async function snapshot(){
  current();const exists=await hasReplayStore(indexedDB);current();if(!exists)return {rows:Array(25).fill(null),users:[]};
  const store=actualStore(),[rows,users]=await Promise.all([store.observe(),store.observeUserReplays()]);current();return {rows,users};
 }
 async function nativeExport(){
  current();const file=await readNativeScoreFile(indexedDB);current();return file;
 }
 return Object.freeze({
  capabilities:Object.freeze({commands:['list','read','write','remove','sync'],root:ROOT,slots:25,userReplays:true,mutableBeforeLaunchOnly:true,completeFileBridge:false}),
  dispose(){if(closed)return;closed=true;controller.abort();signal?.removeEventListener('abort',abort);store?.close();},
  async execute(command,data={}){
   current();if(busy)throw fail('Replay file operation is already pending','invalid-state');
   busy=true;
   try{
    if(!['list','read','write','remove','sync'].includes(command))throw fail('File command unsupported','unsupported-command');
    if(data.path==='scoreth128.dat'){
     if(command!=='read')throw fail('Native score file is currently export-only','unsupported-command');
     const file=await nativeExport();if(!file)throw fail('Native score profile is absent',44);
     return{path:'scoreth128.dat',bytes:Array.from(file.bytes),sha256:file.sha256,profileSHA256:file.profileSHA256,readOnly:true};
    }
    const slot=['read','write','remove'].includes(command)?ownedReplaySlot(data.path):null;
    if(command==='list'||command==='sync'){
     const state=await snapshot();
     const files=replayEntries(state).map(({path,row})=>({path,size:row.bytes.length,sha256:row.digest}));
     if(command==='sync')return{synced:true,storeOnly:true,appliesToRunningGame:false,pendingWrites:0,verifiedFiles:files.length,files};
     const score=await nativeExport();if(score)files.push({path:'scoreth128.dat',size:score.bytes.length,sha256:score.sha256});
     return{files};
    }
    const user=typeof slot==='string';
    const exists=await hasReplayStore(indexedDB);current();
    const row=exists?await (user?actualStore().readUserReplay(slot):actualStore().readNumberedReplay(slot)):null;
    current();
    if(command==='read'){
     if(!row)throw fail('Replay slot is empty',44);
     return{path:data.path,bytes:Array.from(row.bytes),sha256:row.digest};
    }
    if(data.replayMatch!==undefined)throw fail('TH128 Replay match metadata is unavailable','unsupported-command');
    if(command==='write'){
     if(!Array.isArray(data.bytes)||data.bytes.length<36||data.bytes.length>MAX
      ||!data.bytes.every(value=>Number.isInteger(value)&&value>=0&&value<=255))throw fail('Replay bytes are invalid or exceed the byte limit');
     const store=actualStore(),bytes=Uint8Array.from(data.bytes),options={expectedDigest:row?.digest??null,fileName:data.path.slice(ROOT.length),isCurrent:()=>{current();return true;},signal:controller.signal};
     const result=user?await store.importUserReplay(slot,bytes,options):await store.importAtSlot(slot,bytes,options);current();
     const receipt=user?{...result.record,strictFullReadback:true,strictDurability:true}:result;
     return{path:data.path,size:receipt.bytes.length,sha256:receipt.digest,strictFullReadback:receipt.strictFullReadback,strictDurability:receipt.strictDurability};
    }
    if(!row)throw fail('Replay slot is empty',44);
    const receipt=await actualStore().removeSlot(slot,{expectedDigest:row.digest,isCurrent:()=>{current();return true;},signal:controller.signal});current();
    return{path:data.path,removed:receipt.removed,strictFullReadback:receipt.strictFullReadback,strictDurability:receipt.strictDurability};
   }finally{busy=false;}
  }
 });
}
