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
