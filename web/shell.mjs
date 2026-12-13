import factory from './th04.mjs';
import {createAudio} from './audio.mjs';
import {createStore} from './storage.mjs';
import {loadAssets,importAssets,installAssets,clearAssets,REQUIRED,OPTIONAL} from './data.mjs';
import {bindReplays} from './replay.mjs';
import {bindInput, configurePractice} from './input.mjs';
import {startClock} from './clock.mjs';
import {fontCells} from './font-cells.mjs';

const el=id=>document.getElementById(id),canvas=el('canvas');
const notify=text=>el('status').textContent=text;
const fail=e=>{console.error(e);notify(e.message||String(e));};
let assets,starting=false;
const fonts=new Map();
function show(files){
    assets=files;
    el('assets').textContent=[...REQUIRED,...OPTIONAL.filter(n=>files.has(n))].map(n=>(files.has(n)?'✓ ':'○ ')+n).join('　');
    el('start').disabled=!REQUIRED.every(n=>files.has(n));
    el('reset').disabled=!files.size;
    notify(el('start').disabled?'请载入两个必需文件':'资源已就绪，点击启动以启用声音');
}
async function receive(files){
    if(starting)return;
    files=files.filter(file=>{
        const name=file.name.toLowerCase();
        if(name==='font.bmp'||name==='anex86.bmp'){
            fonts.set('/anex86.bmp',file);
            return false;
        }
        if(name!=='msgothic.ttc'&&name!=='unifont.otf')return true;
        fonts.set('/'+name,file);
        return false;
    });
    if(!files.length)return;
    try {show(await importAssets(files));}catch(e){fail(e);}
}
el('files').onchange=e=>{receive([...e.target.files]);e.target.value='';};
window.ondragover=e=>{e.preventDefault();el('panel').classList.add('drag');};
window.ondragleave=()=>el('panel').classList.remove('drag');
window.ondrop=e=>{e.preventDefault();window.ondragleave();receive([...e.dataTransfer.files]);};
el('reset').onclick=async()=>{
    if(!starting && confirm('清除本机缓存的原版文件？配置、成绩和回放将保留。')){
        try {await clearAssets();show(new Map());}catch(e){fail(e);}
    }
};
el('start').onclick=async()=>{
    if(starting)return;
    starting=true;el('start').disabled=true;notify('正在初始化 OPNA 和 WebGL…');
    let audio;
    try {
        audio=await createAudio();
        const m=await factory({canvas,eaglerAudio:audio,eaglerError:fail,printErr:console.error});
        m.eaglerFontCells=await fontCells(fonts);
        const store=createStore(m);
        await store.initialize();
        installAssets(m,assets);
        if(fonts.has('/anex86.bmp')){
            m.FS.writeFile('/data/anex86.bmp',new Uint8Array(await fonts.get('/anex86.bmp').arrayBuffer()));
        }
        configurePractice(m);
        if(!m._th05_initialize())throw Error(el('status').textContent);
        bindInput(m,canvas);
        const refresh=bindReplays(m,store,notify);
        async function save(){
            if(!m._th05_save())throw Error('保存失败');
            await store.sync();
        }
        await save();
        el('save').onclick=async()=>{
            canvas.focus();
            try {await save();notify('配置和成绩已保存到本机');}catch(e){fail(e);}
        };
        el('full').onclick=()=>{canvas.focus();el('screen').requestFullscreen().catch(fail);};
        el('panel').hidden=true;el('controls').hidden=false;canvas.focus();
        document.addEventListener('visibilitychange',()=>{if(document.hidden)save().catch(fail);});
        window.addEventListener('pagehide',()=>save().catch(fail));
        if(new URLSearchParams(location.search).has('debug')) window.th04={m,store,audio};
        notify('游戏已启动');
        startClock(m,scene=>{
            if(scene!==4)refresh();
            store.sync().catch(fail);
        },fail,async()=>{
            await save();
            await audio.close();
            location.reload();
        });
    } catch(e) {
        await audio?.close();
        starting=false;el('start').disabled=false;fail(e);
    }
};
loadAssets().then(show).catch(fail);
