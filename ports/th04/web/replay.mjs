import {SAVE_ROOT,validateUserFile} from './storage.mjs';

export function bindReplays(m,store,notify) {
    const el=id=>document.getElementById(id);
    const list=el('replays');
    const native=(name,path,...args)=>m.ccall(name,'number',['string',...args.map(()=> 'number')],[path,...args]);
    const mask=path=>native('th04_replay_mask',path);
    function refresh() {
        list.replaceChildren();
        for(const {path} of store.list().filter(f=>f.path.endsWith('.rpy')).sort((a,b)=>b.modifiedAt-a.modifiedAt)) {
            const stages=mask(SAVE_ROOT+'/'+path);
            for(let i=0;i<7;i++) if(stages&(1<<i))
                list.add(new Option(path.slice(7)+' · '+(i===6?'Extra':'ST'+(i+1)),JSON.stringify([path,i])));
        }
        el('play').disabled=el('download').disabled=list.disabled=!list.length;
    }
    const run=fn=>async()=>{
        try {await fn();} catch(e){notify(e.message);}
        finally {el('canvas').focus();}
    };
    const file=()=> 'replay/th04-'+Date.now()+'.rpy';
    el('record').onclick=run(async()=>{
        if(!native('th05_replay_save',SAVE_ROOT+'/'+file())) throw Error('当前没有可保存的有效回放，使用辅助功能后无法保存。');
        await store.sync();refresh();notify('回放已保存');
    });
    el('import').onchange=run(async()=>{
        const source=el('import').files[0];
        if(!source)return;
        el('import').value='';
        if(source.size>32*1024*1024)throw Error('回放过大');
        const path=file(),bytes=new Uint8Array(await source.arrayBuffer());
        validateUserFile(path,bytes);
        m.FS.writeFile('/tmp/check.rpy',bytes);
        try {if(!mask('/tmp/check.rpy')) throw Error('回放格式或版本不兼容');}
        finally {m.FS.unlink('/tmp/check.rpy');}
        store.write(path,bytes);await store.sync();refresh();notify('已导入 '+source.name);
    });
    el('play').onclick=run(()=>{
        const [path,stage]=JSON.parse(list.value);
        if(!native('th05_replay_open',SAVE_ROOT+'/'+path,stage))throw Error('无法播放该回放');
    });
    el('download').onclick=run(()=>{
        const [path]=JSON.parse(list.value), a=document.createElement('a');
        a.download=path.split('/').pop();
        a.href=URL.createObjectURL(new Blob([store.read(path)]));
        a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
    });
    refresh();
    return refresh;
}
