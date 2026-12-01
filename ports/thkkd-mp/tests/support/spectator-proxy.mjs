import {createRequire} from 'node:module';
const {WebSocket,WebSocketServer}=createRequire(new URL('../../../../services/relay/package.json',import.meta.url))('ws');
export async function spectatorProxy(relayPort){
  const server=new WebSocketServer({host:'127.0.0.1',port:0}),connections=new Set();
  await new Promise(resolve=>server.once('listening',resolve));
  server.on('connection',(client,request)=>{
    const upstream=new WebSocket(`ws://127.0.0.1:${relayPort}${request.url}`),pair={client,upstream};connections.add(pair);const queued=[];
    client.on('message',(bytes,binary)=>{if(upstream.readyState===WebSocket.OPEN)upstream.send(bytes,{binary});else queued.push([bytes,binary]);});
    upstream.on('open',()=>{for(const [bytes,binary]of queued)upstream.send(bytes,{binary});queued.length=0;});
    upstream.on('message',(bytes,binary)=>{if(client.readyState===WebSocket.OPEN)client.send(bytes,{binary});});
    const close=(socket,code,reason)=>{if(socket.readyState!==WebSocket.OPEN){if(socket.readyState===WebSocket.CONNECTING)socket.terminate();return;}if(code===1000||code>=3000)socket.close(code,reason);else socket.terminate();};
    client.on('close',(code,reason)=>{connections.delete(pair);close(upstream,code,reason);});upstream.on('close',(code,reason)=>close(client,code,reason));
    client.on('error',()=>{});upstream.on('error',()=>{});
  });
  return {url(url){const parsed=new URL(url);parsed.port=String(server.address().port);return parsed.href;},cut(){for(const {client,upstream}of connections){client.terminate();upstream.terminate();}},async close(){for(const {client,upstream}of connections){client.terminate();upstream.terminate();}await new Promise(resolve=>server.close(resolve));}};
}
