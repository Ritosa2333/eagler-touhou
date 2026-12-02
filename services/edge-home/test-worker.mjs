import assert from 'node:assert/strict';
import test from 'node:test';
import {createEdgeHandler} from './worker.mjs';

test('original-resource policy covers direct and discovered paths while support resources remain discoverable',async()=>{
 const data='/games/example/game.dat',music='/games/example/opening.ogg',language='/games/example/lang.zip';
 const asset={bytes:4,sha256:'a'.repeat(64)};
 const worker=createEdgeHandler({[data]:asset,[music]:asset,[language]:asset},[data,music]);
 for(const path of [data,music,data+'?v=1','/games/example/%67ame.dat',
  '/_eagler/resource-routes?path='+encodeURIComponent(data),'/_eagler/resource-routes?path='+encodeURIComponent(music)]) {
  const denied = await worker.fetch(new Request('https://touhouonline.com'+path),{RESOURCE_ENABLED:'true'});
  assert.equal(denied.status,404,path);
  assert.equal(denied.headers.get('Access-Control-Allow-Origin'),'*');
  assert.equal(denied.headers.get('Cross-Origin-Resource-Policy'),'cross-origin');
 }
 const request=new Request('https://touhouonline.com/_eagler/resource-routes?path='+encodeURIComponent(language));
 const response=await worker.fetch(request,{RESOURCE_ENABLED:'true'});
 assert.equal(response.status,200);assert.deepEqual((await response.json()).sources,['https://touhouonline.com'+language]);
 assert.equal((await worker.fetch(new Request('https://touhouonline.com/%ZZ'))).status,404);
 assert.equal((await worker.fetch(new Request('https://touhouonline.com/_eagler/resource-routes?path=http%3A%2F%2F%5B'))).status,404);
 assert.equal((await worker.fetch(new Request('https://unknown.example/'))).status,404);
});

test('account proxy is uncached and blocks internal paths; status proxy uses the verified client address',async()=>{
 const original=globalThis.fetch,requests=[];
 globalThis.fetch=async request=>{requests.push(request);return new Response('ok');};
 try {
  const worker=createEdgeHandler();
  const headers={'CF-Connecting-IP':'192.0.2.10','X-Real-IP':'198.51.100.20'};
  const response=await worker.fetch(new Request('https://touhouonline.com/api/ready',{headers}));
  assert.equal(requests[0].url,'https://api.touhouonline.com/api/ready');
  assert.equal(response.headers.get('Cache-Control'),'private, no-store');
  assert.equal((await worker.fetch(new Request('https://touhouonline.com/api/internal/health',{headers}))).status,404);
  assert.equal(requests.length,1);
  await worker.fetch(new Request('https://touhouonline.com/netplay-stats/rooms',{headers}));
  assert.equal(requests[1].url,'https://relay.touhouonline.com/netplay-stats/rooms');
  assert.equal(requests[1].headers.get('X-Real-IP'),'192.0.2.10');
  assert.equal((await worker.fetch(new Request('https://touhouonline.com/missing'))).status,400);
 }finally{globalThis.fetch=original;}
});
