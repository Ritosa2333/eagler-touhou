import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {networkInterfaces} from 'node:os';
import {resolve} from 'node:path';

const options={port:8174,relayPort:8175,open:true,lan:false,fallback:false,relay:null};
for(const argument of process.argv.slice(2)){
  if(argument==='--no-open')options.open=false;
  else if(argument==='--lan')options.lan=true;
  else if(argument==='--websocket-fallback')options.fallback=true;
  else if(/^--port=\d+$/.test(argument))options.port=Number(argument.slice(7));
  else if(/^--relay-port=\d+$/.test(argument))options.relayPort=Number(argument.slice(13));
  else if(argument.startsWith('--relay='))options.relay=new URL(argument.slice(8));
  else if(argument==='--help'){
    console.log('海恵堂联机本地启动：--port=8174 --relay-port=8175 --lan --websocket-fallback --relay=ws://房主地址:8175/ --no-open');process.exit(0);
  }else throw Error('未知启动参数：'+argument);
}
for(const port of [options.port,options.relayPort])if(!Number.isInteger(port)||port<1||port>65535)throw Error('本地端口无效');
if(!options.relay&&options.port===options.relayPort)throw Error('网站与 Relay 应使用不同端口');
if(options.relay&&(!['ws:','wss:'].includes(options.relay.protocol)||options.relay.username||options.relay.password||options.relay.hash))throw Error('Relay 地址无效');
if(options.relay&&(options.lan||options.fallback))throw Error('--lan 和 --websocket-fallback 用于本机托管 Relay');
const root=fileURLToPath(new URL('.',import.meta.url)),children=new Set(),relayUrl=options.relay?.href||`ws://127.0.0.1:${options.relayPort}/`,url=`http://127.0.0.1:${options.port}/lobby.html`;
let stopping=false,initialized=false;
const stop=code=>{if(stopping)return;stopping=true;process.exitCode=code;for(const child of children)if(child.exitCode===null)child.kill();if(process.connected)process.disconnect();};
process.on('SIGINT',()=>stop(0));process.on('SIGTERM',()=>stop(0));process.on('SIGBREAK',()=>stop(0));process.on('exit',()=>stop(process.exitCode||0));
process.on('message',message=>{if(message==='stop')stop(0);});
const start=(script,args,env,ready)=>new Promise((accept,reject)=>{
  const child=spawn(process.execPath,[resolve(root,script),...args],{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,...env}});children.add(child);let output='',settled=false;
  const timer=setTimeout(()=>{if(!settled){settled=true;reject(Error('服务启动超时：'+script));}},15000);
  const receive=(bytes,error=false)=>{(error?process.stderr:process.stdout).write(bytes);output+=bytes;const state=ready(output);if(!settled&&state){settled=true;clearTimeout(timer);accept({child,...state});}};
  child.stdout.on('data',bytes=>receive(bytes));child.stderr.on('data',bytes=>receive(bytes,true));
  child.once('error',error=>{clearTimeout(timer);if(!settled){settled=true;reject(error);}else stop(1);});
  child.once('exit',code=>{children.delete(child);clearTimeout(timer);if(!settled){settled=true;reject(Error(`服务退出（${code}）：${script}`));}else if(initialized&&!stopping){console.error('本地服务已停止：'+script);stop(code||0);}});
});
try{
  const website=await start('launcher/scripts/serve-static.mjs',['site',String(options.port)],{EAGLER_TOUHOU_HOST:options.lan?'0.0.0.0':'127.0.0.1',EAGLER_TOUHOU_NETPLAY_RELAY:relayUrl,...(options.lan&&!options.relay?{EAGLER_TOUHOU_NETPLAY_RELAY_AUTO_HOST:'1'}:{})},text=>text.includes('already running:')?{reused:true}:text.includes('Eagler Touhou host:')?{reused:false}:null);
  if(!website.reused&&!options.relay)await start('relay/server/netplay-relay.mjs',[],{EAGLER_NETPLAY_RELAY_HOST:options.lan?'0.0.0.0':'127.0.0.1',EAGLER_NETPLAY_RELAY_PORT:String(options.relayPort),EAGLER_NETPLAY_GAMEPLAY_RELAY_FALLBACK:options.fallback?'1':'0'},text=>/listening ws:/.test(text)?{ready:true}:null);
  if(!stopping){
    console.log(`海恵堂联机页面：${url}`);
    if(options.lan)for(const entries of Object.values(networkInterfaces()))for(const entry of entries||[])if(entry.family==='IPv4'&&!entry.internal){
      console.log(`局域网联机页面：http://${entry.address}:${options.port}/lobby.html`);
      console.log(`队友在自己的电脑运行：启动海惠堂联机.cmd --relay=ws://${entry.address}:${options.relayPort}/`);
    }
    if(!website.reused)console.log('按 Ctrl+C 停止本次网站与 Relay。');
    if(options.open)spawn('cmd.exe',['/c','start','',url],{windowsHide:true,stdio:'ignore'}).unref();
    initialized=!website.reused;if(website.reused)stop(0);
  }
}catch(error){console.error(error.message);stop(1);}
