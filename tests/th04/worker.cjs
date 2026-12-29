const {readFile}=require('node:fs/promises');
const {resolve,basename,sep}=require('node:path');
const {launchBrowser}=require('../runtime/th04/browser.cjs');

async function packagedFiles(){
  const base=resolve(process.env.PC98_TEST_BUILD_ROOT||resolve(__dirname,'../../ports/th04'));
  const root=resolve(base,'build-eagler');
  const pack=await readFile(resolve(base,'content/th04.data'));
  const start=12+pack.readUInt32LE(8);
  const files=JSON.parse(pack.subarray(12,start)).files;
  return name=>{
    const entry=files.find(file=>file.path===name);
    if(entry)return pack.subarray(start+entry.offset,start+entry.offset+entry.bytes);
    if(name.endsWith('.hdi.gz'))return readFile(resolve(base,'content/disks',basename(name)));
    const file=resolve(root,name);
    if(!file.startsWith(root+sep))throw Error('invalid runtime path');
    return readFile(file);
  };
}

// Run the full three-player worker. Extend its runtime only in this context.
async function runWorker(inject,rollback,scenario){
  const {serveStandalone}=await import('../runtime/th04/standalone.mjs');
  const read=process.argv.includes('--standalone')?undefined:await packagedFiles();
  const server=await serveStandalone((name,bytes)=>name==='netplay/runtime.js'?
    Buffer.concat([bytes,Buffer.from('\n'+inject)]):bytes,read);
  let browser;
  try{
    browser=await launchBrowser(process.env.PC98_BROWSER?{executablePath:process.env.PC98_BROWSER}:{});
    const page=await browser.newPage();
    await page.goto(server.origin);
    await page.evaluate(()=>{
      let id=0;
      const pending=new Map(),worker=new Worker('/netplay/runtime-worker.js',{type:'module'});
      worker.onmessage=({data})=>{
        if(!['error','result'].includes(data.type))return;
        const request=pending.get(data.id);
        if(!request)return;
        pending.delete(data.id);
        if(data.type==='error')request.reject(Error(data.message));
        else request.resolve(data.result);
      };
      worker.onerror=event=>{for(const request of pending.values())request.reject(Error(event.message));};
      window.call=(type,args=[],extra={})=>new Promise((resolve,reject)=>{
        const n=++id;
        const timer=setTimeout(()=>{pending.delete(n);reject(Error('Worker timeout: '+type));},120000);
        pending.set(n,{
          resolve(value){clearTimeout(timer);resolve(value);},
          reject(error){clearTimeout(timer);reject(error);}
        });
        worker.postMessage({type,id:n,args,...extra});
      });
    });
    await page.evaluate(rollback=>call('load',[],{configure:[0,0,3],settings:{
      players:3,rollback,language:'cn',p1:0,p2:2,p3:3,difficulty:1,lives:3,bombs:2
    }}),rollback);
    await page.evaluate(()=>call('start'));
    await scenario((...args)=>page.evaluate(args=>call('qa',args),args));
  }finally{
    await browser?.close();
    server.close();
  }
}
module.exports={runWorker};
