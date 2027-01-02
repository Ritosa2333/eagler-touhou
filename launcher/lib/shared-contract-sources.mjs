import {existsSync} from 'node:fs';
import {copyFile,mkdir,readFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';

const contracts=['competition','product-catalog','netplay-timing','multiplayer-quick-chat','public-nickname','password-strength','th075-content','th03-content','th04-content','runtime-fonts','th03-story-languages'];
const shared=[...contracts,'th15-chapter-reward','th05-initial-stock','th19-versus-rules','pc98-initial-stock','room-name'];
const root=project=>resolve(project,'../common/contracts');
const formatContract=name=>name.endsWith('-content');
const directoryFor=(project,name)=>formatContract(name)?resolve(project,'../common/formats'):name==='th03-story-languages'?resolve(root(project),'th03'):root(project);
const sourceName=name=>name==='th03-story-languages'?'story-languages':name;

export function sharedContractInputs(project) {
  const directory=root(project);
  if(!existsSync(directory))return [];
  return shared.flatMap(name=>['.mjs','.d.mts'].map(extension=>resolve(directoryFor(project,name),sourceName(name)+extension)));
}

// Preserve the existing flat browser publication URLs. These are build outputs
// copied from the same neutral authority used directly by standalone services.
export async function copySharedContractOutputs(project,assets,{contractsOnly=false}={}) {
  const directory=root(project);
  if(!existsSync(directory))return;
  for(const name of contractsOnly?contracts:shared) {
    const component=contracts.includes(name)?'contracts':'launcher';
    const facade=await readFile(resolve(project,'src',component,name+'.mts'),'utf8');
    const authored=facade.replace(/\/\/[^\n]*/g,'').trim();
    const sourceDirectory=formatContract(name)?'formats':name==='th03-story-languages'?'contracts/th03':'contracts';
    if(authored!==`export * from '../../../common/${sourceDirectory}/${sourceName(name)}.mjs';`)throw Error('Shared contract facade must remain a pure re-export: '+name);
    const target=resolve(assets,component,name+'.mjs');
    await mkdir(dirname(target),{recursive:true});
    await copyFile(resolve(directoryFor(project,name),sourceName(name)+'.mjs'),target);
  }
}
