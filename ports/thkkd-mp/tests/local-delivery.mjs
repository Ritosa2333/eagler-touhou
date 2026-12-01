import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const args=Object.fromEntries(process.argv.slice(2).map(value=>{const at=value.indexOf('=');return [value.slice(2,at),value.slice(at+1)];}));
assert.ok(args.package,'--package=本地交付目录');const root=resolve(args.package),output=resolve(args.output||'ports/thkkd-mp/build/local-delivery');mkdirSync(output,{recursive:true});
const {WebSocket}=createRequire(pathToFileURL(resolve(root,'relay/package.json')))('ws'),children=[],sockets=[],report={category:'T12/T16',scope:'包内Node、网站、Relay、启动生命周期与HTTP文件身份',steps:[]},sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const wait=async(predicate,label)=>{const deadline=Date.now()+20000;while(!await predicate()){if(Date.now()>deadline)throw Error(label+' 超时');await new Promise(resolve=>setTimeout(resolve,50));}};
const launch=parameters=>{const child=spawn(resolve(root,'server/node.exe'),[resolve(root,'launch.mjs'),'--no-open',...parameters],{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe','ipc']});child.log='';child.stdout.on('data',bytes=>child.log+=bytes);child.stderr.on('data',bytes=>child.log+=bytes);children.push(child);return child;};
const stop=async child=>{if(child.exitCode!==null)return;child.send('stop');await wait(()=>child.exitCode!==null,'停止包内服务');assert.equal(child.exitCode,0);};
const document=async(port,path='site-manifest.json')=>{const response=await fetch(`http://127.0.0.1:${port}/${path}`);assert.equal(response.status,200);return response.json();};
let occupied;
try{
  const before=sha(readFileSync(resolve(root,'site/site-manifest.json'))),host=launch(['--port=19174','--relay-port=19175','--websocket-fallback']);
  await wait(()=>host.log.includes('海恵堂联机页面：')||host.exitCode!==null,'包内启动');assert.equal(host.exitCode,null,host.log);report.steps.push('包内Node启动网站和Relay');
  const site=await document(19174);assert.equal(site.shared.netplayRelay,'ws://127.0.0.1:19175/');const legacy=await document(19174,'host-manifest.json');assert.equal(legacy.schema,'eagler-touhou/host-manifest/1');assert.deepEqual({...legacy,schema:site.schema},site);assert.equal(sha(readFileSync(resolve(root,'site/site-manifest.json'))),before);report.steps.push('启动参数覆盖响应中的Relay地址且磁盘清单保持原字节');
  const base=new URL(site.games.thkkd.multiplayerRuntime,'http://127.0.0.1:19174/'),manifest=await(await fetch(new URL('manifest.json',base))).json(),inventory=JSON.parse(readFileSync(resolve(root,'SOURCE.json'),'utf8')).runtime.files;let files=0;
  for(const [name,expected]of Object.entries(inventory)){const response=await fetch(new URL(name,base)),bytes=new Uint8Array(await response.arrayBuffer());assert.equal(response.status,200,name);assert.equal(bytes.length,expected.bytes,name);assert.equal(sha(bytes),expected.sha256,name);files++;}
  const wasm=new WebAssembly.Module(new Uint8Array(await(await fetch(new URL('thkkd.wasm',base))).arrayBuffer()));assert.ok(WebAssembly.Module.exports(wasm).every(entry=>!entry.name.startsWith('thkkd_test_')));report.runtime={...manifest,files,aiExportsAbsent:true};report.steps.push('HTTP Runtime逐文件身份与正式导出检查');
  const source=JSON.parse(readFileSync(resolve(root,'SOURCE.json'),'utf8')),normalBase=new URL(site.games.thkkd.runtime,'http://127.0.0.1:19174/');let normalFiles=0;
  for(const [name,expected]of Object.entries(source.singleplayerFiles.files)){const response=await fetch(new URL(name,normalBase)),bytes=new Uint8Array(await response.arrayBuffer());assert.equal(response.status,200,name);assert.equal(sha(bytes),expected.sha256,name);normalFiles++;}
  report.singleplayer={buildId:source.singleplayerRuntime.buildId,files:normalFiles,wasmSha256:source.singleplayerFiles.files['thkkd.wasm'].sha256};report.steps.push('单机Runtime与本轮长录像受测构建逐文件相同');
  const members=[];
  for(let seat=0;seat<2;seat++){
    const client=`delivery_client_${seat}`,member=`delivery_member_${seat}`,socket=new WebSocket(`ws://127.0.0.1:19175/?room=thkkdmp-76543210&lobby=${client}&member=${member}&intent=${seat?'join':'create'}&players=2&difficulty=1&visibility=private`),messages=[];sockets.push(socket);socket.on('message',data=>{try{messages.push(JSON.parse(String(data)));}catch{}});socket.on('error',()=>{});await wait(()=>messages.some(message=>message.type==='state'),'包内Relay加入房间');socket.send(JSON.stringify({type:'take-seat',seat,loadout:seat?4:0}));await wait(()=>messages.some(message=>message.room?.seats?.[seat]?.clientId===client),'包内Relay席位');members.push({socket,messages});
  }
  for(const {socket}of members)socket.send(JSON.stringify({type:'set-ready',ready:true}));await wait(()=>members[0].messages.some(message=>message.room?.seats?.slice(0,2).every(seat=>seat?.ready)),'全员准备');members[0].socket.send(JSON.stringify({type:'start'}));await wait(()=>members.every(peer=>peer.messages.some(message=>message.type==='start')),'包内Relay开局');report.steps.push('包内Relay真实WebSocket房间准备与开局');
  const duplicate=launch(['--port=19174','--relay-port=19175','--websocket-fallback']);await wait(()=>duplicate.exitCode!==null,'重复启动复用');assert.equal(duplicate.exitCode,0,duplicate.log);assert.ok(duplicate.log.includes('already running:'));report.steps.push('相同站点重复启动复用现有服务');
  const client=launch(['--port=19176','--relay=ws://127.0.0.1:19175/']);await wait(()=>client.log.includes('海恵堂联机页面：')||client.exitCode!==null,'队友启动');assert.equal(client.exitCode,null,client.log);assert.equal((await document(19176)).shared.netplayRelay,site.shared.netplayRelay);assert.ok(!client.log.includes('listening ws:'));await stop(client);assert.equal(host.exitCode,null);assert.ok(sockets.every(socket=>socket.readyState===WebSocket.OPEN));report.steps.push('队友使用自己的本地网页，停止后房主和Relay继续运行');
  occupied=createServer((request,response)=>{response.setHeader('Content-Type','application/json');response.end('{}');});await new Promise(resolve=>occupied.listen(19177,'127.0.0.1',resolve));const conflict=launch(['--port=19177','--relay-port=19178']);await wait(()=>conflict.exitCode!==null,'端口冲突退出');assert.equal(conflict.exitCode,1);assert.deepEqual(await document(19177),{});report.steps.push('端口冲突退出并保留原服务');
  await stop(host);await wait(()=>sockets.every(socket=>socket.readyState===WebSocket.CLOSED),'停止Relay连接');await assert.rejects(fetch('http://127.0.0.1:19174/'));report.steps.push('停止命令清理本次网站与Relay');report.result='passed';console.log(JSON.stringify(report));
}catch(error){report.result='failed';report.error=String(error.stack||error);report.logs=children.map(child=>child.log);console.error(error);process.exitCode=1;}
finally{for(const socket of sockets)socket.terminate();for(const child of children)if(child.exitCode===null){try{await stop(child);}catch{child.kill();}}if(occupied)await new Promise(resolve=>occupied.close(resolve));writeFileSync(resolve(output,'result.json'),JSON.stringify(report,null,2)+'\n');}
