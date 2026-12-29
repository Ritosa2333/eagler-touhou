import {packTouch,unpackTouch,toFrameInput,fromFrameInput} from './touch-input.js';
export const NATIVE_INPUT_AHEAD=24;
export const NATIVE_ROLLBACK_SLOTS=16;
export const timelineOptions=slot=>({players:2,slot,limit:NATIVE_ROLLBACK_SLOTS,
  held:((2047&~(16|128|256))|4096|8192),directions:3,directionFrames:NATIVE_ROLLBACK_SLOTS});
// Bounded rollback scheduler. Snapshot ownership and boundary eligibility are
// supplied by the runtime; no remote-provided bytes are ever restored.
export class NativeRollback {
  constructor({seat,core,send,capture,restore,release=()=>{},step,confirm,canConfirm=()=>true,canSpeculate=()=>true,onCaptureUnavailable=()=>false,onError=()=>{},maxPrediction=6}) {
    if(![0,1].includes(seat)||!Number.isInteger(maxPrediction)||maxPrediction<1||maxPrediction>NATIVE_ROLLBACK_SLOTS)throw Error('Invalid rollback configuration');
    Object.assign(this,{seat,core,send,capture,restore,release,step,confirm,canConfirm,canSpeculate,onCaptureUnavailable,onError,maxPrediction});
    this.frame=0;this.confirmed=0;this.nextLocal=0;this.local=new Map();this.remote=new Map();this.used=new Map();this.snapshots=new Map();this.closed=false;this.rollbacks=0;this.blocked=false;this.stall=undefined;
  }
  enqueue(input) {
    if(this.closed||this.nextLocal-this.confirmed>=NATIVE_INPUT_AHEAD)return false;
    this.validate(input);const frame=this.nextLocal++;
    this.core?.submit(this.seat,frame,toFrameInput(input));this.local.set(frame,input);this.send(JSON.stringify({type:'native-rollback-input',frame,input}));return true;
  }
  submit(input,allowPrediction) {
    if(this.closed)return false;
    this.validate(input);
    if(this.frame-this.confirmed>=this.maxPrediction)return false;
    const frame=this.frame;
    if(!this.local.has(frame)){this.core?.submit(this.seat,frame,toFrameInput(input));this.local.set(frame,input);this.nextLocal=Math.max(this.nextLocal,frame+1);this.send(JSON.stringify({type:'native-rollback-input',frame,input}));}
    if(!this.remote.has(frame)&&!allowPrediction)return false;
    return this.advance(allowPrediction);
  }
  advance(allowPrediction) {
    const frame=this.frame;
    this.stall=undefined;
    if(frame-this.confirmed>=this.maxPrediction){this.stall='prediction-window';return false;}
    if(!this.local.has(frame)){this.stall='local-input';return false;}
    if(!this.remote.has(frame)&&!allowPrediction){this.stall='remote-input';return false;}
    if(this.blocked&&this.confirmed<frame){this.stall='boundary';return false;}
    const decision=this.core?.preparePresent(frame);
    if(this.core&&!decision){this.stall='prediction-window';return false;}
    const remote=decision?fromFrameInput(decision[1-this.seat]):this.remote.has(frame)?this.remote.get(frame):this.predict(frame);
    const predicted=!this.remote.has(frame), speculative=predicted||frame>this.confirmed||!this.canConfirm(frame);
    const pair=decision?decision.map(fromFrameInput):this.seat===0?[this.local.get(frame),remote]:[remote,this.local.get(frame)];
    if(speculative&&!this.canSpeculate(pair,frame)){this.stall='boundary';return false;}
    if(speculative){const snapshot=this.capture();if(snapshot==null){if(frame===this.confirmed&&this.remote.has(frame)&&this.onCaptureUnavailable(frame))return this.advance(false);this.stall='snapshot-boundary';return false;}this.snapshots.set(frame,snapshot);}
    this.used.set(frame,remote);
    if(this.step(pair,frame,speculative)===false){
      if(!speculative)throw Error('Confirmed frame failed');
      const snapshot=this.snapshots.get(frame);this.restore(snapshot,frame);this.release(snapshot);this.snapshots.delete(frame);this.used.delete(frame);this.blocked=true;this.stall='boundary';return false;
    }
    this.core?.commit(frame);this.frame++;this.blocked=false;
    this.flush();return true;
  }
  predict(frame) {
    // Hold continuous controls for bounded prediction. Actual releases rewind
    // incorrect predictions; without received input the prediction limit stops
    // the match from generating indefinite fire. Never repeat one-shot inputs.
    for(let at=frame-1;at>=Math.max(0,frame-NATIVE_ROLLBACK_SLOTS);at--)if(this.remote.has(at)){const input=this.remote.get(at),touch=unpackTouch(input);return packTouch((input&2047)&~(16|128|256),{active:touch.active,unlimited:touch.unlimited});}
    return 0;
  }
  receive(text) {
    if(this.closed)return;
    try{
      const correction=this.acceptInput(JSON.parse(text));
      if(correction!==undefined)this.rewind(correction);
      this.flush();
    }catch(error){this.closed=true;this.onError(error);}
  }
  acceptInput(msg) {
    if(msg.type!=='native-rollback-input'||!this.canReceive(msg.frame))throw Error('Invalid rollback input');
    this.validate(msg.input);
    if(msg.frame<this.confirmed)return;
    if(this.remote.has(msg.frame)&&this.remote.get(msg.frame)!==msg.input)throw Error('Conflicting rollback input');
    this.core?.submit(1-this.seat,msg.frame,toFrameInput(msg.input));
    this.remote.set(msg.frame,msg.input);
    if(this.core)return this.core.dirty??undefined;
    if(msg.frame<this.frame&&this.used.get(msg.frame)!==msg.input)return msg.frame;
  }
  canReceive(frame) {
    // The peer can confirm the inputs we've already published, then fill its
    // own send window even if this simulation is still waiting to catch up.
    return Number.isSafeInteger(frame)&&frame>=0&&frame<this.nextLocal+NATIVE_INPUT_AHEAD;
  }
  beginRewind(frame) {
    const snapshot=this.snapshots.get(frame);if(snapshot==null)throw Error('Rollback snapshot unavailable');
    if(this.core){
      if(this.core.dirty===frame)this.core.rewind(frame);
      else this.core.rewindAuxiliary(frame);
    }
    const end=this.frame;this.restore(snapshot,frame);this.frame=frame;this.rollbacks++;
    for(const [key,saved] of this.snapshots)if(key>=frame){this.release(saved);this.snapshots.delete(key);}
    for(const key of [...this.used.keys()])if(key>=frame)this.used.delete(key);
    return end;
  }
  rewind(frame) {
    const end=this.beginRewind(frame);
    while(this.frame<end){if(!this.advance(true))break;}
  }
  flush() {
    const start=this.confirmed,settled=this.core?.settled??this.frame;
    while(this.confirmed<settled&&this.remote.has(this.confirmed)&&this.canConfirm(this.confirmed)){
      this.confirm?.(this.confirmed);this.local.delete(this.confirmed);this.used.delete(this.confirmed);if(this.snapshots.has(this.confirmed)){this.release(this.snapshots.get(this.confirmed));this.snapshots.delete(this.confirmed);}this.confirmed++;
    }
    if(start!==this.confirmed)this.core?.discard(this.confirmed);
    for(const frame of this.remote.keys())if(frame<this.confirmed-NATIVE_ROLLBACK_SLOTS)this.remote.delete(frame);
  }
  validate(value){if(!Number.isSafeInteger(value)||value<0||value>2**45-1)throw Error('Invalid player input');}
  close(){this.closed=true;this.core?.close();this.core=undefined;this.local.clear();this.remote.clear();this.used.clear();for(const saved of this.snapshots.values())this.release(saved);this.snapshots.clear();}
}
