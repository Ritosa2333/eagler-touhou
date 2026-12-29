import {createScore,decodeScore,encodeScore} from './score-codec.mjs';

export const SCORE_KEY='th143.native-score.v1';
export const SCORE_BACKUP_KEY='th143.native-score.backup.v1';
const recordsKey='th143.scene-records.v2',progressKey='th143.progress.v1';
const legacyKeys=[recordsKey,progressKey,'th143.scene-records.v1','th143.stage01.record.v1'];
const fresh=()=>({version:1,records:{},progress:[1,...Array(159).fill(0)],native:null,details:{}});
function valid(value){
 if(!value||value.version!==1||!Array.isArray(value.progress)||value.progress.length!==160||value.progress[0]!==1||!value.progress.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=0x7fffffff))return false;
 const p=value.progress;if(p[1]>9||p[2]>2||p[3]>1||p[4]>1||p[5]>15||p[118]>40||p[159]>511||p.slice(8,118).some(n=>n>1)||p.slice(119,159).some(n=>n>39))return false;
 if(!value.records||typeof value.records!=='object'||Array.isArray(value.records))return false;
 const counts=[6,6,7,7,8,8,8,7,8,10];
 for(const [key,r]of Object.entries(value.records)){const match=/^(\d{2})-(\d{2})$/.exec(key);if(!match)return false;const d=Number(match[1])-1,s=Number(match[2])-1;if(d<0||d>=10||s<0||s>=counts[d]||!Array.isArray(r)||r.length!==4||!r.every(n=>Number.isSafeInteger(n)&&n>=0)||r[0]>99999999||r[1]>r[0]||r[2]>999999999||r[3]>1023)return false;}
 if(!value.details||typeof value.details!=='object'||Array.isArray(value.details))return false;
 for(const [key,d]of Object.entries(value.details))if(!value.records[key]||!d||!Array.isArray(d.attempts)||d.attempts.length!==9||!Array.isArray(d.clears)||d.clears.length!==10||[...d.attempts,...d.clears].some(n=>!Number.isSafeInteger(n)||n<0||n>99999999))return false;
 return value.native===null||typeof value.native==='string'&&value.native.length<=2*1024*1024;
}
function base64(bytes){let result='';for(let p=0;p<bytes.length;p+=8192)result+=String.fromCharCode(...bytes.subarray(p,p+8192));return btoa(result);}
function unbase64(text){return Uint8Array.from(atob(text),c=>c.charCodeAt(0));}

// A single committed snapshot prevents partial imports. This new namespace is
// also the requested one-time fresh start: old development records stay intact
// as a backup but are never fed back through the old migration heuristics.
export class ScoreStore{
 constructor(storage){
  this.storage=storage;this.value=fresh();this.initialized=false;
  const saved=storage.getItem(SCORE_KEY);
  if(saved!==null){const value=JSON.parse(saved);if(!valid(value))throw Error('网页版存档损坏，请先导出备份再初始化');this.value=value;}
  else{
   const legacy={};for(const key of legacyKeys){const value=storage.getItem(key);if(value!==null)legacy[key]=value;}
   if(Object.keys(legacy).length&&!storage.getItem(SCORE_BACKUP_KEY))storage.setItem(SCORE_BACKUP_KEY,JSON.stringify({savedAt:new Date().toISOString(),legacy}));
   storage.setItem(SCORE_KEY,JSON.stringify(this.value));this.initialized=true;
  }
 }
 getItem(key){if(key===recordsKey)return JSON.stringify(this.value.records);if(key===progressKey)return JSON.stringify(this.value.progress);return null;}
 setItem(key,text){const field=key===recordsKey?'records':key===progressKey?'progress':null;if(!field)throw Error('Unsupported score storage key');this.commit({...this.value,[field]:JSON.parse(text)});}
 commit(value){if(!valid(value))throw Error('存档进度字段无效');const serialized=JSON.stringify(value);this.storage.setItem(SCORE_KEY,serialized);this.value=value;}
 backup(){this.storage.setItem(SCORE_BACKUP_KEY,JSON.stringify({savedAt:new Date().toISOString(),score:this.value}));}
 import(input){const bytes=new Uint8Array(input),decoded=decodeScore(bytes),next={version:1,records:decoded.records,progress:Array.from(decoded.progress),native:base64(bytes),details:{}};if(!valid(next))throw Error('原版存档的进度超出游戏范围');this.backup();this.commit(next);return decoded;}
 reset(){this.backup();this.commit(fresh());}
 trackRecord(runtime,day,scene,previous,next){
  const p=runtime._stage_save_stats()/4;
  this.trackScene(day,scene,previous,next,runtime.HEAP32[p],runtime.HEAP32[p+1]);
 }
 trackScene(day,scene,previous,next,primary,earned){
  const key=`${String(day+1).padStart(2,'0')}-${String(scene+1).padStart(2,'0')}`;
  const d=this.value.details[key]?{attempts:[...this.value.details[key].attempts],clears:[...this.value.details[key].clears]}:{attempts:Array(9).fill(0),clears:Array(10).fill(0)},attempts=Math.max(0,next[0]-previous[0]),clears=Math.max(0,next[1]-previous[1]);
  if(primary>=0&&primary<9)d.attempts[primary]+=attempts;
  if(clears&&primary>=0&&primary<9){
   d.clears[primary]+=clears;
   if(earned&512){d.clears[9]+=clears;for(const [id,cell]of [0,6,3,1,7,4,2,5,8].entries())if(id!==primary&&(earned&(1<<cell))&&!(previous[3]&(1<<cell)))++d.clears[id];}
  }
  // Keep both parts in memory together if browser storage temporarily fails;
  // the existing scene/progress writers retry this complete snapshot.
  this.value={...this.value,records:{...this.value.records,[key]:[...next]},details:{...this.value.details,[key]:d}};
 }
 export(snapshot={}){const source=this.value.native?decodeScore(unbase64(this.value.native)):createScore();return encodeScore(source,{records:snapshot.records??this.value.records,progress:snapshot.progress??this.value.progress,details:this.value.details});}
}
