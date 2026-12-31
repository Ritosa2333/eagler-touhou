import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import {findChromiumExecutable} from '../../../launcher/lib/chromium-executable.mjs';
import {previewServer} from '../native-solo/web/serve.mjs';

const {launch}=createRequire(new URL('../../../launcher/package.json',import.meta.url))('puppeteer-core');
const build=resolve(process.argv[2]??resolve(import.meta.dirname,'../native-solo/build-web'));
const server=previewServer(build),assets=server.listeners('request')[0];
server.removeListener('request',assets);
server.on('request',(req,res)=>{
    if(req.url==='/audio-test.html'){
        res.setHeader('Content-Type','text/html');res.end('<canvas width="640" height="400"></canvas>');
    }else if(['/audio.mjs','/full.mjs'].includes(req.url)){
        res.setHeader('Content-Type','text/javascript');
        res.end(readFileSync(resolve(import.meta.dirname,'../native-solo/web'+req.url)));
    }else assets(req,res);
});
let browser;
try{
    await new Promise(done=>server.listen(0,'127.0.0.1',done));
    browser=await launch({executablePath:await findChromiumExecutable(),headless:true,args:['--autoplay-policy=no-user-gesture-required']});
    const page=await browser.newPage();
    page.on('pageerror',e=>console.error(e));
    await page.goto('http://127.0.0.1:'+server.address().port+'/audio-test.html');
    const samples=await page.evaluate(async()=>{
        const {playFull}=await import('./full.mjs');
        const fonts=new Map(await Promise.all(['/msgothic.ttc','/unifont.otf'].map(async path=>
            [path,await (await fetch(path)).blob()])));
        const connect=GainNode.prototype.connect,meters=[];
        GainNode.prototype.connect=function(dest,...args){
            if(dest===this.context.destination){
                const meter=this.context.createAnalyser();
                connect.call(this,meter);meters.push(meter);
            }
            return connect.call(this,dest,...args);
        };
        const player=await playFull(document.querySelector('canvas'),undefined,{
            fonts,hosted:true,manualFrames:true,audioLevels:()=>[0.5,0],
            confirmedCoop:{rules:[3,0,1,2,3,0,0,0,739,3,0],seat:-1,music:1},
        });
        let frame=0;
        while(player.inputScene()!==1&&frame<1000)player.confirmed.step(frame++,[frame%2?272:0,0,0]);
        for(let i=0;i<30;i++)player.confirmed.step(frame++,[0,0,0]);
        player.present();player.unlock();
        const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
        await sleep(650);
        const values=[];
        // No more simulation or presentation calls. The native FM queue is only 80 ms long.
        for(const gain of [0.5,0,0.25,0.99,1]){
            if(values.length)player.setAudioLevels(gain,0);
            await sleep(120);
            const data=new Float32Array(meters[0].fftSize);
            let energy=0;
            for(let i=0;i<10;i++){
                await sleep(40);meters[0].getFloatTimeDomainData(data);
                for(const x of data)energy+=x*x;
            }
            values.push({gain,rms:Math.sqrt(energy/(10*data.length)),playing:player.health().audio.playing});
        }
        player.stop();return values;
    });
    console.log(samples);
    for(const {gain,rms,playing} of samples){
        assert(playing,'FM stopped while waiting for inputs');
        assert(gain?rms>0.00001:rms===0,'unexpected FM output at '+gain);
    }
}finally{await browser?.close();server.close();}
