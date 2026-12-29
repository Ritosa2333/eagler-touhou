// Some cross-game UI dependencies belong to the author Launcher, even in a TH128-only Host.
// Read omitted sparse-checkout files from their existing Git blob; never checkout/write another port.
import {execFileSync} from 'node:child_process';import {readFile,writeFile,mkdir} from 'node:fs/promises';import {dirname,join,posix} from 'node:path';
import {helpSources} from '../../../launcher/lib/help-sources.mjs';

const helpFiles = Object.values(helpSources).flatMap(locale => Object.values(locale));
const inputs=[
 'docs/TOUHOU_PROGRESS.md',
 ...new Set(helpFiles.map(file => posix.join('launcher', file))),
 'common/browser/competition-replay-upload.mjs',
 'common/browser/touhou-archive.mjs',
 'common/formats/th09-replay.mjs',
 'common/formats/th09-replay.d.mts',
 'ports/th128/site/runtime/native-score-file.mjs',
 'ports/th128/site/runtime/title-records.mjs',
 'ports/th143/web/archive.mjs',
 'ports/th143/web/launcher-statistics.mjs',
 'ports/th143/web/original-code.mjs',
 'ports/th143/web/replay-codec.mjs',
 'ports/th143/web/score-codec.mjs',
 'ports/th143/web/stage-data.mjs',
 'ports/th143/web/story-data.mjs',
];
export async function copyAuthorUiInputs(repo,out){for(const file of inputs){
 let bytes;try{bytes=await readFile(join(repo,file));}catch(err){if(err.code!=='ENOENT')throw err;bytes=execFileSync('git',['-C',repo,'show','HEAD:'+file],{windowsHide:true,env:{...process.env,GIT_NO_LAZY_FETCH:'1'}});}
 const dest=join(out,file);await mkdir(dirname(dest),{recursive:true});await writeFile(dest,bytes,{flag:'wx'});
}}
