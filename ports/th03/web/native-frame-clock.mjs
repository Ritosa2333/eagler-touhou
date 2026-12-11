export const TH03_TICK_MS=1000*9328/526315;

// Run the native tick just before painting, so a gamepad sample or key press
// need not cross a separate timer-to-animation-frame boundary.
export function nativeFrameClock(tick,started=performance.now()){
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
