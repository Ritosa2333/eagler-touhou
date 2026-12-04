import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createServer as httpServer} from 'node:http';
import {createServer as httpsServer} from 'node:https';
import {connect} from 'node:net';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';

const [driver,openssl,...emulator]=process.argv.slice(2);
assert(driver&&openssl,'expected native driver and OpenSSL executable');
const root=resolve('native-replay-upload');mkdirSync(root,{recursive:true});
const key=join(root,'key.pem'),cert=join(root,'cert.pem');
execFileSync(openssl,['req','-x509','-newkey','rsa:2048','-nodes','-sha256','-days','3',
 '-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost,IP:127.0.0.1',
 '-addext','basicConstraints=critical,CA:TRUE','-addext','extendedKeyUsage=serverAuth',
 '-keyout',key,'-out',cert],{stdio:'ignore',windowsHide:true});
const bytes=process.env.EAGLER_NATIVE_REPLAY_TEST_FILE?readFileSync(process.env.EAGLER_NATIVE_REPLAY_TEST_FILE):Buffer.from(Array.from({length:4096},(_,n)=>n&255));
const file=join(root,'含 空格.rpy');writeFileSync(file,bytes);
const empty=join(root,'empty.rpy'),maximum=join(root,'maximum.rpy'),oversize=join(root,'oversize.rpy');
writeFileSync(empty,Buffer.alloc(0));writeFileSync(maximum,Buffer.alloc(1024*1024,0xa7));writeFileSync(oversize,Buffer.alloc(1024*1024+1,0xa7));
const sockets=new Set(),servers=[];let active;
const track=socket=>{sockets.add(socket);socket.on('close',()=>sockets.delete(socket));};
function receive(req,res){
 const chunks=[];req.on('data',data=>chunks.push(data));req.on('end',()=>{
  const item={path:req.url,method:req.method,headers:req.headers,bytes:Buffer.concat(chunks)};
  active.requests.push(item);
  const index=active.requests.length-1,status=active.statuses?.[index]??200;
  const finish=()=>{
   if(active.resetFirst&&index===0){req.socket.destroy();return;}
   if(active.truncated){res.writeHead(200,{'Content-Length':'200','Connection':'close'});res.end('{"receipt":"truncated"}');return;}
   res.writeHead(status,{'Content-Type':'application/json',...(status===302?{Location:'/redirect-target'}:{})});
   res.end(active.body??JSON.stringify({receipt:'saved'}));
  };
  if(active.delayMs)setTimeout(finish,active.delayMs);else finish();
 });
}
async function listen(server){server.on('connection',track);servers.push(server);server.listen(0,'127.0.0.1');await once(server,'listening');return server.address().port;}
const plain=await listen(httpServer(receive));
const secure=await listen(httpsServer({key:readFileSync(key),cert:readFileSync(cert)},receive));
servers.at(-1).on('tlsClientError',()=>{});
const proxy=httpServer((_req,res)=>{active.proxyRequests++;res.writeHead(502).end();});
proxy.on('connect',(req,socket,head)=>{
 active.connects.push({target:req.url,headers:req.headers});
 const upstream=connect(secure,'127.0.0.1',()=>{socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');if(head.length)upstream.write(head);socket.pipe(upstream);upstream.pipe(socket);});
 track(upstream);upstream.on('error',()=>socket.destroy());socket.on('error',()=>upstream.destroy());socket.on('close',()=>upstream.destroy());
});
const proxyPort=await listen(proxy),http=`http://127.0.0.1:${plain}`,https=`https://localhost:${secure}`;
const cases=[
 {name:'http-ticket-first',origin:http,requests:1,receipts:['saved']},
 {name:'http-file-first',origin:http,fileFirst:true,requests:1,receipts:['saved']},
 {name:'fixed-endpoint',origin:http+'/ignored?query=ignored#fragment',requests:1,receipts:['saved']},
 {name:'duplicate-publication',origin:http,duplicate:true,requests:1,receipts:['saved']},
 {name:'notify-disabled',origin:http,notify:false,requests:1,receipts:[]},
 {name:'upload-disabled',origin:http,enabled:false,requests:0,receipts:[]},
 {name:'upload-handler-absent',origin:http,uploader:false,requests:0,receipts:[]},
 {name:'empty-file',origin:http,file:empty,requests:0,receipts:[]},
 {name:'maximum-file',origin:http,file:maximum,requests:1,receipts:['saved']},
 {name:'oversize-file',origin:http,file:oversize,requests:0,receipts:[]},
 {name:'invalid-http-host',origin:`http://localhost:${plain}`,requests:0,receipts:[]},
 {name:'userinfo',origin:`https://user:password@localhost:${secure}`,requests:0,receipts:[]},
 {name:'numeric-http-alias',origin:`http://2130706433:${plain}`,requests:0,receipts:[]},
 {name:'invalid-scheme',origin:`ftp://127.0.0.1:${plain}`,requests:0,receipts:[]},
 {name:'expired-ticket',origin:http,expiresMs:-1,requests:0,receipts:[]},
 {name:'long-lived-ticket',origin:http,expiresMs:181000,requests:0,receipts:[]},
 {name:'invalid-token',origin:http,token:'invalid\r\ntoken',requests:0,receipts:[]},
 {name:'client-error',origin:http,statuses:[400],requests:1,receipts:[]},
 ...[408,429,500].map(status=>({name:'retry-'+status,origin:http,statuses:[status,200],requests:2,receipts:['saved']})),
 {name:'reset-retry',origin:http,resetFirst:true,requests:2,receipts:['saved']},
 {name:'response-limit',origin:http,body:JSON.stringify({receipt:'saved',padding:'x'.repeat(1024)}),requests:1,receipts:[]},
 {name:'response-boundary',origin:http,body:JSON.stringify({receipt:'saved',padding:'x'.repeat(1024-JSON.stringify({receipt:'saved',padding:''}).length)}),requests:1,receipts:['saved']},
 {name:'truncated-response',origin:http,truncated:true,requests:1,receipts:[]},
 {name:'retry-expiry',origin:http,statuses:Array(8).fill(500),expiresMs:1200,waitMs:1800,requests:3,receipts:[]},
 {name:'receipt-limit',origin:http,body:JSON.stringify({receipt:'x'.repeat(161)}),requests:1,receipts:[]},
 {name:'receipt-boundary',origin:http,body:JSON.stringify({receipt:'x'.repeat(160)}),requests:1,receipts:['x'.repeat(160)]},
 {name:'invalid-json',origin:http,body:'{bad',requests:1,receipts:[]},
 {name:'redirect-blocked',origin:http,statuses:[302],requests:1,receipts:[]},
 {name:'tls-trusted',origin:https,trust:true,requests:1,receipts:['saved']},
 {name:'tls-untrusted',origin:https,requests:0,receipts:[],expiresMs:700},
 {name:'tls-proxy',origin:https,trust:true,useProxy:true,requests:1,receipts:['saved']},
 {name:'tls-proxy-hostname',origin:`https://wrong.invalid:${secure}`,trust:true,useProxy:true,requests:0,receipts:[],expiresMs:700},
 {name:'survives-room-close',origin:http,closeEarly:true,delayMs:200,requests:1,receipts:[]},
 {name:'four-upload-jobs',origin:http,uploads:5,delayMs:700,requests:4,receipts:['saved','saved','saved','saved'],waitMs:1800},
 {name:'account',origin:http,account:true,requests:1},
 {name:'account-no-proxy',origin:http,account:true,forceAllProxy:true,requests:1},
 {name:'account-response-boundary',origin:http,account:true,body:JSON.stringify({padding:'x'.repeat(40*1024-JSON.stringify({padding:''}).length)}),requests:1},
 {name:'account-response-limit',origin:http,account:true,body:JSON.stringify({padding:'x'.repeat(40*1024)}),requests:1,rejected:true},
 {name:'account-invalid-origin',origin:`http://localhost:${plain}`,account:true,requests:0,rejected:true},
];
const reports=[];
try{
 for(const test of cases){
  active={...test,requests:[],connects:[],proxyRequests:0};
  const cfg={...test,file:test.file??file,waitMs:test.waitMs??1100};
  const config=join(root,test.name+'.json');writeFileSync(config,JSON.stringify(cfg));
  const env={...process.env};
  for(const name of Object.keys(env))if(/^(?:https?|all|no)_proxy$/i.test(name)||name==='SSL_CERT_FILE'||name==='CURL_CA_BUNDLE')delete env[name];
  env.NO_PROXY=test.useProxy?'':'127.0.0.1,localhost';
  if(test.useProxy)env.https_proxy=`http://127.0.0.1:${proxyPort}`;
  if(test.forceAllProxy){env.all_proxy=`http://127.0.0.1:${proxyPort}`;env.NO_PROXY='';}
  if(test.trust)env.SSL_CERT_FILE=cert;
  const child=spawn(emulator[0]??driver,[...emulator.slice(1),...(emulator.length?[driver]:[]),config],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';
  child.stdout.on('data',data=>stdout+=data);child.stderr.on('data',data=>stderr+=data);
  const timer=setTimeout(()=>child.kill(),20000);
  let code;try{[code]=await once(child,'exit');}finally{clearTimeout(timer);}
  writeFileSync(join(root,test.name+'.log'),stdout+stderr);
  assert.equal(code,0,test.name+'\n'+stdout+stderr);
  const result=JSON.parse(stdout.trim().split('\n').at(-1));
  assert.equal(active.requests.length,test.requests,test.name+' HTTP request count');
  if(!test.account){assert.equal(result.enabled,test.enabled!==false&&test.uploader!==false,test.name+' upload capability');assert.deepEqual(result.receipts.sort(),test.receipts.sort(),test.name+' signaling receipts');}
  else assert.equal(JSON.stringify(result.account).includes('无法打开登录窗口'),!!test.rejected,test.name+' account outcome');
  const expected=readFileSync(cfg.file);
  for(const request of active.requests){
   assert.equal(request.method,'POST');assert.equal(request.path,test.account?'/api/account-bridge':'/api/v1/th09/replays');
   if(test.account){
    assert.equal(request.headers.origin,'eagler-overlay://panel');assert.equal(request.headers['content-type'],'application/json');
    assert.deepEqual(JSON.parse(request.bytes.toString()),{command:'open_account',args:{}});
   }else{
    assert.equal(request.headers.authorization,'Bearer '+(test.token??'local_test_token'));
    assert.equal(request.headers['content-type'],'application/octet-stream');assert.deepEqual(request.bytes,expected);
   }
  }
  for(const item of active.connects)assert.equal(item.headers.authorization,undefined,'Bearer header leaked to proxy');
  if(test.useProxy)assert(active.connects.length>0,test.name+' proxy was bypassed');
  if(test.forceAllProxy)assert.equal(active.proxyRequests,0,'account request reached proxy');
  const report={case:test.name,exitCode:code,requests:active.requests.length,proxyConnections:active.connects.length,receipts:result.receipts?.length??0,inputSha256:test.account?null:createHash('sha256').update(expected).digest('hex'),requestBodiesSha256:active.requests.map(item=>createHash('sha256').update(item.bytes).digest('hex')),maximumPumpUs:result.maximumPumpUs??null};
  reports.push(report);console.log(JSON.stringify(report));
 }
 writeFileSync(join(root,'results.json'),JSON.stringify({realReplayInput:process.env.EAGLER_NATIVE_REPLAY_TEST_FILE??null,cases:reports},null,2)+'\n');
}finally{
 for(const socket of sockets)socket.destroy();
 for(const server of servers)server.close();
}
