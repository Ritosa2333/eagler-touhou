import {spawn} from 'node:child_process';
import {networkInterfaces} from 'node:os';
import {fileURLToPath} from 'node:url';
let port=8174,open=true,lan=false;
for(const argument of process.argv.slice(2)){
  if(argument==='--no-open')open=false;
  else if(argument==='--lan')lan=true;
  else if(/^--port=\d+$/.test(argument))port=Number(argument.slice(7));
  else throw Error('未知启动参数：'+argument);
}
if(!Number.isInteger(port)||port<1||port>65535)throw Error('本地端口无效');
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
process.env.EAGLER_TOUHOU_HOST=lan?'0.0.0.0':'127.0.0.1';
process.argv=[process.argv[0],'launcher/scripts/serve-static.mjs','site',String(port)];
await import('./launcher/scripts/serve-static.mjs');
if(lan){
  for(const entries of Object.values(networkInterfaces()))for(const entry of entries||[])if(entry.family==='IPv4'&&!entry.internal)console.log(`局域网访问：http://${entry.address}:${port}/`);
}
if(open){
  const url=`http://127.0.0.1:${port}/`;
  for(let attempt=0;attempt<100;attempt++){
    try{if((await fetch(url)).ok){spawn('cmd.exe',['/c','start','',url],{windowsHide:true,stdio:'ignore'});break;}}
    catch{}
    await new Promise(resolve=>setTimeout(resolve,50));
  }
}
