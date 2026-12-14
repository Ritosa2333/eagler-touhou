// Import TH04 Akyu Vol. 1 into local build outputs.
import {copyFileSync, mkdirSync, readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';

const root=fileURLToPath(new URL('../',import.meta.url));
const input=resolve(process.argv.slice(2).find(arg=>arg!=='--desktop') ?? resolve(root,'../eagler-touhou-main/ports/th04/web/bgm/akyu'));
const web=resolve(root,process.env.TH04_OUTPUT ?? 'artifacts/runtime','akyu');
const desktop=resolve(root,'build/GENSO/akyu');
const manifest=JSON.parse(readFileSync(resolve(input,'manifest.json'),'utf8'));
const stems=[...readFileSync(resolve(root,'Game/MusicRoom/MusicTracks.h'),'utf8').matchAll(/\{"(\w+)",/g)].map(m=>m[1]);
if(manifest.volume!==1 || stems.length!==22) throw Error('Expected TH04 Akyu Vol. 1');
mkdirSync(web,{recursive:true});
const native=process.argv.includes('--desktop');
if(native)mkdirSync(desktop,{recursive:true});
for(const [i,stem] of stems.entries()){
    const track=manifest.tracks[stem.toLowerCase()+'-m86'];
    const name=String(i+1).padStart(2,'0');
    const file=resolve(input,name+'.opus');
    if(track.url!=='akyu/'+name+'.opus' || !track.fullLoop ||
       createHash('sha256').update(readFileSync(file)).digest('hex')!==track.audioSha256)
        throw Error('Album mismatch: '+stem);
    copyFileSync(file,resolve(web,name+'.opus'));
    if(native)execFileSync('ffmpeg',['-loglevel','error','-y','-i',file,'-ar','44100','-ac','2',
        '-f','s16le',resolve(desktop,name+'.pcm')]);
}
console.log('Staged 22 verified TH04 recordings: '+web+(native?' and '+desktop:''));
