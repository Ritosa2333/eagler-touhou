import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {resolve,sep,extname} from 'node:path';
import puppeteer from '../../../../launcher/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js';

export async function browserRuntime({runtime='ports/thkkd-mp/runtime',data='ports/thkkd/build/web-content/thkkd.data',probe=false,ai=false,protocolTimeout=300000}={}){
  runtime=resolve(runtime);data=resolve(data);
  const server=createServer((request,response)=>{
    const pathname=decodeURIComponent(new URL(request.url,'http://localhost').pathname),diagnostic=(probe||ai)&&['/thkkd.mjs',ai?'/ai-probe.wasm':'/multiplayer-probe.wasm'].includes(pathname);
    const file=pathname==='/fixture.data'?data:diagnostic?resolve(runtime,'../build/web',(ai?'ai-probe':'multiplayer-probe')+(pathname.endsWith('.mjs')?'.mjs':'.wasm')):resolve(runtime,'.'+pathname);
    if(file!==data&&!diagnostic&&!file.startsWith(runtime+sep)){response.writeHead(404);response.end();return;}
    response.setHeader('Cross-Origin-Opener-Policy','same-origin');response.setHeader('Cross-Origin-Embedder-Policy','require-corp');
    response.setHeader('Content-Type',({'.mjs':'text/javascript','.wasm':'application/wasm','.html':'text/html','.woff2':'font/woff2'})[extname(file)]||'application/octet-stream');
    const stream=createReadStream(file);stream.on('error',()=>{response.statusCode=404;response.end();});stream.pipe(response);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await puppeteer.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,protocolTimeout,args:['--mute-audio'],defaultViewport:{width:960,height:720}});
  const errors=[];
  const newPage=async()=>{
    const context=await browser.createBrowserContext(),page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/thkkd.html?standalone=1&runtimeEpoch=1&data=/fixture.data`);
    await page.waitForFunction(()=>globalThis.__thkkdRuntime?.status().first||document.querySelector('#error')?.textContent,{timeout:120000});
    const error=await page.$eval('#error',node=>node.textContent);if(error)throw Error(error);
    await page.evaluate(async()=>{await __thkkdRuntime.stop();});return page;
  };
  return {browser,errors,newPage,close:async()=>{await browser.close();await new Promise(resolve=>server.close(resolve));}};
}
