import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {findChromiumExecutable} from '../../../launcher/lib/chromium-executable.mjs';
import {previewServer} from '../native-solo/web/serve.mjs';

const {launch}=createRequire(new URL('../../../launcher/package.json',import.meta.url))('puppeteer-core');
const build=resolve(process.argv[2]??resolve(import.meta.dirname,'../native-solo/build-web'));
const fixture=`<!doctype html><style>body{margin:0}canvas{width:640px;height:400px}</style>
<canvas width="640" height="400"></canvas><script type="module">
import {playFull} from './full.mjs';
const fonts=new Map(await Promise.all(['/msgothic.ttc','/unifont.otf'].map(async path=>
    [path,await (await fetch(path)).blob()])));
window.checkEnding=async ({seat,extra,lose})=>{
    const rules=[2,extra?5:0,extra?3:0,lose?0:5,lose?0:5,0,2,0,739,lose?3:11,0];
    const player=await playFull(document.querySelector('canvas'),undefined,{
        fonts,hosted:true,manualFrames:true,
        confirmedCoop:{rules,seat,music:0},
    });
    const run=player.confirmed;
    try{
        // Challenge mode lets the same input reach the clear on both seats.
        for(let frame=0;frame<100000;frame++){
            const shot=player.inputScene()===1?(lose?0:16):(frame%31<14?16:0);
            if(!run.step(frame,[shot,shot,0]))continue;
            const result={frame,stage:run.stage(),hash:run.hash(),ending:run.ending()};
            player.present();
            return result;
        }
        throw Error('Co-op did not finish');
    }finally{player.stop();}
};
window.checkEffects=async ({shot,seat,count})=>{
    // No saved settings or Effects toggle: online play must reduce flashes by default.
    const player=await playFull(document.querySelector('canvas'),undefined,{
        fonts,hosted:true,manualFrames:true,
        confirmedCoop:{rules:[count,0,1,2,3,shot,shot,shot,739,3,0],seat,music:0},
    });
    const ctx=document.querySelector('canvas').getContext('2d');
    let frame=0;
    const step=mask=>player.confirmed.step(frame++,[mask,0,0]);
    while(player.inputScene()!==1&&frame<1000)step(frame%2?16|256:0);
    if(player.inputScene()!==1)throw Error('Co-op did not enter gameplay');
    for(let i=0;i<4;++i)step(0);
    step(32);
    let peakWhite=0,portraitFrames=0;
    for(let i=0;i<180;++i){
        step(0);player.present();
        const bytes=ctx.getImageData(36,28,376,344).data;
        let white=0,grey=0;
        for(let at=0;at<bytes.length;at+=4){
            const r=bytes[at],g=bytes[at+1],b=bytes[at+2];
            white+=r>240&&g>240&&b>240;
            grey+=r>=50&&r<=110&&r===g&&g===b;
        }
        peakWhite=Math.max(peakWhite,white);
        portraitFrames+=grey>1000;
    }
    const result={shot,seat,count,frame,peakWhite,portraitFrames,hash:player.confirmed.hash()};
    player.stop();return result;
};</script>`;
const server=previewServer(build),assets=server.listeners('request')[0];
server.removeListener('request',assets);
server.on('request',(req,res)=>{
    if(req.url==='/effects.html'){res.setHeader('Content-Type','text/html');res.end(fixture);}
    else assets(req,res);
});
let browser;
try{
    await new Promise(done=>server.listen(0,'127.0.0.1',done));
    browser=await launch({executablePath:await findChromiumExecutable(),headless:true});
    const checkEnding=async options=>{
        const page=await browser.newPage();
        await page.goto('http://127.0.0.1:'+server.address().port+'/effects.html');
        await page.waitForFunction(()=>typeof checkEnding==='function');
        const {ending,...result}=await page.evaluate(config=>window.checkEnding(config),options);
        assert.equal(ending,options.seat!==-1&&!options.lose,'Only players who clear enter the local ending');
        assert.equal(result.stage,options.extra?5:4);
        await page.close();
        return result;
    };
    let final;
    for(const seat of [0,1,-1]){
        const result=await checkEnding({seat});
        final??=result;
        assert.deepEqual(result,final);
    }
    console.log('Co-op ending',final);
    for(const lose of [true,false])await checkEnding({seat:1,extra:true,lose});
    for(const count of [2,3])for(const shot of [0,1,2]){
        const results=[];
        for(const seat of [0,count-1,-1]){
            const context=await browser.createBrowserContext(),page=await context.newPage(),errors=[];
            page.on('pageerror',error=>errors.push(error.message));
            await page.setViewport({width:640,height:400});
            await page.goto('http://127.0.0.1:'+server.address().port+'/effects.html');
            await page.waitForFunction(()=>typeof checkEffects==='function');
            const result=await page.evaluate(options=>checkEffects(options),{shot,seat,count});
            assert(result.peakWhite<10000,'Co-op flashed white: '+JSON.stringify(result));
            assert(result.portraitFrames>10,'Reduced portrait did not appear: '+JSON.stringify(result));
            assert.deepEqual(errors,[]);
            results.push(result);
            await context.close();
        }
        assert(results.every(result=>result.hash===results[0].hash),'Player and spectator simulation diverged');
        console.log(JSON.stringify({count,shot,results}));
    }
}finally{
    await browser?.close();
    await new Promise(done=>server.close(done));
}
