import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {findChromiumExecutable} from '../../../launcher/lib/chromium-executable.mjs';
import {previewServer} from '../../../ports/th02/native-solo/web/serve.mjs';

const {launch}=createRequire(new URL('../../../launcher/package.json',import.meta.url))('puppeteer-core');
const build=resolve(process.argv[2]??resolve(import.meta.dirname,'../../../ports/th02/native-solo/build-web'));
const fixture=`<!doctype html><style>body{margin:0}canvas{width:640px;height:400px}</style>
<canvas width="640" height="400"></canvas><script type="module">
import {playFull} from './full.mjs';
window.checkEffects=async ({shot,seat,count})=>{
    const fonts=new Map(await Promise.all(['/msgothic.ttc','/unifont.otf'].map(async path=>
        [path,await (await fetch(path)).blob()])));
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
