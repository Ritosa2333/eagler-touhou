import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {browserRuntime} from './support/browser-runtime.mjs';
const output=resolve(process.argv.find(value=>value.startsWith('--output='))?.slice(9)||'ports/thkkd-mp/build/multiplayer-hud');mkdirSync(output,{recursive:true});
const host=await browserRuntime(),page=await host.newPage(),report={category:'T09',scope:'原版素材、独立库存与 Power、共享得分擦弹、两三人最大库存布局和额外呈现只读',runtime:JSON.parse(readFileSync('ports/thkkd-mp/runtime/manifest.json','utf8')),rows:[]};
try{
  for(const count of [2,3])for(const fixture of [false,true]){
    const row=await page.evaluate(async({count,fixture})=>{
      const r=__thkkdRuntime,s=r.simulation,p=r.platform,renderer=p.renderer,source=p.multiplayerView;
      s.start({count,host:0,difficulty:1,seed:12345,selections:[0,4,8]});
      for(let frame=0;frame<120;frame++)s.step([16,16,...(count===3?[16]:[])]);
      const view=source(),native=p.drawMultiplayer;let observed;
      if(fixture)view.seats.forEach((seat,i)=>Object.assign(seat,{lives:[8,0,4][i],bombs:[0,8,3][i],power:[37,215,400][i],ghost:i===1}));
      p.multiplayerView=()=>view;
      p.drawMultiplayer=function(value){
        const before=JSON.stringify(renderer.current),at=renderer.current.length;native.call(this,value);
        if(JSON.stringify(renderer.current.slice(0,at))!==before)throw Error('原生绘制命令被改写');
        observed=renderer.current.slice(at);
      };
      try{s.step([16,16,...(count===3?[16]:[])]);}finally{p.drawMultiplayer=native;p.multiplayerView=source;}
      const before=await s.digest(),commands=JSON.stringify(renderer.commands);
      renderer.present(.5);renderer.present(0);
      if(await s.digest()!==before||JSON.stringify(renderer.commands)!==commands)throw Error('HUD 呈现修改了游戏状态');
      const graph=name=>p.asset(`dat/img/board/${name}.png`).graph;
      const life=graph('starLife'),bomb=graph('starBomb');
      const groups=view.seats.map((seat,i)=>{
        const base=88+i*(count===3?112:150),same=(command,graph,y)=>command.texture.texture===graph.texture&&command.points[1]===y;
        const lives=observed.filter(command=>same(command,life,base+18)),bombs=observed.filter(command=>same(command,bomb,base+50));
        if(lives.length!==Math.max(0,seat.lives)||bombs.length!==seat.bombs)throw Error('星星未按席位库存绘制');
        for(const command of [...lives,...bombs])if(command.points[2]>640||command.points[4]-command.points[0]!==16||command.points[7]-command.points[1]!==16)throw Error('星星越界或尺寸改变');
        const number=(text,x,y)=>observed.some(command=>command.texture.text===text&&command.points[0]===x-command.texture.padding&&command.points[1]===y-command.texture.padding);
        if(!number(`${Math.floor(seat.power/100)}.`,520,base+77)||!number(String(seat.power%100).padStart(2,'0'),542,base+80))throw Error('席位 Power 显示错误');
        return {seat:i+1,lives:lives.length,bombs:bombs.length,power:seat.power,base,originalStars:true};
      });
      for(const label of ['Player','Spell','Power'])if(observed.filter(command=>command.texture.text===label).length!==count)throw Error('原版标签未逐席位显示');
      if(observed.some(command=>['Player','Spell','Power','Graze'].includes(command.texture.text)&&command.points[2]>514))throw Error('标签侵入库存或数值区域');
      if(!observed.some(command=>command.texture===p.hudBackground))throw Error('未使用连续背景');
      const texts=observed.map(command=>command.texture.text).filter(Boolean);
      if(texts.some(text=>/氧|氢|残机|Bomb|合作|团队|幽灵/.test(text)))throw Error('HUD 加入了额外说明文案');
      const nativeRight=renderer.commands.filter(command=>command.points[0]>=416&&command.points[1]<86&&command.texture.text).map(command=>command.texture.text);
      return {count,fixture,groups,nativeRight,sharedGraze:view.graze,texts,readOnly:true,originalLabels:true,originalTitleRemoved:true};
    },{count,fixture});
    assert.ok(row.nativeRight.includes('NORMAL'));report.rows.push({...row,result:'passed'});
    await page.screenshot({path:resolve(output,`${count}p-${fixture?'inventory-boundary':'live'}.png`)});
  }
  assert.deepEqual(host.errors,[]);report.result='passed';console.log(JSON.stringify({result:report.result,rows:report.rows.length}));
}catch(error){report.result='failed';report.error=String(error.stack||error);console.error(error);process.exitCode=1;}
finally{report.errors=host.errors;writeFileSync(resolve(output,'result.json'),JSON.stringify(report,null,2)+'\n');await host.close();}
