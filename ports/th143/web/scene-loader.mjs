import {parseEcl,packStage,loadStageData} from './stage-data.mjs';
import {storyFile,parseStory,packStory,installStory} from './story-data.mjs';

// Original EXE 004c4a30. ECL imports determine each scene's enemy ANM banks.
export const sceneCounts=Object.freeze([6,6,7,7,8,8,8,7,8,10]);
export function sceneIdentity(day,scene){
 if(!Number.isInteger(day)||!Number.isInteger(scene)||day<0||day>=sceneCounts.length||scene<0||scene>=sceneCounts[day])throw Error('无效的原版场景');
 const d=String(day+1).padStart(2,'0'),s=String(scene+1).padStart(2,'0');
 return {day,scene,key:`${d}-${s}`,ecl:`ec_${d}${s}.ecl`,std:`day${d}.std`,dayAnm:`day${d}.anm`,sceneAnm:`scene${d}.anm`};
}
export async function readScene(read,day,scene,options={}){
 const identity=sceneIdentity(day,scene),records=await Promise.all([identity.ecl,'default.ecl',identity.std,'pl00a.sht'].map(read));
 const parsed=parseEcl(records[0]);
 if(parsed.animations.length>3)throw Error(`${identity.ecl}: 未支持的 ANM 导入槽位`);
 if(parsed.includes.some(name=>name!=='default.ecl'))throw Error(`${identity.ecl}: 未支持的 ECL 导入 ${parsed.includes.join(', ')}`);
 const banks=[{slot:7,name:identity.dayAnm},{slot:14,name:identity.sceneAnm},...parsed.animations.map((name,k)=>({slot:[11,12,15][k],name}))];
 const file=options.story&&scene===0?storyFile(day):null,story=file?parseStory(await read(file),day):null;
 return {...identity,banks,bytes:packStage(...records,day,scene),storyBytes:story?packStory(story):null,storyKeys:story?[129999,...story.descriptors.map(d=>d.key),...Array.from({length:16},(_,i)=>72001+i)]:[]};
}
export function installScene(runtime,scene){loadStageData(runtime,scene.bytes);installStory(runtime,scene.storyBytes);}
