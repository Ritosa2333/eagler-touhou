// PC98_TEST_WEB must point at the same frozen generation selected by the
// installed native package, including its runtime-generation.json.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {basename,extname,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {launchBrowser} from '../../tools/browser/launch.mjs';
import {nativeRoom} from '../runtime/native-coop-room.mjs';

const game=basename(process.argv[2]).replace(/-mp$/,'');
const root=resolve(process.env.PC98_TEST_WEB);
const site=createServer();
const seat=Number(process.env.PC98_WEB_SEAT??1);
const reference=JSON.parse(await readFile(resolve(root,'runtime-generation.json'),'utf8'));
const hashes=[new Map(),new Map()];
const browser=await launchBrowser();
async function start({archive,room,generation,url,progress,fail,spectator}) {
    assert.equal(reference.generation,generation);
    assert.equal(room.runtimeGeneration,generation);
    assert.equal(room.seats[1-seat].nativeRuntime,true);
    assert.ok(!room.seats[seat].nativeRuntime);
    const page=await browser.newPage();
    const files=new Set(reference.files.map(row=>row.path));
    if(!site.listening){site.listen(0,'127.0.0.1');await once(site,'listening');}
    const origin='http://127.0.0.1:'+site.address().port;
    const sharedResources=['/msgothic.ttc','/unifont.otf'].map(path=>({path,url:origin+path}));
    page.on('pageerror',fail);
    if(process.env.EAGLER_ROOM_VERBOSE) page.on('console',entry=>console.log('Web',entry.text().slice(0,512)));
    if(!site.listenerCount('request'))site.on('request',async(req,res)=>{
        const url=new URL(req.url,origin);
        const name=decodeURIComponent(url.pathname.slice(1));
        if(name==='favicon.ico')return res.writeHead(204).end();
        if(!name)return res.writeHead(200,{'Content-Type':'text/html'}).end(`<!doctype html>
            <script>
            window.events=[];
            window.__eaglerPrepareManagedRuntimeDataV1=async()=>({buffer:await (await fetch('/data')).arrayBuffer()});
            addEventListener('message',e=>{if(e.source===frames[0])events.push(e.data);});
            </script>`);
        if(name==='data')return res.end(await readFile(archive));
        if(sharedResources.some(row=>row.path===url.pathname))return res.end(await readFile(resolve('common/fonts',name)));
        if(!files.has(name))return res.writeHead(404).end();
        const contentType={'.mjs':'text/javascript','.js':'text/javascript','.html':'text/html','.wasm':'application/wasm'}[extname(name)];
        res.writeHead(200,{'Content-Type':contentType??'application/octet-stream'}).end(await readFile(resolve(root,name)));
    });
    await page.goto(origin);
    await page.evaluate(({game,generation})=>{
        const iframe=document.createElement('iframe');
        iframe.width=768;iframe.height=520;
        iframe.src='/'+game+'.html?runtimeVariant=multiplayer&runtimeEpoch=1&gameGeneration='+generation;
        document.body.append(iframe);
    },{game,generation});
    await page.waitForFunction(()=>events.some(row=>['ready','error'].includes(row.event)));
    const boot=await page.evaluate(()=>events.find(row=>row.event==='error'));
    assert(!boot,boot?.message);
    async function command(command,fields={}) {
        const reply=await page.evaluate(message=>new Promise((accept,reject)=>{
            const request=crypto.randomUUID();
            const timer=setTimeout(()=>reject(Error('Runtime command timed out '+message.command)),15000);
            function receive(e){
                if(e.source!==frames[0]||e.data.request!==request)return;
                clearTimeout(timer);
                removeEventListener('message',receive);
                accept(e.data);
            }
            addEventListener('message',receive);
            frames[0].postMessage({...message,request},location.origin);
        }),{command,...fields,protocol:'eagler-touhou/1',game,epoch:1});
        assert.equal(reply.ok,true,reply.error);
    }
    const endpoint=new URL(url);
    endpoint.searchParams.set('pc98Native','1');
    const options={netplayMode:'lan',netplayUrl:endpoint.href,netplayPlayer:seat,
        netplayPlayerCount:2,netplayDifficulty:room.difficulty,netplayAdonisMode:room.adonisMode,
        netplayPredictionLimit:({th01:8,th02:6,th03:16})[game],netplaySeed:8034,netplayLoadouts:room.seats.slice(0,2).map(s=>({character:0,shot:s.loadout}))};
    if(spectator)Object.assign(options,{netplaySpectator:true,netplaySpectatorId:spectator});
    await command('configure',{options,sharedResources:game==='th01'?[]:sharedResources,music:'none',language:'ja'});
    await command('launch',{launchSerial:1});
    let closed=false;
    async function watch(){
        let pressed=false,released=false;
        while(!closed){
            const {error,timing,position}=await page.evaluate(game=>({
                position:events.findLast(e=>e.spectatorPlayback)?.spectatorPlayback.position,
                error:events.find(e=>e.event==='error')?.error,
                timing:frames[0]['__'+game+'PeerTransport']?.timing?.(),
            }),game);
            if(error)throw Error(error);
            if(spectator)progress(position??0);
            else if(timing){
                if(!pressed&&timing.confirmed>=91){
                    await command('keyboard',{code:'ArrowLeft',down:true});
                    pressed=true;
                }
                if(!released&&timing.confirmed>=149){
                    await command('keyboard',{code:'ArrowLeft',down:false});
                    released=true;
                }
                progress(timing.confirmed);
                if(timing.checkedFrame)hashes[1].set(timing.checkedFrame,timing.checkedHash);
            }
            await delay(25);
        }
    }
    const task=watch().catch(error=>{if(!closed)fail(error);});
    return {
        async check(){
            assert(hashes.every(map=>map.has(120)));
            for(const [frame,hash] of hashes[1])if(hashes[0].has(frame)) {
                assert.equal(hash,hashes[0].get(frame),'PC-98 mixed checksum at '+frame);
                console.log(game,'matched mixed checkpoint',frame,hash);
            }
        },
        async close(){
            if(closed)return;
            closed=true;
            await task;
            await command('network-cancel');
            await page.close();
        },
    };
}
try {
    await nativeRoom({
        game,runtime:game+'mp',gameArgs:[],exitSeat:seat,webSeat:{seat,start,watch:start},
        setup:()=>({env:{EAGLER_PC98_ROOM_TRACE:'1'}}),
        spectatorProgress(line){
            const row=/PC98_ROOM_WATCHED (\d+)/.exec(line);
            if(row)return Number(row[1]);
        },
        progress(line){
            const row=/PC98_ROOM_COMMITTED (\d+) corrections=(\d+) hash=(\d+)/.exec(line);
            if(row){hashes[0].set(Number(row[1]),Number(row[3]));return Number(row[1]);}
        },
    });
}finally{await browser.close();site.close();}
