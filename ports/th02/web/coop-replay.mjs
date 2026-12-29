import {validCoopInput} from './native-coop-peers.mjs';

export const tickMs=9328*1000/526315;
const own=(value,min,max)=>Number.isInteger(value)&&value>=min&&value<=max;
export function validateHeader(h){
    if(h?.game!=='02'||h.version!==3||h.spectatorInputOnly!==true||h.tickMs!==tickMs||![2,3].includes(h.players)||
        !Array.isArray(h.rules)||h.rules.length!==11||h.rules[0]!==h.players||![0,5].includes(h.rules[1])||!own(h.rules[2],0,3)||
        h.rules.slice(3,5).some(v=>!own(v,0,5))||h.rules.slice(5,8).some(v=>!own(v,0,2))||
        !own(h.rules[8],0,0xffffffff)||!own(h.rules[9],0,31)||((h.rules[9]&24)===16)||
        !own(h.rules[10],0,3))throw Error('多人开局数据无效');
}
export function validateRow(row,h){
    if(!Array.isArray(row)||row.length!==3||row.some((v,i)=>!validCoopInput(v)||(i>=h.players&&v)))throw Error('多人输入无效');
}

// A length-prefixed header followed by the confirmed seat masks. Packed
// touch input uses up to 45 bits, so narrowing it to a button word loses motion.
export function encodeReplay(header,rows,starts,hash){
    const meta=new TextEncoder().encode(JSON.stringify({format:'th02mp/1',header,starts,hash,frames:rows.length,date:new Date().toISOString()}));
    const bytes=new Uint8Array(4+meta.length+rows.length*header.players*8);
    const view=new DataView(bytes.buffer);
    view.setUint32(0,meta.length,true);
    bytes.set(meta,4);
    let offset=4+meta.length;
    for(const row of rows)for(let i=0;i<header.players;i++,offset+=8)view.setFloat64(offset,row[i],true);
    return bytes;
}

export function decodeReplay(bytes){
    const invalid=()=>{throw Error('封魔录多人录像无效');};
    if(bytes.length<5||bytes.length>32*1024*1024)invalid();
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
    const offset=4+view.getUint32(0,true);
    if(offset>2048||offset>=bytes.length)invalid();
    const {format,header,starts,hash,frames,date}=JSON.parse(new TextDecoder().decode(bytes.subarray(4,offset)));
    validateHeader(header);
    const {rules,players}=header,first=rules[1];
    if(format!=='th02mp/1'||!own(frames,1,1000000)||bytes.length!==offset+frames*players*8||
        !Array.isArray(starts)||starts[0]!==0||starts.length>(first===5?1:5)||
        starts.some((at,i)=>!own(at,i?starts[i-1]+1:0,frames-1))||
        hash!==undefined&&!own(hash,0,0xffffffff)||typeof date!=='string'||!Number.isFinite(Date.parse(date)))invalid();
    function row(frame){
        const at=offset+frame*players*8;
        return [view.getFloat64(at,true),view.getFloat64(at+8,true),players===3?view.getFloat64(at+16,true):0];
    }
    for(let i=0;i<frames;i++)validateRow(row(i),header);
    const stages=starts.map((at,i)=>({id:first+i,label:first===5?'Extra':'Stage '+(i+1),score:null,frames:(starts[i+1]??frames)-at}));
    const description={name:players+'P',timestamp:Math.floor(Date.parse(date)/1000),character:0,difficulty:first===5?4:rules[2],
        loadout:rules.slice(5,5+players).map(shot=>'ABC'[shot]).join(' | '),stages};
    return {rules,starts,hash,frames,row,description};
}

export const saveRoot='/soew/savemp';
const multiplayerFile=/^th02mp_(?:\d{2}|ud[0-9a-f]{4})\.rpy$/i;
const soloFile=/^(?!.*\.\.)[a-z0-9_(). -]{1,196}\.rep$/i;
const folderName=name=>name.length>0&&name.length<=128&&!/[<>:"\\|?*\x00-\x1f\x7f]/.test(name)&&!/[. ]$/.test(name);
export async function openReplayFiles(module,multiplayer){
    const fs=module.FS,root=multiplayer?saveRoot:'/soew/rep';
    const dir=multiplayer?root+'/replay':root,fileName=multiplayer?multiplayerFile:soloFile;
    const sync=populate=>new Promise((resolve,reject)=>fs.syncfs(populate,error=>error?reject(error):resolve()));
    fs.mkdirTree(root);
    fs.mount(module.IDBFS,{},root);
    await sync(true);
    if(multiplayer)fs.mkdirTree(dir);
    const physical=path=>{
        const parts=typeof path==='string'?path.split('/'):[];
        if(parts[0]!=='replay'||!fileName.test(parts.at(-1))||
            !(parts.length===2||multiplayer&&parts.length===3&&folderName(parts[1])))throw Error('录像路径无效');
        return dir+'/'+parts.slice(1).join('/');
    };
    const read=path=>fs.readFile(physical(path));
    function list(prefix='replay',folder=dir){
        const result=[];
        for(const name of fs.readdir(folder)){
            const path=prefix+'/'+name;
            const stat=fs.lstat(folder+'/'+name);
            if(multiplayer&&fs.isDir(stat.mode)&&prefix==='replay'&&folderName(name))result.push(...list(path,folder+'/'+name));
            else if(fs.isFile(stat.mode)&&fileName.test(name))result.push({path,size:stat.size,modifiedAt:stat.mtime.getTime()});
        }
        return result;
    }
    async function write(path,bytes){
        const file=physical(path);
        fs.mkdirTree(file.slice(0,file.lastIndexOf('/')));
        fs.writeFile(file,bytes);
        await sync(false);
    }
    return {
        read,
        async save(bytes){
            const taken=new Set(list().map(file=>file.path.toLowerCase()));
            for(let i=0;i<=0xffff;i++){
                const path='replay/th02mp_ud'+i.toString(16).padStart(4,'0')+'.rpy';
                if(!taken.has(path))return write(path,bytes);
            }
            throw Error('多人录像槽位已满');
        },
        async command({command,path,bytes}){
            if(command==='list')return {files:list()};
            if(command==='read')return {bytes:Array.from(read(path))};
            if(command==='write'){
                if(!(bytes instanceof Uint8Array)&&(!Array.isArray(bytes)||bytes.some(b=>!own(b,0,255))))throw Error('录像数据无效');
                const data=new Uint8Array(bytes);
                if(multiplayer)decodeReplay(data);
                else if(data.length<32||data.length>10000193||new TextDecoder().decode(data.subarray(0,8))!=='SOEWRPLY')throw Error('封魔录录像无效');
                await write(path,data);
            }else if(command==='remove'){
                fs.unlink(physical(path));
                await sync(false);
            }else throw Error('录像文件命令无效');
            return {};
        },
    };
}
