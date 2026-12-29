import {createLocalReplay} from './local-replay.mjs';
import {validateHeader,validateRow,playbackRules,start,roomTick,tick} from './managed-room.mjs';

const label=id=>id===6?'Extra':'Stage '+(id+1);
const invalid=()=>{throw Error('TH04 录像无效');};

// Store full input words: touch deltas and input ages exceed 32 bits.
export function encode(header,rows,starts,hash){
    const meta=new TextEncoder().encode(JSON.stringify({format:'th04mp/1',header,starts,hash,
        frames:rows.length,timestamp:Math.floor(Date.now()/1000)}));
    const bytes=new Uint8Array(4+meta.length+8*header.players*rows.length);
    const view=new DataView(bytes.buffer);
    view.setUint32(0,meta.length,true);
    bytes.set(meta,4);
    let offset=4+meta.length;
    for(const row of rows)for(let i=0;i<header.players;i++,offset+=8)view.setFloat64(offset,row[i],true);
    return bytes;
}
export function decode(bytes){
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
    if(bytes.length<5||bytes.length>32*1024*1024)invalid();
    const offset=4+view.getUint32(0,true);
    if(offset>2048||offset>=bytes.length)invalid();
    const {format,header,starts,frames,hash,timestamp}=JSON.parse(new TextDecoder().decode(bytes.subarray(4,offset)));
    validateHeader(header);
    const {players,rules}=header,first=rules[1]===4?6:0;
    if(format!=='th04mp/1'||!Number.isInteger(frames)||frames<1||bytes.length!==offset+frames*players*8||
        !Array.isArray(starts)||starts[0]!==0||starts.length>(first?1:6)||
        starts.some((v,i)=>!Number.isInteger(v)||v>=frames||i&&v<=starts[i-1])||
        !Number.isSafeInteger(timestamp)||hash!==undefined&&hash!==(hash>>>0))invalid();
    function row(frame){
        const at=offset+frame*players*8;
        return [view.getFloat64(at,true),view.getFloat64(at+8,true),players===3?view.getFloat64(at+16,true):0];
    }
    for(let i=0;i<frames;i++)validateRow(row(i),header);
    const stages=starts.map((v,i)=>({id:first+i,label:label(first+i),score:null,frames:(starts[i+1]??frames)-v}));
    const loadout=rules.slice(6,6+players).map(v=>['霊A','霊B','魔A','魔B'][v]).join(' | ');
    return {rules:playbackRules(header),frames,starts,first,row,hash,description:{name:players+'P',timestamp,character:rules[6]>>1,difficulty:rules[1],loadout,stages}};
}
export async function saveRoom(store,header,rows,starts,hash,existing){
    const bytes=encode(header,rows,starts,hash);
    if(existing){
        store.write(existing,bytes);
        await store.sync();
        return existing;
    }
    const names=new Set(store.list().map(f=>f.path.toLowerCase()));
    for(let i=0;i<=65535;i++){
        const path='replay/th04mp_ud'+i.toString(16).padStart(4,'0')+'.rpy';
        if(names.has(path))continue;
        store.write(path,bytes);
        await store.sync();
        return path;
    }
    throw Error('多人录像槽位已满');
}
function soloInfo(m,path,bytes){
    const mask=m.ccall('th04_replay_mask','number',['string'],['/savesth04/'+path]);
    if(!mask)invalid();
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
    const stages=[];
    let offset=340;
    for(let id=0;id<7;id++)if(bytes[53+id]){
        const frames=view.getUint32(offset,true);
        offset+=4+frames*2;
        if(mask&(1<<id))stages.push({id,label:label(id),frames,score:view.getUint32(284+id*4,true)*10});
    }
    const name=new TextDecoder('shift_jis').decode(bytes.subarray(24,32)).split('\0')[0].trim();
    return {name,timestamp:view.getUint32(32,true),difficulty:view.getUint32(44,true),
        character:view.getUint32(48,true),shot:m.ccall("th04_replay_shot","number",["string"],["/savesth04/"+path]),stages};
}

export function viewer({m,store,mp,audio,emit,fail}){
    let record,frame,total,startStage,bootstrapTarget,muted;
    const playback=createLocalReplay({
        inspect(path){
            const bytes=store.read(path);
            if(!mp)return soloInfo(m,path,bytes);
            return decode(bytes).description;
        },
        stopLoop(){},
        open(path,stage){
            frame=0;startStage=stage;
            if(mp){
                record=decode(store.read(path));
                start(m,record.rules,-1);
                total=record.frames;
                bootstrapTarget=record.starts[stage-record.first];
            }else{
                const info=soloInfo(m,path,store.read(path));
                if(!m.ccall('th05_replay_open','number',['string','number'],['/savesth04/'+path,stage]))invalid();
                total=info.stages.find(s=>s.id===stage).frames;
                bootstrapTarget=0;
            }
        },
        raf:fn=>requestAnimationFrame(time=>fn(time*56/60)),
        state:()=>({frame,total,stage:m._th04_stage_index(),startStage,bootstrapTarget,ended:frame>=total}),
        step(render){
            if(mp)roomTick(m,record.row(frame));
            else tick(m,[0,0,0]);
            frame++;
            if(mp&&frame===total&&record.hash!==undefined&&(m._th04_coop_hash()>>>0)!==record.hash)
                throw Error('TH04 录像校验失败');
            if(render)m._th05_present();
        },
        present(){if(frame===0)m._th05_draw();m._th05_present();},
        deferPresentation:()=>true,
        audioState:state=>{
            const next=state.paused||state.hidden||state.seeking||state.ended;
            if(next!==muted){muted=next;audio.focus(!next);}
        },
        onState:playback=>emit({event:'runtime-info',playback}),onError:fail
    });
    return {frame:()=>1,playback:playback.command,stop:playback.close};
}
