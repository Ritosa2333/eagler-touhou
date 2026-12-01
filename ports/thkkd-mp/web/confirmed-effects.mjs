const cloneMap=map=>new Map([...map].map(([key,value])=>[key,{...value}]));
const audioOps=new Set([0x43e010,0x43fd40,0x440240,0x4425f0]);
const videoOps=new Set([0x403e20,0x406770,0x406690,0x406700]);

export class ConfirmedEffects {
  constructor(platform){
    this.platform=platform;this.original=platform.call.bind(platform);this.enabled=false;
    this.frames=new Map();this.audio=new Map();this.video=new Map();this.resources=new Map();this.cache=new Map();
    this.soundObjects=new Set();this.graphObjects=new Set();this.committed=[];
    platform.call=(...args)=>this.call(...args);
    platform.beginMultiplayer=seed=>this.reset(seed);
    platform.recordSessionFile=(path,bytes)=>this.record({kind:'file',path,bytes:new Uint8Array(bytes)});
  }
  dispose(){
    const p=this.platform,activeSounds=new Set(p.sounds.values()),activeGraphs=new Set(p.graphs.values());
    for(const sound of this.soundObjects)if(!activeSounds.has(sound)){p.stopSound(sound);sound.media?.disconnect();sound.gain?.disconnect();if(sound.audio){sound.audio.removeAttribute('src');sound.audio.load();}}
    for(const graph of this.graphObjects)if(!activeGraphs.has(graph))p.releaseGraph(graph);
    p.resetGame();p.divHandles=[];this.enabled=false;this.frames.clear();this.audio.clear();this.video.clear();this.resources.clear();this.cache.clear();this.soundObjects.clear();this.graphObjects.clear();this.pending=[];
  }
  reset(seed){
    this.dispose();const p=this.platform;p.next=1;p.seed=(seed^0x6d2b79f5)>>>0;
    this.enabled=true;this.allowFileWrites=true;this.frame=-1;this.confirmed=-2;this.pending=[];this.frames.clear();this.audio.clear();this.video.clear();this.resources.clear();this.cache.clear();this.soundObjects.clear();this.graphObjects.clear();this.committed=[];
  }
  begin(frame){
    if(!Number.isSafeInteger(frame)||frame<0||frame<=this.confirmed)throw Error('逻辑帧已确认或编号无效');
    this.frame=frame;this.pending=[];
  }
  end(){this.frames.set(this.frame,this.pending);this.pending=[];}
  record(event){if(!this.enabled)throw Error('确认提交队列尚未启动');this.pending.push(event);}
  bootstrap(){if(this.frame!==-1)throw Error('开局提交顺序无效');this.end();this.confirm(-1);}
  snapshot(){
    const p=this.platform;
    return {frame:this.frame,seed:p.seed,next:p.next,fonts:cloneMap(p.fonts),defaultSize:p.defaultSize,divHandles:[...p.divHandles],viewport:p.viewport&&[...p.viewport],graphs:new Map(p.graphs),sounds:new Map(p.sounds),audio:cloneMap(this.audio),video:cloneMap(this.video),resources:cloneMap(this.resources)};
  }
  restore(snapshot,frame){
    if(frame<=this.confirmed)throw Error('已确认的逻辑帧不能回滚');
    const p=this.platform;p.seed=snapshot.seed;p.next=snapshot.next;p.fonts=cloneMap(snapshot.fonts);p.defaultSize=snapshot.defaultSize;p.divHandles=[...snapshot.divHandles];p.viewport=snapshot.viewport&&[...snapshot.viewport];p.graphs=new Map(snapshot.graphs);p.sounds=new Map(snapshot.sounds);
    this.audio=cloneMap(snapshot.audio);this.video=cloneMap(snapshot.video);this.resources=cloneMap(snapshot.resources);
    for(const n of this.frames.keys())if(n>=frame)this.frames.delete(n);this.frame=frame;this.pending=[];
    p.syncGraphMetaToWasm?.();p.core?._thkkd_reset_render_motion?.();
  }
  logicalState(){const p=this.platform;return {seed:p.seed>>>0,next:p.next,fonts:[...p.fonts].filter(([handle])=>handle>=0),defaultSize:p.defaultSize,viewport:p.viewport,audio:[...this.audio],video:[...this.video],resources:[...this.resources]};}
  confirm(through){
    if(!Number.isSafeInteger(through)||through<this.confirmed)return;
    for(let frame=this.confirmed+1;frame<=through;frame++){
      const events=this.frames.get(frame);if(!events)throw Error(`确认帧 ${frame} 缺少副作用记录`);
      for(let index=0;index<events.length;index++){this.apply(events[index]);this.committed.push({frame,index,kind:events[index].kind,api:events[index].api});}
      this.frames.delete(frame);this.confirmed=frame;
    }
    if(this.committed.length>4096)this.committed.splice(0,this.committed.length-4096);
  }
  apply(event){
    const p=this.platform;
    if(event.kind==='file'){if(this.allowFileWrites)p.onConfirmedFile?.(event.path,event.bytes);return;}
    if(event.kind==='audio'){
      const s=event.object,a=event.args;
      if(event.api===0x4425f0)p.playSound(s,a[1],a[2]);
      else if(event.api===0x43fd40){if(s)s.gain.gain.value=Math.min(255,a[0])/255;}
      else if(s)p.stopSound(s);
      return;
    }
    const graph=event.object,v=graph?.video;if(!v)return;
    if(event.api===0x406770){graph.seekTime=event.args[1]/1000;if(!p.silent)v.currentTime=graph.seekTime;}
    else if(event.api===0x406690){v.loop=!!(event.args[1]&2);graph.playing=true;p.playMedia(graph);}
    else{graph.playSerial=(graph.playSerial||0)+1;graph.playing=false;v.pause();}
  }
  call(api,args=[],texts=[],bytes){
    if(!this.enabled)return this.original(api,args,texts,bytes);
    const p=this.platform;
    if(api===0x4434d0||api===0x43c090){
      const key=[this.frame,api,p.next,texts[0]].join(':'),cached=this.cache.get(key);let handle,object;
      if(cached){handle=p.next++;object=cached;(api===0x4434d0?p.sounds:p.graphs).set(handle,object);if(api!==0x4434d0)p.registerGraphMeta?.(handle,object);}
      else{handle=this.original(api,args,texts,bytes);if(handle<0)return handle;object=(api===0x4434d0?p.sounds:p.graphs).get(handle);this.cache.set(key,object);}
      this.resources.set(handle,{api,source:texts[0]});
      if(api===0x4434d0){this.soundObjects.add(object);this.audio.set(handle,{playing:false,loop:false,start:0,offset:0,duration:object.bgm?0:object.durationFrames,volume:255});}
      else{this.graphObjects.add(object);if(object.video)this.video.set(handle,{playing:false,loop:false,start:0,seek:0});}
      return handle;
    }
    if(api===0x43c2c0){const result=this.original(api,args,texts,bytes);for(const handle of p.divHandles){this.resources.set(handle,{api,source:texts[0]});this.graphObjects.add(p.graphs.get(handle));}return result;}
    if(api===0x441b20){const s=this.audio.get(args[0]);return +(!!s?.playing&&(s.loop||!s.duration||s.offset+this.frame-s.start<s.duration));}
    if(api===0x4067e0)return +!!this.video.get(args[0])?.playing;
    if(audioOps.has(api)){
      const handle=api===0x43fd40?args[1]:args[0],object=p.sounds.get(handle),state=this.audio.get(handle);
      if(!object)return api===0x4425f0?-1:0;
      if(api===0x4425f0){if(state.playing)state.offset+=this.frame-state.start;if(args[2])state.offset=0;if(state.duration)state.offset%=state.duration;state.playing=true;state.loop=!!(args[1]&2);state.start=this.frame;}
      else if(api===0x43fd40)state.volume=Math.min(255,args[0]);else{if(state.playing)state.offset+=this.frame-state.start;state.playing=false;}
      this.record({kind:'audio',api,args:[...args],object});
      if(api===0x43e010){p.sounds.delete(handle);this.audio.delete(handle);this.resources.delete(handle);}
      return 0;
    }
    if(videoOps.has(api)){
      const handle=args[0],object=p.graphs.get(handle),state=this.video.get(handle);
      if(state){if(api===0x406690){state.playing=true;state.loop=!!(args[1]&2);state.start=this.frame;}else if(api===0x406770)state.seek=args[1];else state.playing=false;this.record({kind:'video',api,args:[...args],object});}
      if(api===0x403e20){p.graphs.delete(handle);this.video.delete(handle);this.resources.delete(handle);}
      return 0;
    }
    return this.original(api,args,texts,bytes);
  }
}
