// 0042bdc0 runs after Present, counts frameSkip+1, and samples FPS once >=1s.
// Only Stage clock>=20 with no loading/pause flag contributes to slowdown.
// 00432440 resets the two run totals; the FPS window survives scene changes.
export class ReplayTiming {
 constructor(){this.windowStart=null;this.counter=0;this.fps=60;this.reset();}
 reset(){this.effective=0;this.nominal=0;this.previousFrame=0;}
 observeFrame(frame){if(frame<this.previousFrame)this.reset();this.previousFrame=frame;}
 // Hidden browser tabs have no native Present equivalent. Rebase only that
 // browser suspension, while ordinary loading/pause keeps the FPS window live.
 suspend(now){this.windowStart=now;this.counter=0;}
 present(now,eligible=false,frameSkip=0){
  if(this.windowStart===null||now<this.windowStart)this.windowStart=now;
  const elapsed=now-this.windowStart;
  if(elapsed>=1000){
   this.fps=Math.fround(this.counter*1000/elapsed);this.windowStart=now;this.counter=0;
   if(eligible){this.nominal+=60;this.effective+=this.fps>57?60:this.fps;}
  }
  this.counter+=frameSkip+1;
 }
 // 00454c00 converts the ratio to float before MULSS/SUBSS. No eligible
 // sample is possible for a sub-second save; keep that browser case finite.
 slowRate(){return this.nominal?Math.fround(100-Math.fround(Math.fround(this.effective/this.nominal)*100)):0;}
}

// Advance complete replay ticks; never multiply simulation DT or recorded input.
export function replaySpeed(mode,screen,ui,held,loading=false){return !loading&&mode===2&&screen===11&&ui===0&&(held&2048)?8:1;}
