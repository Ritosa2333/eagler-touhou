// 多人录像回放的背景音乐唯一性：覆盖「菜单曲尚未播放就点录像」和「菜单曲已在播放再点录像」两种时序，
// 以及回退定位与定位到结尾，任何采样点都不允许同时存在两首在响的 BGM。
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {browserRuntime} from './support/browser-runtime.mjs';

const args=Object.fromEntries(process.argv.slice(2).map(argument=>{const i=argument.indexOf('=');return [argument.slice(2,i),argument.slice(i+1)];}));
const output=resolve(args.output||'ports/thkkd-mp/build/replay-audio');mkdirSync(output,{recursive:true});
const report={schema:'thkkd/multiplayer-replay-audio/2',scope:'多人录像回放的背景音乐唯一性（两种进入时序）',runtime:JSON.parse(readFileSync('ports/thkkd-mp/runtime/manifest.json','utf8')),rows:[]};
const host=await browserRuntime({protocolTimeout:120000});
try{
  const page=await host.newPage();
  const rows=await page.evaluate(async()=>{
    const r=__thkkdRuntime,c=r.core,p=r.platform,s=r.simulation;
    const playing=()=>p.musicState().filter(row=>row.playing).map(row=>row.source);
    const objects=()=>[...p.bgmObjects].filter(sound=>sound.playing).map(sound=>sound.source||'');
    const sample=tag=>({tag,playing:playing(),objects:objects(),track:c._thkkd_word(0xa78e28)>>>0});
    const run=async waitFrames=>{
      p.music=true;
      await r.command({command:'configure',music:'ogg',options:{}});
      if(c._thkkd_start()<0)throw Error(c.UTF8ToString(c._thkkd_error()));
      for(let i=0;i<waitFrames;i++)c._thkkd_step();
      const before=sample(`before-${waitFrames}`);
      const {MultiplayerPlayback,MultiplayerRecording}=await import('./multiplayer-replay.mjs');
      s.start({count:2,host:0,difficulty:1,seed:13579,selections:[0,4]});
      const recording=new MultiplayerRecording(s);
      for(let frame=0;frame<120;frame++)s.step([0,0]);
      const bytes=await recording.encode('stopped');
      c._thkkd_stop();p.effects.dispose();p.stopAllMusic();
      const playback=new MultiplayerPlayback(s);
      await playback.open(bytes);
      const opened=sample(`opened-${waitFrames}`);
      playback.step();
      const stepped=sample(`stepped-${waitFrames}`);
      for(let frame=0;frame<90;frame++)playback.step();
      const stage=sample(`stage-${waitFrames}`);
      await playback.seek(0);
      for(let frame=0;frame<5;frame++)playback.step();
      const rewound=sample(`rewound-${waitFrames}`);
      await playback.seek(playback.record.count);
      const ended=sample(`ended-${waitFrames}`);
      return {waitFrames,before,opened,stepped,stage,rewound,ended,total:playback.record.count};
    };
    return [await run(0),await run(60)];
  });
  for(const row of rows){
    const samples=[row.opened,row.stepped,row.stage,row.rewound,row.ended];
    for(const state of samples){
      assert.ok(state.playing.length<=1,`${state.tag} 同时有多首 BGM 在响：${state.playing.join(',')}`);
      assert.ok(state.objects.length<=1,`${state.tag} 有多个 BGM 对象处于播放状态：${state.objects.join(',')}`);
    }
    assert.ok(!row.opened.playing.includes('bgm/bgm00.mp3'),`${row.waitFrames} 帧后打开录像仍在播放菜单曲`);
    assert.ok(!row.stepped.playing.includes('bgm/bgm00.mp3'),`${row.waitFrames} 帧后首帧仍在播放菜单曲`);
    assert.equal(row.stage.playing.length,1,`${row.waitFrames} 帧后关卡曲未开始`);
    assert.ok(row.stage.playing[0].startsWith('bgm/'),`关卡曲路径无效：${row.stage.playing[0]}`);
    assert.equal(row.rewound.playing.length,1,`回退定位后音乐数量不是一首`);
    assert.equal(row.ended.playing.length,1,`定位到结尾后音乐数量不是一首`);
    report.rows.push(row);
  }
  assert.deepEqual(host.errors,[]);
  report.result='passed';
  console.log(JSON.stringify({result:report.result,rows:rows.map(row=>({waitFrames:row.waitFrames,before:row.before.playing,opened:row.opened.playing,stage:row.stage.playing,rewound:row.rewound.playing,ended:row.ended.playing}))}));
}catch(error){
  report.result='failed';report.error=String(error.stack||error);process.exitCode=1;console.error(error);
}
finally{report.errors=host.errors;writeFileSync(resolve(output,'result.json'),JSON.stringify(report,null,2)+'\n');await host.close();}
