import assert from 'node:assert/strict';
import {launchBrowser} from '../../../tools/browser/launch.mjs';
import {standalone} from '../../runtime/th04/standalone.mjs';

// The complete room module owns pacing and wait telemetry. Only the emulator's
// permission to predict is fixed, as if all clients are in active gameplay.
const browser=await launchBrowser();
try{
  const page=await browser.newPage();
  await standalone(page,'lan.html',{'netplay/room.js':`
    globalThis.roomProbe=async (players,lead,rollbackEnabled)=>{
      runtime={canPredict:()=>true};
      state={slots:{}};
      queue=new RollbackQueue(0,players,{directionPrediction:2,predictionLead:lead,rollbackEnabled,coreModule:await loadRollbackCore()});
      if(rollbackEnabled)queue.arm(0);
      return {queue,nextInputs,stallReport,startWait(){waitingSince=performance.now()-100;}};
    };`});
  for(const players of [2,3]){
    for(const lead of [3,6]){
      const result=await page.evaluate(async ({players,lead})=>{
        await import('./netplay/room.js');
        const {queue:q,nextInputs:next,stallReport,startWait}=await roomProbe(players,lead,true);
        try{
          for(let i=0;i<2+lead;i++){q.capture(8);q.commit(next());}
          q.capture(4);
          const blocked=next()===null;
          const frontier=q.frame;
          for(let seat=1;seat<players;seat++)q.receive(2,8,seat);
          const dirty=q.dirty;
          q.rewind(dirty);
          while(q.frame<frontier)q.commit(next());
          const restored=q.frame;
          for(let at=3;at<=frontier;at++){
            for(let seat=1;seat<players;seat++)q.receive(at,8,seat);
          }
          if(q.dirty!==null){
            q.rewind(q.dirty);
            while(q.frame<frontier)q.commit(next());
          }
          const before=stallReport().waits;
          startWait();
          const authoritative=next();
          const report=stallReport();
          return {blocked,dirty,restored,authoritative,waits:report.waits-before,detail:report.waitDetail};
        }finally{q.core.close();}
      },{players,lead});
      assert.deepEqual(result,{blocked:true,dirty:2,restored:2+lead,
        authoritative:[4,...Array(players-1).fill(8)],waits:1,detail:''});
    }
    const committed=await page.evaluate(async players=>{
      const {queue:q,nextInputs:next}=await roomProbe(players,0,false);
      try{
        for(let i=0;i<30;i++){
          q.capture(32);
          for(let seat=1;seat<players;seat++)q.receive(i+2,32,seat);
          q.commit(next());
        }
        return q.frame;
      }finally{q.core.close();}
    },players);
    assert.equal(committed,30);
    console.log('PASS th04',players,'seats | lead, repair, authoritative recovery, wait telemetry, lockstep');
  }
}finally{await browser.close();}
