import {test} from 'node:test';
import assert from 'node:assert/strict';
import {targets} from '../../../tools/ports/inputs.mjs';

for (const {directory,variant} of targets({game:'th05',variant:process.env.EAGLER_PORT_CHECK_VARIANT})) {
 const {FrameClock,PresentationClock}=await import('../../../'+directory+'/web/clock.mjs');

 if(variant==='normal')test(`th05/${variant} ordinary play retires missed frames and preserves the next deadline`,()=>{
  for(const fps of [26,56,60]){
   const clock=new FrameClock(),period=1000/fps;
   function wake(ms){
    clock.add(ms);
    let steps=0;
    while(clock.consume(1/fps))steps++;
    return steps;
   }
   const next=(Math.floor(100/period)+2)*period;
   assert.deepEqual([0,100,100,100+period,next-2,next].map(wake),[0,1,0,1,0,1]);
  }
 });

 test(`th05/${variant} TH05 cadence, fresh-frame delivery, jitter and accelerated cap`,()=>{
  for(const fps of [26,56,60,120])for(const hz of [60,75,90,120,144,165,240]){
   const logic=new FrameClock(),limited=new PresentationClock(),free=new PresentationClock();let ticks=0,presented=0,unlimited=0;logic.add(0);
   for(let n=1;n<=hz*10;n++){const now=n*1000/hz;logic.add(now,fps>60);while(logic.consume(1/fps))ticks++;if(limited.present(now,true))presented++;if(free.present(now,false))unlimited++;}
   assert.equal(ticks,fps*10,`TH05 ${fps} fps logic on ${hz} Hz`);assert.ok(presented>=599&&presented<=601,`TH05 60 fps presentation on ${hz} Hz: ${presented}`);assert.equal(unlimited,hz*10);
  }
  const clock=new FrameClock();clock.add(0);clock.add(30000);let steps=0;while(clock.consume(1/56))steps++;assert.equal(steps,variant==='normal'?1:3);clock.reset();assert.equal(clock.consume(1/56),false);
  for(const fps of [26,56,60])for(const hz of [60,75,90,120,144,165,240])for(const jitter of [0,1]){
   const logic=new FrameClock(),screen=new PresentationClock();let generated=0,visible=0;logic.add(0);
   for(let n=1;n<=hz*30;n++){const time=n*1000/hz+(jitter?Math.sin(n*1.37)*.35:0);logic.add(time);let steps=0;while(logic.consume(1/fps)){generated++;steps++;}if(screen.fresh(time,true,steps,1/fps))visible++;}
   assert.equal(visible,generated,`${fps} fps fresh frames on ${hz} Hz (jitter ${jitter})`);
   assert.ok(Math.abs(visible-fps*30)<=1);
  }
  for(const hz of [75,90,120,144]){
   const logic=new FrameClock(),screen=new PresentationClock();let visible=0;logic.add(0);
   for(let n=1;n<=hz*30;n++){const time=n*1000/hz;logic.add(time,true);let steps=0;while(logic.consume(1/120))steps++;if(screen.fresh(time,true,steps,1/120))visible++;}
   assert.ok(Math.abs(visible-60*30)<=1,'accelerated game retains 60 Hz cap');
  }
 });

 if(variant==='multiplayer')test(`th05/${variant} fresh world delivery, waits, corrections and paused input`,()=>{
  for(const hz of [60,75,90,120,144]){
   const logic=new FrameClock(),screen=new PresentationClock();logic.add(0);let revision=0,draws=0;
   screen.world(0,revision,false,false);
   for(let n=1;n<=hz*10;n++){const time=n*1000/hz;logic.add(time);while(logic.consume(1/56))revision++;if(screen.world(time,revision,false,false))draws++;}
   assert.equal(draws,revision,`MP ${hz} Hz must present every fresh game frame once`);
   for(let n=0;n<100;n++)assert.equal(screen.world(11000+n,revision,false,false),false,'Network wait must reuse the last image');
   assert.equal(screen.world(12000,++revision,false,true),false,'Intermediate recovery must stay hidden');
   assert.equal(screen.world(12001,revision,false,false),true,'A corrected endpoint at the same logical frame must be visible');
   assert.equal(screen.world(13000,revision,true,false),true,'Pause UI must poll even without confirmed input');
  }
 });
}
