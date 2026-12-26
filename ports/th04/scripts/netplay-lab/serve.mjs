// Run from a packaged TH04 checkout: node scripts/netplay-lab/serve.mjs
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
const root=resolve(import.meta.dirname,'../..');
const {WebSocketServer}=createRequire(resolve(root,'../../services/relay/package.json'))('ws');
const ui=createRequire(resolve(root,'../../launcher/package.json'));
const icons=ui('lucide-react');
const {createElement}=ui('react');
const {renderToStaticMarkup}=ui('react-dom/server');
const port=Number(process.argv[2]||18424);
const files=new Map();
for(const name of ['index.html','dashboard.mjs','device.html','device.mjs','network.mjs','lab.css'])
    files.set('/'+name,resolve(import.meta.dirname,name));
const runtime=resolve(root,'build-eagler');
const manifest=JSON.parse(await readFile(resolve(runtime,'runtime-files.json'),'utf8'));
for(const name of Object.keys(manifest.files)) files.set('/'+name,resolve(runtime,name));
files.set('/th04.data',resolve(root,'content/th04.data'));
const types={'.mjs':'text/javascript','.js':'text/javascript','.html':'text/html; charset=utf-8','.css':'text/css','.wasm':'application/wasm'};
const hosts=['127.0.0.1','127.0.0.2','127.0.0.3'];
const origins=hosts.map(host=>'http://'+host+':'+port);
const rooms=new Map();
const wss=new WebSocketServer({noServer:true});
function connect(ws,url){
    const id=url.get('run'), seat=Number(url.get('player'));
    const room=rooms.get(id)??{signal:new Map(),data:new Map(),ready:new Set()};
    rooms.set(id,room);
    const signal=url.has('signal'),sockets=signal?room.signal:room.data;
    sockets.set(seat,ws);
    ws.on('close',()=>{
        sockets.delete(seat);
        if(!room.signal.size&&!room.data.size)rooms.delete(id);
    });
    if(!signal)return; // The lab has no spectator subscribers.
    ws.send(JSON.stringify({type:'peers',peers:[...sockets.keys()].filter(n=>n!==seat),iceServers:[]}));
    for(const [other,s] of sockets)if(other!==seat)s.send(JSON.stringify({type:'peer-join',player:seat}));
    ws.on('message',bytes=>{
        const msg=JSON.parse(bytes);
        if(msg.type==='signal'){
            sockets.get(msg.to)?.send(JSON.stringify({...msg,from:seat}));
        }else if(msg.type==='rtc-ready'){
            room.ready.add(seat);
            if(room.ready.size===3)for(const s of sockets.values())s.send('{"type":"route","mode":"rtc"}');
        }else if(msg.type==='rtc-failed'){
            for(const s of sockets.values())s.send(JSON.stringify({type:'error',error:'WebRTC 连接失败'}));
        }
    });
}
for(const host of hosts){
    const server=createServer(async(req,res)=>{
        const path=new URL(req.url,origins[0]).pathname;
        const file=files.get(path==='/'?'/index.html':path);
        if(!file){res.writeHead(404);res.end();return;}
        let body=await readFile(file);
        if(file===files.get('/index.html'))body=body.toString().replace(/{{(\w+)}}/g,(_,name)=>
            renderToStaticMarkup(createElement(icons[name],{size:17})));
        res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream',
            'Cache-Control':'no-store','Cross-Origin-Resource-Policy':path==='/device.html'?'cross-origin':'same-origin',
            'Content-Security-Policy':"frame-ancestors "+origins[0]});
        res.end(body);
    });
    server.on('upgrade',(req,socket,head)=>{
        if(!origins.includes(req.headers.origin))return socket.destroy();
        const url=new URL(req.url,origins[0]);
        wss.handleUpgrade(req,socket,head,ws=>connect(ws,url.searchParams));
    });
    server.listen(port,host);
}
console.log(origins[0]);
