import {ordinaryFrame} from './ordinary-frame.mjs';

export class FrameClock {
 constructor(){this.reset();}
 reset(){this.last=null;this.credit=0;this.steps=0;this.batch=false;}
 // Discard accelerated work but keep this callback's time and completed ticks.
 endBatch(){this.credit=0;this.batch=false;}
 add(time,batch=false){
  const gap=this.last===null?0:Math.max(0,(time-this.last)/1000);
  if(this.batch&&!batch)this.endBatch();
  this.last=time;this.steps=0;this.batch=batch;
  this.credit=batch?Math.min(.07,this.credit+gap):this.credit+gap;
  return gap*1000;
 }
 due(period){return this.steps<(this.batch?4:1)&&this.credit+Math.min(.001,period/10)+1e-9>=period;}
 consume(period){
  if(!Number.isFinite(period)||period<=0)throw Error('Invalid TH05 frame period');
  if(this.batch){
   if(!this.due(period))return false;
   this.credit-=period;
  }else{
   if(this.steps)return false;
   const interval=period*1000;
   const {steps,remainder}=ordinaryFrame(this.credit*1000,interval,Math.min(1,interval/10));
   if(!steps)return false;
   this.credit=remainder/1000;
  }
  this.steps++;
  return true;
 }
}
export class PresentationClock {
 constructor(){this.next=-Infinity;}
 reset(){this.next=-Infinity;}
 present(time,limit){if(!Number.isFinite(this.next))this.next=time;if(limit&&time+.001<this.next)return false;this.next=limit?Math.max(this.next+1000/60,time-100):time+1000/60;return true;}
 // A <=60 Hz game already limits its fresh frames. A second 60 Hz gate can
 // overwrite unseen frames on 75/90 Hz displays even when simulation is on time.
 fresh(time,limit,steps,period){return steps>0&&this.present(time,limit&&period<1/60-1e-9);}
}
