// 联机 Replay 的原生列表与保存服务：C++ MenuReplay 只读取文本，文件与编码留在网页层。
import {inspectMultiplayerReplayHeader} from './multiplayer-replay.mjs';
const difficulties=['Easy','Normal','Hard','Lunatic','EX'];
const letters=['R','M','S'];
const extension='.thkkdmpr';
function characterList(selections){
  return selections.map(value=>`${letters[Math.floor(value/3)]}${value%3+1}`).join(' ');
}
function resultLabel(header){
  if(header.ending==='disconnected')return 'DISC';
  if(header.result==='gameover')return 'WIPED';
  if(header.result==='extra-clear')return 'EX';
  if(header.result==='ending')return 'CLEAR';
  if(header.ending==='complete')return header.session.difficulty===4?'EX':'CLEAR';
  return 'STOP';
}
function sanitize(name){
  const cleaned=String(name||'').replace(/[^A-Za-z0-9_]/g,'_').replace(/^_+|_+$/g,'');
  return (cleaned||'PLAYER').slice(0,12);
}
export function createMultiplayerReplayUi({core,saveRoot,sync,getRecording,getTerminal}){
  let cached=null,pending=null,save={state:0,error:''},lastPath=null;
  const fullPath=path=>`${saveRoot}/${path}`;
  const replayRoot=`${saveRoot}/replay`;
  function files(){
    let names=[];try{names=core.FS.readdir(replayRoot);}catch{return [];}
    return names.filter(name=>name!=='.'&&name!=='..'&&name.endsWith(extension)).map(name=>{
      const path=`replay/${name}`,full=fullPath(path);
      return {path,name,full,mtime:core.FS.stat(full).mtime.getTime()};
    }).sort((a,b)=>b.mtime-a.mtime||b.path.localeCompare(a.path)).slice(0,13);
  }
  function readHeader(file){
    const stat=core.FS.stat(file.full);
    const buffer=new Uint8Array(Math.min(stat.size,65552));
    const stream=core.FS.open(file.full,'r');
    try{core.FS.read(stream,buffer,0,buffer.length,0);}finally{core.FS.close(stream);}
    return inspectMultiplayerReplayHeader(buffer,stat.size);
  }
  function describe(file){
    const name=file.name.slice(0,-extension.length);
    try{
      const info=readHeader(file),header=info.header,session=header.session;
      return {path:file.path,name:name.slice(0,13),players:`${session.count}P`,characters:characterList(session.selections).slice(0,12),difficulty:difficulties[session.difficulty]||'?',frames:String(info.count).slice(0,6),ending:resultLabel(header),usable:true};
    }catch{
      return {path:file.path,name,players:'?',characters:'',difficulty:'',frames:'',ending:'BAD',usable:false};
    }
  }
  function rows(){
    if(!cached)cached=files().map(describe);
    return cached;
  }
  function exists(path){
    try{core.FS.stat(fullPath(path));return true;}catch{return false;}
  }
  function newPath(name){
    const base=sanitize(name);let path=`replay/mp-${base}${extension}`;
    for(let index=2;exists(path);++index)path=`replay/mp-${base}-${index}${extension}`;
    return path;
  }
  function recordingEnding(){
    const terminal=getTerminal?.();
    if(!terminal)return {ending:'stopped',result:null};
    if(terminal.truncated)return {ending:'disconnected',result:terminal.kind||null};
    if(terminal.kind==='gameover')return {ending:'stopped',result:'gameover'};
    if(terminal.kind==='ending'||terminal.kind==='extra-clear')return {ending:'complete',result:terminal.kind};
    return {ending:'stopped',result:null};
  }
  return {
    row(index){
      const list=rows();
      if(!Number.isInteger(index)||index<0||index>=list.length)return '';
      const entry=list[index];
      return ['1',entry.usable?'1':'0',entry.name,entry.players,entry.characters,entry.difficulty,entry.frames,entry.ending].join('\t');
    },
    labels(){
      const session=getRecording?.()?.header?.session;
      if(!session)return '';
      return [characterList(session.selections),difficulties[session.difficulty]||''].join('\t');
    },
    beginSave(slot,name){
      if(pending)return false;
      const list=rows();
      let target;
      if(Number.isInteger(slot)&&slot>=0&&slot<list.length){
        if(!list[slot].usable){save={state:2,error:'联机录像不可用'};return false;}
        target=list[slot].path;
      }else if(Number.isInteger(slot)&&slot>=0&&slot<13)target=newPath(name);
      else{save={state:2,error:'联机录像槽位无效'};return false;}
      const recording=getRecording?.();
      if(!recording){save={state:2,error:'本次对局没有录像'};return false;}
      const {ending,result}=recordingEnding();
      save={state:0,error:''};lastPath=target;
      pending=(async()=>{
        try{
          const bytes=await recording.encode(ending,result);
          const full=fullPath(target);core.FS.mkdirTree(replayRoot);core.FS.writeFile(full,bytes);
          await sync(false);
          save={state:1,error:''};
        }catch(error){save={state:2,error:error?.message||String(error)};}
      })().finally(()=>{pending=null;});
      return true;
    },
    saveState(){return {state:save.state,error:save.error};},
    status(){return {state:save.state,error:save.error,path:lastPath,pending:!!pending};},
    invalidate(){cached=null;},
  };
}
