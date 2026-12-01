import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {browserRuntime} from './support/browser-runtime.mjs';
const analog=process.argv.includes('--analog'),output=resolve(process.argv.find(value=>value.startsWith('--output='))?.slice(9)||'ports/thkkd-mp/build/multiplayer-presentation');mkdirSync(output,{recursive:true});
const host=await browserRuntime(),page=await host.newPage(),report={category:'T09/T15',analog,scope:'两三人模拟60至360Hz呈现、开关插帧和额外呈现只读',runtime:JSON.parse(readFileSync('ports/thkkd-mp/runtime/manifest.json','utf8')),rows:[]};
try{
  for(const count of [2,3]){
    let baseline;
    for(const limit of [true,false])for(const hz of [60,90,120,144,240,360]){
      const row=await page.evaluate(async({count,limit,hz,analog})=>{
        const r=__thkkdRuntime,s=r.simulation,renderer=r.platform.renderer,{PresentationClock}=await import('./presentation-clock.mjs'),clock=new PresentationClock();
        s.start({count,host:0,difficulty:1,seed:12345,selections:[0,4,8]});renderer.setSmoothing(!limit);let presented=0,time=0;
        for(let frame=0;frame<120;frame++){
          s.step(analog?[{buttons:16,mode:1,x:.2,y:-.1},{buttons:16,mode:frame===0?4:3,x:frame===0?32:0,y:frame===0?-16:0},...(count===3?[16]:[])]:[frame<12?17:16,frame<12?18:16,...(count===3?[frame<12?20:16]:[])]);
          const before=await s.digest(),commands=JSON.stringify(renderer.commands),end=(frame+1)*1000/60;
          while(time<end-1e-6){if(clock.due(time,limit)){renderer.present(limit?0:(time-frame*1000/60)/(1000/60));presented++;}time+=1000/hz;}
          if(await s.digest()!==before||JSON.stringify(renderer.commands)!==commands)throw Error('额外呈现修改了游戏状态或绘图快照');
          if(frame%30===0)await new Promise(resolve=>setTimeout(resolve,0));
        }
        const identities=renderer.commands.map(command=>command.identity).filter(Boolean);
        return {count,limit,hz,presented,frames:s.frame,digest:await s.digest(),seats:Array.from({length:count},(_,i)=>identities.some(id=>id.startsWith(`${(i+1)*1000000+100000}:`))),readOnly:true};
      },{count,limit,hz,analog});
      baseline??=row.digest;assert.equal(row.digest,baseline);assert.equal(row.frames,120);assert.ok(row.seats.every(Boolean));assert.ok(Math.abs(row.presented-(limit?120:hz*2))<=1,JSON.stringify(row));report.rows.push({...row,result:'passed'});console.log(JSON.stringify(row));
    }
    await page.screenshot({path:resolve(output,`${count}-players.png`)});
  }
  assert.deepEqual(host.errors,[]);report.result='passed';
}catch(error){report.result='failed';report.error=String(error.stack||error);console.error(error);process.exitCode=1;}
finally{report.errors=host.errors;writeFileSync(resolve(output,'result.json'),JSON.stringify(report,null,2)+'\n');await host.close();}
