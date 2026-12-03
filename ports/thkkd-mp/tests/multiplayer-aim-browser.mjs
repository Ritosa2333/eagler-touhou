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
    const aimLock=(mode,policy,x,y)=>{
      const pointer=c._thkkd_test_mp_aim_lock_scope(mode,policy,x,y);if(!pointer)throw Error('自机共目标锁夹具不可用');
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
    c._thkkd_test_mp_player(0,2,3,100,0,0,192,240);
    c._thkkd_test_mp_player(1,2,3,100,0,0,120,110);
    c._thkkd_test_mp_player(2,2,3,100,0,0,350,410);
    const three=aim(1,0,0),threeNearestCenter=aim(0,192,224),threeMinY=aim(2,0,0),threeFurthestCenter=aim(3,192,224);
    c._thkkd_test_mp_ghost(1);
    const ghostMinY=aim(2,0,0);
    // 验证预告锁：锁定 2P(350,410) 后即使 1P(50,50) 变成最远，发弹消费仍锁定 2P；若锁定位成幽灵则退回当前最远。
    s.start({count:3,host:0,difficulty:1,seed:7,selections:[0,3,6]});
    c._thkkd_test_mp_player(0,2,3,100,0,0,192,240);
    c._thkkd_test_mp_player(1,2,3,100,0,0,190,230);
    c._thkkd_test_mp_player(2,2,3,100,0,0,350,410);
    const lockWarn=aimLock(0,3,192,224);
    c._thkkd_test_mp_player(1,2,3,100,0,0,50,50);
    c._thkkd_test_mp_player(2,2,3,100,0,0,340,400);
    const lockTrack=aimLock(3,3,192,224);
    c._thkkd_test_mp_player(2,2,3,100,0,0,230,230);
    const lockFireKept=aimLock(1,3,192,224);
    const lockWarn2=aimLock(0,3,192,224);
    c._thkkd_test_mp_ghost(1);
    const lockTrackFallback=aimLock(3,3,192,224);
    const lockFireFallback=aimLock(1,3,192,224);
    const effPtr=c._thkkd_test_mp_effect13_draw_xy(340,400);
    const effIdx=effPtr>>>2;
    const effect13Draw={x:c.HEAPF32[effIdx],y:c.HEAPF32[effIdx+1],ok:c.HEAPF32[effIdx+2]};
    return {near,average,far,ghost,ghostAverage,three,threeNearestCenter,threeMinY,threeFurthestCenter,ghostMinY,lockWarn,lockTrack,lockFireKept,lockWarn2,lockTrackFallback,lockFireFallback,effect13Draw};
  });
  const close=(a,b,label)=>{assert.ok(Math.abs(a-b)<1e-6,`${label}: ${a} != ${b}`);};
  close(result.near.inside[0],300,'最近目标X');close(result.near.inside[1],100,'最近目标Y');
  close(result.average.inside[0],200,'平均目标X');close(result.average.inside[1],250,'平均目标Y');
  close(result.far.inside[0],300,'远点最近目标X');close(result.far.inside[1],100,'远点最近目标Y');
  close(result.ghost.inside[0],100,'幽灵排除后目标X');close(result.ghost.inside[1],400,'幽灵排除后目标Y');
  close(result.ghostAverage.inside[0],100,'幽灵排除后平均X');close(result.ghostAverage.inside[1],400,'幽灵排除后平均Y');
  close(result.three.inside[0],662/3,'三人平均X');close(result.three.inside[1],760/3,'三人平均Y');
  close(result.threeNearestCenter.inside[0],192,'离中心最近目标X');close(result.threeNearestCenter.inside[1],240,'离中心最近目标Y');
  close(result.threeMinY.inside[0],120,'最靠上目标X');close(result.threeMinY.inside[1],110,'最靠上目标Y');
  close(result.threeFurthestCenter.inside[0],350,'离中心最远目标X');close(result.threeFurthestCenter.inside[1],410,'离中心最远目标Y');
  close(result.ghostMinY.inside[0],192,'幽灵排除后最靠上X');close(result.ghostMinY.inside[1],240,'幽灵排除后最靠上Y');
  close(result.lockWarn.inside[0],350,'预告锁定最远目标X');close(result.lockWarn.inside[1],410,'预告锁定最远目标Y');
  close(result.lockTrack.inside[0],340,'预告期间持续跟随锁定席位X');close(result.lockTrack.inside[1],400,'预告期间持续跟随锁定席位Y');
  close(result.lockFireKept.inside[0],230,'发弹保留同一锁定玩家X');close(result.lockFireKept.inside[1],230,'发弹保留同一锁定玩家Y');
  close(result.lockWarn2.inside[0],50,'二次预告锁定最远玩家X');close(result.lockWarn2.inside[1],50,'二次预告锁定最远玩家Y');
  close(result.lockTrackFallback.inside[0],230,'预告期间锁定位成幽灵即切至新最远X');close(result.lockTrackFallback.inside[1],230,'预告期间锁定位成幽灵即切至新最远Y');
  close(result.lockFireFallback.inside[0],230,'发弹保留回退席位X');close(result.lockFireFallback.inside[1],230,'发弹保留回退席位Y');
  assert.equal(result.effect13Draw.ok,1,'特效13成功产生绘制圆');
  close(result.effect13Draw.x,372,'特效13多人渲染中心X(非房主192)');
  close(result.effect13Draw.y,416,'特效13多人渲染中心Y(非房主240)');
  for(const key of ['near','average','far','ghost','ghostAverage','three','threeNearestCenter','threeMinY','threeFurthestCenter','ghostMinY','lockWarn','lockTrack','lockFireKept','lockWarn2','lockTrackFallback','lockFireFallback']){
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
