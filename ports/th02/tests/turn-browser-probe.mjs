import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';

export function installTurnProbe(page){
  return page.evaluateOnNewDocument(()=>{
    if(window===window.top)return;
    const put=OffscreenCanvasRenderingContext2D.prototype.putImageData;
    OffscreenCanvasRenderingContext2D.prototype.putImageData=function(data,...args){
      if(data.width===640&&data.height===400&&window.turnPaints){
        const now=performance.now(),{frame,confirmed,waits}=window.__th02PeerTransport.timing();
        window.turnPaints.push({now,frame});
        if(confirmed!==window.turnSteps.at(-1)?.confirmed)window.turnSteps.push({now,confirmed,waits});
      }
      return put.call(this,data,...args);
    };
  });
}

export async function measureTurn(frames,seconds){
  async function capture(frame){
    const snapshot=await frame.evaluate(async()=>{
      const status=window.__th02PeerTransport;
      if(status.failed)throw Error(status.error);
      const links=await Promise.all([...status.peers.values()].map(async peer=>{
        const stats=await peer.pc.getStats();
        const transport=[...stats.values()].find(row=>row.type==='transport'&&row.selectedCandidatePairId);
        const pair=stats.get(transport?.selectedCandidatePairId);
        const local=stats.get(pair?.localCandidateId),remote=stats.get(pair?.remoteCandidateId);
        const fast=[...stats.values()].find(row=>row.type==='data-channel'&&row.label==='th02-inputs-fast');
        return {seat:peer.id,policy:peer.pc.getConfiguration().iceTransportPolicy,
          candidates:[local?.candidateType,remote?.candidateType],relayProtocol:local?.relayProtocol,
          rtt:pair?.currentRoundTripTime*1000,pairId:pair?.id,fast:fast?.messagesReceived,
          stats:peer.channel.transportStats};
      }));
      return {now:performance.now(),...status.timing(),links,
        delay:window.__eaglerNetplayInputDelayFrames,route:window.__eaglerNetplayTransport};
    });
    assert.equal(snapshot.route,'rtc');
    assert.equal(snapshot.links.length,frames.length-1);
    for(const link of snapshot.links){
      assert.deepEqual(link.candidates,['relay','relay'],JSON.stringify(link));
      assert.equal(link.relayProtocol,'udp');
    }
    return snapshot;
  }
  const traces=await Promise.all(frames.map(async frame=>{
    await frame.evaluate(()=>{window.turnPaints=[];window.turnSteps=[];});
    return [await capture(frame)];
  }));
  const host=frames[0];
  await host.focus('#game canvas');
  for(let i=0;i<seconds;++i){
    if(i%4===0)await host.page().keyboard.press(i%8===0?'ArrowLeft':'ArrowRight',{delay:130});
    await sleep(i%4===0?870:1000);
    await Promise.all(frames.map(async(frame,seat)=>{
      const snapshot=await capture(frame);
      assert.deepEqual(snapshot.links.map(l=>l.pairId),traces[seat][0].links.map(l=>l.pairId),'ICE path changed during sample');
      traces[seat].push(snapshot);
    }));
  }
  const percentile=(values,q)=>[...values].sort((a,b)=>a-b)[Math.floor((values.length-1)*q)];
  return Promise.all(frames.map(async(frame,seat)=>{
    const samples=traces[seat],first=samples[0],last=samples.at(-1);
    const {paints,steps}=await frame.evaluate(()=>({paints:turnPaints,steps:turnSteps}));
    const fast=last.links.map((link,i)=>link.fast-first.links[i].fast);
    assert(fast.every(n=>n>0),'Fast input lane did not deliver messages on every path');
    assert(paints.length>2,'No gameplay paints');
    assert(last.checkedFrame>first.checkedFrame&&last.confirmed-last.checkedFrame<240,'Native checkpoints did not keep up');
    const gaps=paints.slice(1).map((p,i)=>p.now-paints[i].now);
    // A paint may repeat a frame, or skip one when the next poll catches up.
    const visible=paints.filter((p,i)=>!i||p.frame!==paints[i-1].frame);
    const visibleGaps=visible.slice(1).map((p,i)=>p.now-visible[i].now);
    const stepGaps=steps.slice(1).map((s,i)=>s.now-steps[i].now);
    const networkStall100=stepGaps.filter((gap,i)=>gap>=100&&steps[i+1].waits>steps[i].waits).length;
    const fps=samples.slice(1).map((s,i)=>(s.confirmed-samples[i].confirmed)*1000/(s.now-samples[i].now));
    const links=samples.flatMap(s=>s.links),rtt=links.map(link=>link.rtt).filter(Number.isFinite);
    return {seat,seconds:(last.now-first.now)/1000,route:first.links[0].candidates.join('/'),policy:first.links[0].policy,
      inputDelayFrames:first.delay,confirmed:last.confirmed-first.confirmed,
      checkedFrame:last.checkedFrame,
      playoutLead:last.playoutLead,waits:last.waits-first.waits,catchups:last.catchups-first.catchups,
      leadRange:[Math.min(...samples.map(s=>s.playoutLead)),Math.max(...samples.map(s=>s.playoutLead))],
      fps:(last.confirmed-first.confirmed)*1000/(last.now-first.now),minSecondFps:Math.min(...fps),
      iceRttMs:rtt.length?[Math.min(...rtt),percentile(rtt,.5),Math.max(...rtt)]:[],
      visibleFps:(visible.length-1)*1000/(paints.at(-1).now-paints[0].now),
      skippedFrames:paints.at(-1).frame-paints[0].frame-visibleGaps.length,
      maxVisibleGap:Math.max(...visibleGaps),
      paintGapP95:percentile(gaps,.95),paintGapP99:percentile(gaps,.99),maxPaintGap:Math.max(...gaps),
      gap50:gaps.filter(x=>x>=50).length,gap100:gaps.filter(x=>x>=100).length,
      stepGapP99:percentile(stepGaps,.99),maxStepGap:Math.max(...stepGaps),
      stepGap50:stepGaps.filter(x=>x>=50).length,stepGap100:stepGaps.filter(x=>x>=100).length,
      networkStall100,
      reliableRepairs:last.links.reduce((n,l,i)=>n+l.stats.reliableRepairs-first.links[i].stats.reliableRepairs,0),
      pendingPeak:Math.max(...links.map(l=>l.stats.pending)),fastReceived:fast.reduce((a,b)=>a+b)};
  }));
}
