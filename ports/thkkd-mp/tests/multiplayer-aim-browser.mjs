// T21 联机自机目标：验证最近/平均解析、幽灵席位排除，以及临时改写并恢复的完整链路。
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {browserRuntime} from './support/browser-runtime.mjs';

const args=Object.fromEntries(process.argv.slice(2).map(argument=>{const i=argument.indexOf('=');return [argument.slice(2,i),argument.slice(i+1)];}));
const output=resolve(args.output||'ports/thkkd-mp/build/aim-target');mkdirSync(output,{recursive:true});
const report={schema:'thkkd/multiplayer-aim/1',scope:'自机目标的最近/平均选择与临时改写恢复',runtime:JSON.parse(readFileSync('ports/thkkd-mp/runtime/manifest.json','utf8')),rows:[]};
const host=await browserRuntime({probe:true,protocolTimeout:120000});
try{
  const page=await host.newPage();
  const result=await page.evaluate(async()=>{
    const r=__thkkdRuntime,c=r.core,s=r.simulation,buffer=new DataView(new ArrayBuffer(8));
    const aim=(policy,x,y)=>{
      const pointer=c._thkkd_test_mp_aim_scope(policy,x,y);if(!pointer)throw Error('自机目标夹具不可用');
      const at=pointer>>>2,words=c.HEAPU32.subarray(at,at+12);
      const read=index=>{buffer.setUint32(0,words[index*2],true);buffer.setUint32(4,words[index*2+1],true);return buffer.getFloat64(0,true);};
      return {before:[read(0),read(1)],inside:[read(2),read(3)],after:[read(4),read(5)]};
    };
    s.start({count:2,host:0,difficulty:1,seed:7,selections:[0,3,6]});
    c._thkkd_test_mp_player(0,2,3,100,0,0,100,400);
    c._thkkd_test_mp_player(1,2,3,100,0,0,300,100);
    const near=aim(0,300,100),average=aim(1,300,100),far=aim(0,0,0);
    c._thkkd_test_mp_ghost(1);
    const ghost=aim(0,300,100),ghostAverage=aim(1,300,100);
    s.start({count:3,host:0,difficulty:1,seed:7,selections:[0,3,6]});
    c._thkkd_test_mp_player(0,2,3,100,0,0,100,300);
    c._thkkd_test_mp_player(1,2,3,100,0,0,190,400);
    c._thkkd_test_mp_player(2,2,3,100,0,0,300,340);
    const three=aim(1,0,0),threeNearest=aim(0,300,340);
    return {near,average,far,ghost,ghostAverage,three,threeNearest};
  });
  const close=(a,b,label)=>{assert.ok(Math.abs(a-b)<1e-6,`${label}: ${a} != ${b}`);};
  close(result.near.inside[0],300,'最近目标X');close(result.near.inside[1],100,'最近目标Y');
  close(result.average.inside[0],200,'平均目标X');close(result.average.inside[1],250,'平均目标Y');
  close(result.far.inside[0],300,'远点最近目标X');close(result.far.inside[1],100,'远点最近目标Y');
  close(result.ghost.inside[0],100,'幽灵排除后目标X');close(result.ghost.inside[1],400,'幽灵排除后目标Y');
  close(result.ghostAverage.inside[0],100,'幽灵排除后平均X');close(result.ghostAverage.inside[1],400,'幽灵排除后平均Y');
  close(result.three.inside[0],590/3,'三人平均X');close(result.three.inside[1],1040/3,'三人平均Y');
  close(result.threeNearest.inside[0],300,'三人最近目标X');close(result.threeNearest.inside[1],340,'三人最近目标Y');
  for(const key of ['near','average','far','ghost','ghostAverage','three','threeNearest']){
    close(result[key].after[0],result[key].before[0],`${key} 复位X`);
    close(result[key].after[1],result[key].before[1],`${key} 复位Y`);
    report.rows.push({check:key,before:result[key].before,inside:result[key].inside,after:result[key].after});
  }
  assert.deepEqual(host.errors,[]);
  report.result='passed';
  console.log(JSON.stringify({result:report.result,rows:report.rows.length}));
}catch(error){
  report.result='failed';report.error=String(error.stack||error);process.exitCode=1;console.error(error);
}
finally{report.errors=host.errors;writeFileSync(resolve(output,'result.json'),JSON.stringify(report,null,2)+'\n');await host.close();}
