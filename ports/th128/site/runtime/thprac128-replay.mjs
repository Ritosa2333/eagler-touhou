// Original modern USER/PRAC layout from thprac_games.cpp b5beb37a91e322d985c8f89bb6377d55bcf07734.
// MIT license retained in licenses/THPRAC-MIT.txt. File identity is consistency, not publisher authentication.
import {decodeReplay,encodeReplay} from './replay.mjs';
import {readTouchReplay,installTouchReplay,touchReplaySnapshot} from './touch-replay.mjs';
import {createThprac128Session,readThprac128Native} from './thprac128.mjs';
import {validateThprac128ToolHistory,installThprac128ToolPlayback} from './thprac128-tools.mjs';
const PRAC=0x43415250,SCHEMA='th128-thprac-web-replay/1',encoder=new TextEncoder();
function identity(input){if(!input||typeof input!=='object'||typeof input.coreSHA256!=='string'||typeof input.resourceSHA256!=='string'||!['coreSHA256','resourceSHA256'].every(k=>/^[a-f0-9]{64}$/.test(input[k])))throw new Error('practice core/resource SHA identity required');return Object.freeze({coreSHA256:input.coreSHA256,resourceSHA256:input.resourceSHA256});}
// Exact known builds, in input-compatible order. Keep the resource identity
// check even when an older build used the same native replay format.
const practiceReplayCoreHistory=[
 'b3c05ff0b1e1016887fd73335ee6fa1443b2cdd6781a470bdf5f0487f39976a3',
 '54e68d7320a9966feba767e18e481fb0f4f116bcfabeb63da71da68afce59ee1',
 '1bd134af624d261fb8adeab60c9811cbdbdd8afc030a4b9e851ea60810cc7c33',
 '08d50846e7cf67a89076c56653cbf6676dc48956ddf61c94b877559054ee5e04',
 '0ac44b48f08ca6afac2ad9d7cbd52424ec4b04da6d402931137df11e41397621',
 '54e8c73cabdadd627ffd90d0f7566fc8682caf5be0fd7c917d0bb459430f96d9',
 'ee582188cf319c996c17d4abc45bd1cb9efd6dea55fb151337b945e690b9dfce',
 'a6eeec124b0102d0d25c2b2088f17fef039fdc332626fc92822569911cf72e50',
 'afe9b6741268411d13a64b8c06a829dcd6a8c0099bbc8c5619d82720e8a04030',
 '9ffa91c25578c12195aecf885b3822c4535c041e3b9cf10a2610c5611015a40f',
 '7a33f655310ebdc912b61b953dbdaf35afa22ccf09a14290c7660a1dd8a1f1a4',
];
export function practiceReplayCompatibility(recorded,current,{legacyLaserIce=false,equivalentCoreSHA256=null}={}){
 const previous=identity(recorded),runtime=identity(current);
 if(previous.resourceSHA256!==runtime.resourceSHA256)return null;
 // The sibling hash comes from the selected, verified Runtime package, never the Replay.
 if(previous.coreSHA256===runtime.coreSHA256||previous.coreSHA256===equivalentCoreSHA256)return 'current';
 const old=practiceReplayCoreHistory.indexOf(previous.coreSHA256);
 if(old<0)return null;
 if(legacyLaserIce)return 'legacy-laser-ice';
 return practiceReplayCoreHistory.indexOf(runtime.coreSHA256)>old?'current':null;
}
export function practiceReplayMatchesRuntime(recorded,current,options){
 return practiceReplayCompatibility(recorded,current,options)!==null;
}
export function validateThprac128ReplayInitial(value){
 if(value==null)return null;if(!value||typeof value!=='object'||Array.isArray(value)||typeof value.header!=='string'||!/^[0-9a-f]{288}$/.test(value.header)||Object.keys(value).some(k=>!['header','power','gameCalls','displaySeed','displayCalls'].includes(k)))throw new Error('Invalid practice carried Replay initial block');
 for(const [key,max]of [['power',10000],['gameCalls',0xffffffff],['displaySeed',65535],['displayCalls',0xffffffff]])if(!Number.isSafeInteger(value[key])||value[key]<0||value[key]>max)throw new Error('Invalid practice carried Replay initial '+key);return Object.freeze({...value});
}
function initialPacket(value){const v=validateThprac128ReplayInitial(value);if(!v)return null;const b=Uint8Array.from(v.header.match(/../g),x=>parseInt(x,16)),out=new Uint8Array(160);out.set(b);const w=new DataView(out.buffer);[v.power,v.gameCalls,v.displaySeed,v.displayCalls].forEach((n,i)=>w.setUint32(144+i*4,n,true));return out;}
function matchInitial(stage,rank,session,initial){
 const p=session.params,s=stage;if(p.mode!==1||s.stage!==p.stage+1||rank!==session.difficulty||s.numFrames<1||s.continues!==0)throw new Error('practice RPY stage/rank identity differs');
 if(initial){const raw=initialPacket(initial).subarray(0,144);if(s.rawHeader.length!==144||!raw.every((v,i)=>v===s.rawHeader[i]))throw new Error('Practice carried initial header differs from actual recorded RPY');}
 else if(s.scoreRaw!==p.score/10||s.motivationRaw!==p.motivation||s.perfectFreezeRaw!==p.perfect_freeze||s.freezeArea!==p.ice_area)throw new Error('practice RPY initial resource identity differs from thprac params');
}
function auxiliaryHistory(rows,worldFrames,frames){
 if(!Number.isSafeInteger(worldFrames)||worldFrames<frames||worldFrames>1000000||!Array.isArray(rows)||rows.length>12000||worldFrames!==frames+rows.length)throw new Error('Practice actual World/input auxiliary frame extent differs');
 let prior=-1;return Object.freeze(rows.map(row=>{if(!Array.isArray(row)||row.length!==4||!Number.isSafeInteger(row[0])||row[0]<=prior||row[0]>=worldFrames||row.slice(1).some(v=>!Number.isSafeInteger(v)||v<0||v>65535))throw new Error('Practice auxiliary input order/word extent differs');prior=row[0];return Object.freeze(row.slice());}));
}
function stagePlans(decoded,session,source){
 const ids=identity(source),hasPlans=source.stages!==undefined,rows=hasPlans?source.stages:[{params:session.params,identity:ids,initial:source.initial,tools:source.tools,worldFrames:decoded.stages[0]?.numFrames,auxiliary:[]}];
 if(!Array.isArray(rows)||rows.length!==decoded.stages.length||rows.length<1||rows.length>3)throw new Error('Practice RPY stage plan count differs');
 const next={1:[2,4],2:[3],4:[5],6:[7,9],7:[8],9:[10],11:[12,14],12:[13],14:[15]};
 return Object.freeze(rows.map((row,index)=>{if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).some(k=>!['params','identity','initial','tools','worldFrames','auxiliary'].includes(k)))throw new Error('Practice stage plan fields rejected');const owned=createThprac128Session(row.params,session.difficulty),initial=validateThprac128ReplayInitial(row.initial),stage=decoded.stages[index],fixed=identity(row.identity??ids);if(fixed.coreSHA256!==ids.coreSHA256||index===0&&fixed.resourceSHA256!==ids.resourceSHA256)throw new Error('Practice per-stage core/resource identity differs');if(index===0&&JSON.stringify(owned.params)!==JSON.stringify(session.params))throw new Error('Practice origin parameter identity differs');if(index&&!next[decoded.stages[index-1].stage]?.includes(stage.stage))throw new Error('Practice recorded natural stage order differs');if(index&&(owned.params.section!==0||owned.params.phase!==0||owned.params.dlg!==false||!initial))throw new Error('Practice next-stage continuation initial identity unavailable');matchInitial(stage,decoded.metadata.rank,owned,initial);const worldFrames=row.worldFrames??stage.numFrames,auxiliary=auxiliaryHistory(row.auxiliary??[],worldFrames,stage.numFrames),tools=validateThprac128ToolHistory(row.tools??{events:[],speed:[]},worldFrames);return Object.freeze({session:owned,initial,tools,identity:fixed,worldFrames,auxiliary});}));
}
function savedPlans(plans){return plans.map(p=>({params:p.session.params,identity:p.identity,initial:p.initial,tools:p.tools,worldFrames:p.worldFrames,auxiliary:p.auxiliary}));}
function jsonBlock(session,source){const value={version:'2.3.1.1',game:'th128',...session.params,_web:{schema:SCHEMA,...source}},data=encoder.encode(JSON.stringify(value));if(data.length>1024*1024)throw new Error('practice PRAC JSON budget');const size=(data.length+13+3)&~3,raw=new Uint8Array(size),v=new DataView(raw.buffer);v.setUint32(0,0x52455355,true);v.setUint32(4,size,true);v.setUint32(8,PRAC,true);raw.set(data,12);return{headerRaw:raw.slice(0,12),kind:PRAC,data:raw.slice(12),raw};}
export function attachThprac128Replay(bytes,input,source){
 const session=createThprac128Session(input.params,input.difficulty),fixed=identity(source),decoded=decodeReplay(bytes),plans=stagePlans(decoded,session,source);
 if(decoded.userBlocks.some(b=>b.kind===PRAC))throw new Error('duplicate PRAC practice metadata already present');if(decoded.fileTailRaw.length)throw new Error('practice PRAC cannot replace an unknown trailing container');
 const extra=source.stages!==undefined?{stages:savedPlans(plans)}:{tools:plans[0].tools,...(plans[0].initial?{initial:plans[0].initial}:{})};decoded.userBlocks.push(jsonBlock(session,{...fixed,...extra}));const file=encodeReplay(decoded),read=readThprac128Replay(file,fixed);if(!read||JSON.stringify(read.session.params)!==JSON.stringify(session.params))throw new Error('practice metadata full RPY readback differs');return file;
}
export function readThprac128Replay(bytes,expectedIdentity){
 const decoded=decodeReplay(bytes),blocks=decoded.userBlocks.filter(b=>b.kind===PRAC);if(!blocks.length)return null;
 if(blocks.length!==1||decoded.userBlocks.at(-1)!==blocks[0]||decoded.fileTailRaw.length)throw new Error('duplicate or trailing PRAC metadata');const data=blocks[0].data;if(data.length<4||blocks[0].raw.length%4||data.length>1024*1024+4)throw new Error('PRAC padding or size mismatch');
 const zero=data.indexOf(0);if(zero<0||data.subarray(zero).some(v=>v!==0))throw new Error('PRAC JSON null padding mismatch');const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data.subarray(0,zero)));if(!value||value.game!=='th128'||value.version!=='2.3.1.1'||value._web?.schema!==SCHEMA)throw new Error('unsupported practice PRAC game/version');
 const{game,version,_web,...params}=value,source=identity(_web);if(expectedIdentity){const expected=identity(expectedIdentity);if(source.coreSHA256!==expected.coreSHA256||source.resourceSHA256!==expected.resourceSHA256)throw new Error('practice replay core/resource identity revision mismatch');}
 const session=createThprac128Session(params,decoded.metadata.rank),stages=stagePlans(decoded,session,_web);return Object.freeze({session,stages,initial:stages[0].initial,tools:stages[0].tools,identity:source,playLock:true,sourceAuthentication:false,version,stage:decoded.stages[0].stage,seed:decoded.stages[0].seed,frames:decoded.stages.reduce((n,s)=>n+s.numFrames,0)});
}
export class Thprac128ReplayPlayback{
 #file;#stages;#metadata;#touch;#module=null;#preparedModule=null;#natural=false;#closed=false;#index=0;#pending=0;
 constructor(bytes,slot,expectedIdentity){if(!(bytes instanceof Uint8Array)||!Number.isInteger(slot)||slot<0||slot>=75)throw new Error('practice replay file/slot identity rejected');this.#file=bytes.slice();this.#touch=readTouchReplay(decodeReplay(this.#file));this.#metadata=readThprac128Replay(this.#file,expectedIdentity);if(!this.#metadata)throw new Error('practice PRAC metadata missing');this.#stages=decodeReplay(this.#file).stages.map(s=>({...s,rawHeader:s.rawHeader.slice(),inputRaw:s.inputRaw.slice()}));for(let i=0;i<this.#stages.length;i++)if(this.#touch?.[i]?.auxiliary&&JSON.stringify(this.#touch[i].auxiliary)!==JSON.stringify(this.#metadata.stages[i].auxiliary))throw new Error('Practice auxiliary Replay owners differ');this.slot=slot;this.totalFrames=this.#metadata.frames;this.selectedChoice=0;}
 current(){if(this.#closed)throw new Error('practice replay owner closed');return this.#metadata.stages[this.#pending];}
 get playLock(){return !this.#closed;}
 get tools(){return this.current().tools;}
 get identity(){return this.current().identity;}
 get session(){return this.current().session;}
 firstSelection(){const plan=this.current(),s=this.#stages[this.#pending];return{stage:s.stage,difficulty:plan.session.difficulty,seed:s.seed,progress:0,autoFlow:true,debugExtra:s.stage===16,thprac:plan.session,thpracReplayIdentity:plan.identity};}
 stageInitial(){this.current();const s=this.#stages[this.#pending];return{stage:s.stage,seed:s.seed,horizontal:s.positionRaw[0],vertical:s.positionRaw[1],frozenArea:s.freezeArea,motivation:s.motivationRaw,perfect:s.perfectFreezeRaw,rawHeader:s.rawHeader.slice()};}
 stageChoices(){this.current();return this.#stages.map((s,index)=>({stage:s.stage,available:true,recordedIndex:index,frames:s.numFrames,scoreRaw:this.#stages[index+1]?.scoreRaw??decodeReplay(this.#file).metadata.scoreRaw}));}
 stageChoicePacket(){const packet=new Uint8Array(72),v=new DataView(packet.buffer);v.setUint32(0,0x31545352,true);v.setUint32(4,this.slot,true);v.setUint32(8,decodeReplay(this.#file).metadata.route,true);v.setUint32(12,this.session.difficulty,true);this.stageChoices().forEach((s,i)=>[1,s.stage,s.scoreRaw,s.frames].forEach((n,k)=>v.setUint32(24+i*16+k*4,n,true)));return packet;}
 chooseStage(choice){if(this.#closed||this.#module||!Number.isInteger(choice)||choice<0||choice>=this.#stages.length)throw new Error('practice replay recorded stage unavailable');this.#index=this.#pending=choice;this.selectedChoice=choice;return this.firstSelection();}
 stagePacket(){const plan=this.current(),s=this.#stages[this.#pending],extra=plan.auxiliary.length?16+plan.auxiliary.length*16:0,b=new Uint8Array(144+s.inputRaw.length+extra);b.set(s.rawHeader);b.set(s.inputRaw,144);if(extra){const v=new DataView(b.buffer),base=144+s.inputRaw.length;[0x58554150,plan.worldFrames,plan.auxiliary.length,0].forEach((n,i)=>v.setUint32(base+i*4,n,true));plan.auxiliary.forEach((r,i)=>r.forEach((n,k)=>v.setUint32(base+16+i*16+k*4,n,true)));}return b;}
 prepareNativeStage(module,{naturalCarry=false}={}){const plan=this.current();if(this.#module||this.#preparedModule)throw new Error('practice replay native preparation already owned');this.#natural=naturalCarry;if(!plan.initial||naturalCarry){this.#preparedModule=module;return;}if(typeof module?._th128_world_prepare_thprac_replay_initial!=='function')throw new Error('Practice carried Replay native preparation unavailable');const bytes=initialPacket(plan.initial),p=module._malloc(bytes.length);try{module.HEAPU8.set(bytes,p);if(module._th128_world_prepare_thprac_replay_initial(p,bytes.length)!==1)throw new Error(module.UTF8ToString(module._th128_world_error())||'Practice carried Replay initial preparation rejected');}finally{module._free(p);}this.#preparedModule=module;}
 bindNativeStage(module){const plan=this.current();if(this.#module||typeof module?._th128_world_thprac_replay_playback_load!=='function')throw new Error('practice replay native owner unavailable');if(plan.initial&&!this.#natural){if(this.#preparedModule!==module||typeof module._th128_world_restore_thprac_replay_initial!=='function'||module._th128_world_restore_thprac_replay_initial()!==1)throw new Error(module.UTF8ToString(module._th128_world_error())||'Practice carried Replay initial restore rejected');}if(this.#natural&&plan.initial){const r=readThprac128Native(module,plan.session),n=plan.initial,g=r.entryRandom?.game,d=r.entryRandom?.display;if(this.#preparedModule!==module||!r.continued||r.actual.ice_power!==n.power||g?.calls!==n.gameCalls||g?.seed!==this.#stages[this.#pending].seed||d?.seed!==n.displaySeed||d?.calls!==n.displayCalls)throw new Error('Practice natural carry resource/RNG receipt differs');}if(typeof module._th128_world_thprac_tools_playback==='function'){const r=readThprac128Native(module,plan.session);installThprac128ToolPlayback(module,plan.tools.events,r.generation);}else if(plan.tools.events.length)throw new Error('Practice tool playback native ABI missing');const bytes=this.stagePacket(),p=module._malloc(bytes.length);try{module.HEAPU8.set(bytes,p);if(module._th128_world_thprac_replay_playback_load(p,bytes.length)!==1)throw new Error(module.UTF8ToString(module._th128_world_error())||'practice native input binding rejected');}finally{module._free(p);}installTouchReplay(module,this.#touch?.[this.#pending]);this.#module=module;this.#index=this.#pending;this.#preparedModule=null;return this.snapshot();}
 snapshot(){if(this.#closed||!this.#module)throw new Error('practice replay native owner unavailable');const r=JSON.parse(this.#module.UTF8ToString(this.#module._th128_world_replay_playback_state())),s=this.#stages[this.#index],plan=this.#metadata.stages[this.#index];if(r.active!==true||r.stage!==s.stage||r.rank!==plan.session.difficulty||r.frames!==s.numFrames||!Number.isSafeInteger(r.consumed)||r.consumed<0||r.consumed>r.frames||r.complete!==(r.consumed===r.frames)||!r.auxiliaryKnown||!Number.isSafeInteger(r.generation)||r.generation<1)throw new Error('practice playback actual native receipt differs');const worldConsumed=r.worldConsumed??r.consumed;if(!Number.isSafeInteger(worldConsumed)||worldConsumed<0||worldConsumed>plan.worldFrames||r.worldFrames!==undefined&&r.worldFrames!==plan.worldFrames||r.auxiliaryFrames!==undefined&&r.auxiliaryFrames!==plan.auxiliary.length)throw new Error('practice playback actual auxiliary World receipt differs');const complete=r.complete&&worldConsumed===plan.worldFrames&&(r.auxiliaryConsumed??0)===plan.auxiliary.length;return touchReplaySnapshot({...r,complete,slot:this.slot,stageIndex:this.#index,totalStages:this.#stages.length,totalFrames:this.totalFrames,consumedTotal:this.#stages.slice(0,this.#index).reduce((n,s)=>n+s.numFrames,0)+r.consumed,playLock:true},this.#touch?.[this.#index]);}
 hasNext(){return this.#index+1<this.#stages.length;}
 prepareNaturalHandoff(transition){const s=this.snapshot(),next=this.#stages[this.#index+1];if(!s.complete||!next||transition?.requested!==true||transition.currentId!==s.stage||transition.nextId!==next.stage)throw new Error('practice actual natural transition differs from next recorded stage');this.#pending=this.#index+1;this.#module=null;this.#preparedModule=null;this.#natural=true;const n=this.firstSelection();return{stage:n.stage,seed:n.seed,thprac:n.thprac,thpracReplayIdentity:n.thpracReplayIdentity};}
 restartSelected(){if(this.#closed)throw new Error('practice replay owner closed');const p=new Thprac128ReplayPlayback(this.#file,this.slot,this.#metadata.identity);p.chooseStage(this.selectedChoice);return p;}
 cancel(){if(this.#closed)return;if(this.#module&&this.#module._th128_world_replay_playback_cancel()!==1)throw new Error('practice replay cancellation rejected');this.#closed=true;this.#module=null;this.#preparedModule=null;}
}
