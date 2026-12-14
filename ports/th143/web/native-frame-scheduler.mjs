// 0046efe0: the clock/deadline are double seconds, DAT_004c9db8 = 1 / 60.
// Missed deadlines advance the clock only; they do not repeat 00401540.
// This nonblocking gate adapts that loop to RAF. It does not emulate the
// original default mode's Direct3D raster wait / Present blocking.
export const NATIVE_FRAME_SECONDS=1/60;
export const FRAME_UPDATE=1;
export const FRAME_DRAW=2;

function seconds(timestampMs){
 if(!Number.isFinite(timestampMs)||timestampMs<0)throw new RangeError('A finite, nonnegative RAF timestamp is required');
 return timestampMs/1000;
}

export class NativeFrameScheduler {
 constructor(frameSkip=0){
  this.setFrameSkip(frameSkip);
  this.reset();
 }
 setFrameSkip(frameSkip){
  // 00444446 accepts cfg + 0x20 / DAT_004e49c4 values 0, 1, 2.
  if(!Number.isInteger(frameSkip)||frameSkip<0||frameSkip>2)throw new RangeError('Native frame skip must be 0, 1 or 2');
  this.frameSkip=frameSkip;
 }
 reset(timestampMs){
  this.deadlineSeconds=null;
  this.previousSeconds=null;
  this.updatesSinceDraw=0;
  if(timestampMs!==undefined)this.rebase(timestampMs);
 }
 // Browser-only suspension (asynchronous resource loading / hidden document).
 // No logical tick elapses; retain the original draw counter across the pause.
 rebase(timestampMs){
  this.deadlineSeconds=this.previousSeconds=seconds(timestampMs);
 }
 poll(timestampMs){
  const now=seconds(timestampMs);
  if(this.previousSeconds===null){
   this.deadlineSeconds=this.previousSeconds=now;
   return 0;
  }
  // 0046eff8: a backwards clock sets the deadline to now. Equality below then
  // suppresses that update, rather than generating negative time or catch-up.
  if(now<this.previousSeconds)this.deadlineSeconds=now;
  this.previousSeconds=now;
  if(!(this.deadlineSeconds<now))return 0;
  do{
   const next=this.deadlineSeconds+NATIVE_FRAME_SECONDS;
   if(next===this.deadlineSeconds)throw new RangeError('RAF clock exceeds double-precision frame resolution');
   this.deadlineSeconds=next;
  }while(this.deadlineSeconds<now);
  // 0046f0ed..0046f169: count accepted logical updates, not RAF callbacks or
  // discarded wall-clock intervals; draw once per frameSkip + 1 updates.
  if(++this.updatesSinceDraw>=this.frameSkip+1){
   this.updatesSinceDraw=0;
   return FRAME_UPDATE|FRAME_DRAW;
  }
  return FRAME_UPDATE;
 }
}
