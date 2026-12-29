// Private development server: explicit file allowlist, loopback only.
import http from 'node:http';
import {attachNetplay} from './netplay-relay.mjs';
import {createHash} from 'node:crypto';
import {createReadStream,statSync,readdirSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {root,fixtures} from '../target.mjs';
const workspace=resolve(root,'..');
// Explicit read-only fixtures for isolated worktrees; never silently use a
// different Runtime binary or copy private game content into source control.
const fixtureWorkspace=process.env.TH09_FIXTURE_ROOT?resolve(process.env.TH09_FIXTURE_ROOT):workspace;
const fixtureAssets=resolve(process.env.TH09_FIXTURE_ASSETS||resolve(fixtureWorkspace,'web/assets/sdl-native'));
const fixtureMusic=resolve(process.env.TH09_FIXTURE_MUSIC||resolve(fixtureAssets,'music'));
export async function presentationServer(port=0,{release=false,artifactDirectory=process.env.TH09_OUTPUT,archiveApi}={}){
 const replayPath='/api/v1/th09/replays';
 const replayEndpoint=archiveApi ? new URL(replayPath,archiveApi) : null;
 if(replayEndpoint&&(replayEndpoint.protocol!=='http:'||replayEndpoint.hostname!=='127.0.0.1'))
  throw Error('The fixture replay API must be on IPv4 loopback');
 const compiled=artifactDirectory?resolve(artifactDirectory):resolve(root,release?'artifacts/sdl-release':'artifacts/sdl3');
 const files=new Map([
  ['/',resolve(fixtures,'browser/presentation.html')],
  ['/probe.mjs',resolve(compiled,release?'th09.mjs':'th09-presentation.mjs')],
  [release?'/th09.wasm':'/th09-presentation.wasm',resolve(compiled,release?'th09.wasm':'th09-presentation.wasm')],
  ['/th09.dat',resolve(process.env.TH09_FIXTURE_DATA||resolve(fixtureWorkspace,'[th09] 东方花映塚 (日文版)/th09.dat'))],
 ]);
 for(const name of ['th09.html','style.css','shell.mjs','keyboard.mjs','directory-keyboard.mjs','netplay.mjs','shared-netplay.mjs','spectator-tape.mjs','spectator-timeline.mjs','spectator-timeline-view.mjs'])files.set('/app/'+name,resolve(root,'sdl-runtime',name));
 files.set('/app/match-archive-player.mjs',resolve(root,'sdl-runtime/match-archive-player.mjs'));
 files.set('/app/th09-match-archive.mjs',resolve(workspace,'../../common/contracts/th09-match-archive.mjs'));
 files.set('/app/motion-replay.mjs',resolve(workspace,'../../common/formats/th09-replay.mjs'));
 files.set('/app/auto-replay.mjs',resolve(root,'sdl-runtime/auto-replay.mjs'));
 files.set('/app/playback-clock.mjs',resolve(workspace,'../../common/browser/playback-clock.mjs'));
 files.set('/app/replay-player.mjs',resolve(root,'sdl-runtime/replay-player.mjs'));
 files.set('/app/th09-replay-upload.mjs',resolve(root,'sdl-runtime/th09-replay-upload.mjs'));
 files.set('/app/competition-replay-upload.mjs',resolve(workspace,'../../common/browser/competition-replay-upload.mjs'));
 files.set('/contracts/competition.mjs',resolve(workspace,'../../common/contracts/competition.mjs'));
 for(const name of ['cp932.bin','blend.bin','msgothic.ttc'])files.set('/'+name,resolve(fixtureAssets,name));
 const music=readdirSync(fixtureMusic).filter(n=>n.endsWith('.ogg')).sort();
 for(const name of music)files.set('/music/'+name,resolve(fixtureMusic,name));
 const resources=[...files].filter(([url])=>url==='/th09.dat'||url.startsWith('/music/')||['/cp932.bin','/blend.bin','/msgothic.ttc'].includes(url)).map(([url,path])=>({url,path:url.startsWith('/music/')||url==='/th09.dat'?url:'/fonts'+url,bytes:statSync(path).size,sha256:createHash('sha256').update(readFileSync(path)).digest('hex')}));
 const server=http.createServer((req,res)=>{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  res.setHeader('Cross-Origin-Opener-Policy','same-origin');res.setHeader('Cross-Origin-Embedder-Policy','require-corp');res.setHeader('Cache-Control','no-store');
  if(replayEndpoint&&req.method==='POST'&&path===replayPath){
   const upstream=http.request(replayEndpoint,{method:req.method,headers:{
    authorization:req.headers.authorization??'', 'content-type':req.headers['content-type']??'',
   }},response=>{res.writeHead(response.statusCode??502);response.pipe(res);});
   upstream.on('error',()=>res.writeHead(502).end());
   req.pipe(upstream);
   return;
  }
  if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405).end();return;}
  if(path==='/version.json'||path==='/app/version.json'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({game:'th09',build:JSON.parse(readFileSync(resolve(compiled,'build.json'),'utf8')).sha256.slice(0,24)}));return;}
  if(path==='/'&&release){const html=readFileSync(files.get('/'),'utf8').replace('core._th09_title_open()','core._th09_game_open(12345)').replaceAll('core._th09_probe_error()','core._th09_error()').replace(/window.probeStatus=.*?;/,'window.probeStatus=()=>[];');res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
  if(path==='/resources.json'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify(resources));return;}
  if(path==='/music.json'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify(music));return;}
  const file=files.get(path);if(!file){res.writeHead(404).end();return;}
  const type=path.endsWith('.mjs')?'text/javascript':path.endsWith('.wasm')?'application/wasm':path.endsWith('.css')?'text/css':path==='/'||path.endsWith('.html')?'text/html; charset=utf-8':'application/octet-stream';
  res.setHeader('Content-Type',type);res.setHeader('Content-Length',statSync(file).size);if(req.method==='HEAD'){res.end();return;}createReadStream(file).pipe(res);
 });
 const netplay=attachNetplay(server,{build:JSON.parse(readFileSync(resolve(compiled,'build.json'),'utf8')).sha256.slice(0,24)});
 await new Promise((accept,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',accept);});
 return {server,netplay,url:'http://127.0.0.1:'+server.address().port};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){const {url}=await presentationServer(Number(process.argv[2]??8096));console.log(url);}
