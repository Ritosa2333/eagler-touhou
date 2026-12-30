import {ordinaryFrame} from './ordinary-frame.mjs';

export const TH03_TICK_MS=1000*9328/526315;

// The background timer and the next paint share the same elapsed time.
export function nativeFrameClock(tick,started=performance.now()){
  let last=started,remainder=0;
  return now=>{
    if(now<=last)return;
    const due=ordinaryFrame(remainder+(now-last),TH03_TICK_MS);
    last=now;
    remainder=due.remainder;
    if(due.steps)tick();
  };
}

// Non-predictive rooms can submit a second tick before painting when both
// peers have supplied input for the first.
export function nativeRoomFrameClock(tick,started=performance.now()){
  let next=started+TH03_TICK_MS;
  return now=>{
    if(now<next)return;
    const steps=Math.min(2,1+Math.floor((now-next)/TH03_TICK_MS));
    next+=steps*TH03_TICK_MS;
    if(next<=now)next=now+TH03_TICK_MS;
    for(let i=0;i<steps;i++)tick();
  };
}

// A live battle shows at most one new game tick per paint. Repay a missed
// tick on a later refresh rather than stepping over an unseen game frame.
export function nativePresentationClock(tick,started=performance.now()){
  let next=started+TH03_TICK_MS;
  return now=>{
    if(now<next)return;
    next=Math.max(next,now-3*TH03_TICK_MS);
    if(tick()!==false)next+=TH03_TICK_MS;
  };
}
