import {createPc98MatchIndex} from './pc98-match-index.mjs';
export function spectatorNextDelay(budget,tick,workMs,hasInput){
  return hasInput?Math.min(8,Math.max(0,(1-budget)*tick-workMs)):8;
}
// A viewer owns its replica and only receives the host's confirmed prefix.
export function createLocalSpectator({game,options,createReplica,validateHeader,validateRow,validatePointIndex,readLocalPoint,stable,smoothPresentation=false,orderedLive=false,bufferedLive=false,joinLive=true,channelFactory=name=>new BroadcastChannel(name),onHeader=()=>{},onFrame=()=>{},onEvent=()=>{},onError=()=>{}}){
  const url=new URL(options.netplayUrl),room=url.searchParams.get('room'),run=url.searchParams.get('run');
  if(!room||!run)throw Error('观战房间身份无效');
  const viewer=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
  const channel=channelFactory(`pc98-room-${game}-${room}-${run}`),rows=[];
  let matches=createPc98MatchIndex(game),pendingSession=false;
  const abort=new AbortController();
  let header,identity,replica,available=0,minFrame=0,end=null,points=[],closed=false,busy=false,booting=false,paused=false,following=joinLive,target=null,pendingLive=false,generation=0,timer=null,pullTimer=null,frames=0;
  let last=performance.now(),lastPresent=0,budget=0;
  let buffering=bufferedLive;
  let paint=null;
  function cancelPump(){
    clearTimeout(timer);
    if(paint!==null){cancelAnimationFrame(paint);paint=null;}
  }
  let catching=false,delayed=false,delayFrames=0,catchSince=0,catchStartLag=0,liveEstablished=false;
  const liveDelay=tick=>Math.round((smoothPresentation&&game!=='01'?1200:600)/tick);
  const fail=error=>{stop();onError(error);};
  function stop(){if(closed)return;closed=true;abort.abort();cancelPump();clearInterval(pullTimer);channel.close();replica?.stop();}
  function pull(){if(!closed)channel.postMessage({type:'pull',viewer,first:rows.length});}
  function resetSession(){
    pendingSession=false;generation++;replica?.stop();replica=null;rows.length=0;matches=createPc98MatchIndex(game);
    header=identity=undefined;available=minFrame=frames=budget=0;end=null;points=[];target=null;pendingLive=false;
    catching=delayed=liveEstablished=false;buffering=bufferedLive;catchSince=0;last=performance.now();cancelPump();
    onEvent({type:'waiting'});pull();
  }
  function nextSession(latest=false){if(!channel.nextSession?.(latest))return false;resetSession();pendingLive=latest;pendingSession=channel.pendingSessions>0;return true;}
  function liveTarget(frame){
    const delay=end?0:orderedLive||['02','04'].includes(game)?liveDelay(header?.tickMs||1000/60):0;
    target=Math.max(minFrame,frame-delay);delayed=false;catchSince=0;
    if(replica&&target<=replica.frame)target=null;
    catching=target!==null;
  }
  channel.onreset=()=>{if(!closed)pendingSession=true;};
  async function pump(){
    if(closed||busy||!replica)return;
    if(pendingSession&&!paused&&end&&replica.frame===end.frame&&nextSession())return;busy=true;
    const owner=replica;let nextDelay=8;
    try{
      const now=performance.now(),tick=header.tickMs;
      const lag=rows.length-owner.frame,normalDelay=liveDelay(tick);
      // Keep a reserve at startup and after an underrun, but spend it freely
      // between publications. Waiting time never becomes playback credit.
      if(bufferedLive&&target===null){
        if(!lag)buffering=true;
        if(buffering&&(lag>=normalDelay||end))buffering=false;
        if(paused||buffering){budget=0;last=now;return;}
      }
      // Preserve fractional time without building up a fast-forward backlog.
      budget=Math.min(bufferedLive?2:8,budget+(now-last)/tick);
      last=now;
      // Once picture is flowing, an input burst increases the buffer; it
      // does not switch an ordered viewer into a frame-skipping catch-up.
      catching=target!==null||!bufferedLive&&joinLive&&following&&!delayed&&(!orderedLive||!liveEstablished)&&lag>normalDelay+30;
      if(catching&&following&&!bufferedLive){
        if(!catchSince){catchSince=now;catchStartLag=lag;}
        else if(now-catchSince>=4000){
          if(smoothPresentation&&catchStartLag-lag>=(header.spectatorInputOnly?1:30)){catchSince=now;catchStartLag=lag;}
          else{delayed=true;delayFrames=lag;target=null;catching=false;}
        }
      }else catchSince=0;
      const delay=delayed?delayFrames:normalDelay;
      const limit=catching?32:smoothPresentation?Math.min(1,Math.floor(budget)):Math.floor(budget);
      const edge=!bufferedLive&&following&&!end&&target===null&&!catching?Math.min(rows.length,Math.max(1,rows.length-delay)):rows.length;
      let count=0;
      while(!closed&&owner===replica&&(!paused||target!==null)&&owner.frame<edge&&count<limit){
        if(target!==null&&owner.frame>=target)break;
        if(owner.advanceBatch){const first=owner.frame,end=Math.min(edge,first+limit-count,target??edge),batch=rows.slice(first,end);await owner.advanceBatch(batch);const advanced=owner.frame-first;count+=advanced;if(advanced<batch.length)break;}
        else{await owner.advance(rows[owner.frame]);count++;}
      }
      if(!catching)budget=Math.max(0,budget-count);
      const reached=owner===replica&&target!==null&&owner.frame>=target;
      if(reached){
        target=null;paused=!following;
        if(bufferedLive){catching=false;buffering=false;budget=0;last=performance.now();}
      }
      if(bufferedLive&&owner.frame===rows.length&&!end)buffering=true;
      if(orderedLive&&count&&following&&!catching&&(delayed||available-owner.frame<=normalDelay+30))liveEstablished=true;
      if(count&&owner===replica&&(reached||!catching||performance.now()-lastPresent>=150)){await owner.present();lastPresent=performance.now();}
      // Include simulation, worker messaging and presentation in the tick budget.
      // Sleeping another fixed 8 ms after that work caps even fast viewers well
      // below the game's rate.
      if(smoothPresentation&&!catching&&!paused){
        nextDelay=spectatorNextDelay(budget,tick,performance.now()-last,owner.frame<edge);
      }
    }catch(error){if(!closed&&owner===replica)fail(error);}finally{
      busy=false;
      if(!closed){
        if(bufferedLive&&!catching&&!paused&&!buffering&&typeof requestAnimationFrame==='function')
          paint=requestAnimationFrame(pump);
        else timer=setTimeout(pump,catching?0:nextDelay);
      }
    }
  }
  async function boot(){
    if(booting||replica||closed)return;booting=true;
    const own=generation;
    try{const r=await createReplica(header,{onFrame:bitmap=>{onFrame(bitmap);frames++;},onEvent,signal:abort.signal});if(closed||own!==generation){r.stop();return;}replica=r;
      if(bufferedLive&&following&&target===null&&!end)liveTarget(available);
      const destination=target??(joinLive?rows.length:minFrame),point=points.filter(p=>p.frame>0&&p.frame<=destination).at(-1);
      if(point&&readLocalPoint){const base=points[0],baseBytes=await readLocalPoint(channel,viewer,base,abort.signal),bytes=await readLocalPoint(channel,viewer,point,abort.signal);
        const restored=await r.restore(bytes,baseBytes);if(restored.frame!==point.frame||restored.proof!==rows[point.frame-1].proof)throw Error('观战检查点与确认历史不一致');}
      if(closed||own!==generation)return;last=performance.now();await replica.present();void pump();}
    catch(error){if(!closed&&own===generation)fail(error);}finally{booting=false;if(!closed&&!replica&&own!==generation)void boot();}
  }
  channel.onmessage=({data})=>{
    if(closed||data?.type!=='slice'||data.viewer!==viewer)return;
    try{
      validateHeader(data.header);if(data.header.game!==game)throw Error('观战作品不匹配');
      const nextIdentity=stable(data.header);if(identity&&identity!==nextIdentity)throw Error('观战来源身份改变');
      if(!Array.isArray(data.rows)||data.rows.length>60||!Number.isSafeInteger(data.first)||data.first<0||!Number.isSafeInteger(data.available)||data.available<0)throw Error('观战历史无效');
      if(rows.length===0&&!replica&&data.min>0){if(!Number.isSafeInteger(data.min)||data.min<data.first||data.min>data.available)throw Error('观战局起点无效');rows.length=data.first;minFrame=data.min;}
      if(data.first<rows.length){if(data.first+data.rows.length>rows.length||data.rows.some((row,i)=>stable(row)!==stable(rows[data.first+i])))throw Error('观战历史重传冲突');return;}
      if(data.first!==rows.length||data.available<rows.length+data.rows.length||data.available<available)throw Error('观战历史缺帧');
      data.rows.forEach((row,i)=>validateRow(row,data.header,rows.length+i));
      if(data.end&&(data.end.frame!==data.available||typeof data.end.reason!=='string'))throw Error('观战结束边界无效');
      if(end&&stable(end)!==stable(data.end))throw Error('观战结束边界改变');
      const index=validatePointIndex?validatePointIndex(data.points||[],data.available):[];
      for(let i=0;i<points.length;i++)if(stable(points[i])!==stable(index[i]))throw Error('已发布观战检查点改变');
      if(!header){header=data.header;matches=createPc98MatchIndex(game,{perMatch:header.nativeMatch===true});onHeader(header);}identity??=nextIdentity;matches.append(data.rows,data.first);rows.push(...data.rows);available=data.available;end=data.end||end;points=index;
      if(pendingLive){pendingLive=false;liveTarget(data.available);}
      if(!replica&&channel.ready!==false)void boot();if(rows.length<available)pull();
    }catch(error){fail(error);}
  };
  pullTimer=setInterval(pull,50);pull();
  return {stop,pause(value){
      paused=!!value;
      if(bufferedLive){if(paused)following=false;catching=false;budget=0;}
      else if(joinLive)following=!paused;
      target=null;pendingLive=false;last=performance.now();
    },
    seek(frame){if(!Number.isInteger(frame)||frame<minFrame||frame>rows.length)throw Error('观战位置无效');following=false;paused=true;target=frame;catching=true;
      if(!replica||frame<replica.frame){cancelPump();generation++;replica?.stop();replica=null;void boot();}},
    live(){following=true;paused=false;if(pendingSession&&nextSession(true))return;if(!header){pendingLive=true;return;}liveTarget(rows.length);},
    get frame(){return replica?.frame??minFrame;},get min(){return minFrame;},get executed(){return replica?.executed??0;},get received(){return rows.length;},get frames(){return frames;},
    get nodes(){return matches.nodes.filter(node=>node.frame>=minFrame-1).map(node=>node.frame<minFrame?{...node,frame:minFrame}:node);},get paused(){return paused;},get following(){return following;},get catching(){return catching;},get seeking(){return target!==null||!replica||!frames||paused&&busy;},get target(){return target??(following?rows.length:this.frame);},get ended(){return !!end&&replica?.frame===end.frame;}};
}
