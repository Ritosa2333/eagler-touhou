import {sha256Bytes} from './multiplayer-replay.mjs';
export async function roomOptions(options){
  const url=new URL(options.netplayUrl),count=options.netplayPlayerCount,viewer=options.netplaySpectator===true,local=viewer?0:options.netplayPlayer,mode=options.netplayAdonisMode??0,loadouts=options.netplayLoadouts;
  const room=url.searchParams.get('room'),run=url.searchParams.get('run'),seed=options.netplaySeed,difficulty=options.netplayDifficulty;
  if(options.netplayMode!=='lan'||!['ws:','wss:'].includes(url.protocol)||url.username||url.password||url.hash||!/^thkkdmp-[A-Za-z0-9_-]+$/.test(room||'')||!/^\d+$/.test(run||'')||Number(run)<1||![2,3].includes(count)||!Number.isInteger(local)||local<0||local>=count||![0,1].includes(mode))throw Error('海恵堂房间参数无效');
  if(!Number.isInteger(seed)||seed<0||seed>65535||!Number.isInteger(difficulty)||difficulty<0||difficulty>4||!Array.isArray(loadouts)||loadouts.length!==count||loadouts.some(p=>!p||!Number.isInteger(p.character)||p.character<0||p.character>2||!Number.isInteger(p.shot)||p.shot<0||p.shot>2))throw Error('海恵堂房间机体或难度无效');
  const automatic=options.netplayInputDelayAuto??true,delay=mode===1?options.netplayInputDelay??0:0,challengeOption=options.netplayChallengeMode,fallbackOption=options.netplayAllowWebsocketFallback;
  if(typeof automatic!=='boolean'||!Number.isInteger(delay)||delay<0||delay>9||
     challengeOption!==undefined&&typeof challengeOption!=='boolean'||fallbackOption!==undefined&&typeof fallbackOption!=='boolean')throw Error('海恵堂输入时序选项无效');
  const challenge=challengeOption===true,fallback=fallbackOption===true;
  if(viewer&&(typeof options.netplaySpectatorId!=='string'||!/^[A-Za-z0-9_-]{8,64}$/.test(options.netplaySpectatorId)))throw Error('海恵堂旁观身份无效');
  const hashBytes=await sha256Bytes(new TextEncoder().encode(`thkkdmp:${room}:${run}`)),hash=new DataView(hashBytes.buffer,hashBytes.byteOffset,hashBytes.byteLength),sessionId=(BigInt(hash.getUint32(4,true)||1)<<32n)|BigInt(hash.getUint32(0,true));
  return {url:url.href,sessionId:String(sessionId),count,local,host:0,seed,difficulty,selections:loadouts.map(p=>p.character*3+p.shot),challenge,mode:mode===1?'delay':'rollback',delay,automatic,allowWebsocketFallback:fallback,spectatorId:viewer?options.netplaySpectatorId:null};
}
