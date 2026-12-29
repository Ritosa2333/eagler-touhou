// WebRTC and relay channels carry the same seat rows; the fast WebRTC lane
// can deliver rows out of order.
// No local input is sampled twice while a frame is waiting for a peer.
import {MAX_INPUT,packTouch,unpackTouch} from './touch-input.js';

export const TH02_NATIVE_COOP_PROTOCOL = 'th02-native-coop/4';
export const TH02_COOP_INPUT_MASK = 0x04ff;
export const validCoopInput = value => Number.isSafeInteger(value)&&value>=0&&value<=MAX_INPUT&&
    !(value%4096&~TH02_COOP_INPUT_MASK)&&value===packTouch(value%4096,unpackTouch(value));
const roles = ['host','guest','guest2'];
const integer = (value,min,max) => Number.isSafeInteger(value) && value>=min && value<=max;
const maxAhead = 64;
const hashInterval = 120;
const maxPlayoutLead = 12;
const captureReserve = maxPlayoutLead + 2;
const stablePlayoutFrames = 120;

export function createConfirmedPeerRun({count,seat,delay,identity,transport,world,sample,fail,rollback=null,onInput,validateInput=validCoopInput,checkpoint=()=>{},confirmed=()=>{}}){
    if (![2,3].includes(count) || !integer(seat,0,count-1) || !integer(delay,0,9)) throw Error('Invalid TH02 peer run');
    const runIdentity = JSON.stringify([TH02_NATIVE_COOP_PROTOCOL,count,delay,identity,rollback?.limit??0]);
    const rows = Array.from({length:count},()=>new Map(Array.from({length:delay},(_,i)=>[i,0])));
    const peers = [];
    const hashes = new Map();
    let frame=0, settled=0, corrections=0, nextCapture=delay, closed=false, finished=false;
    const core=rollback?.core, digests=new Map();
    if(core&&(!integer(rollback.limit,1,12)||delay!==0))throw Error('Invalid TH02 rollback settings');
    const ready = () => !closed && peers.every(peer=>peer.hello);
    const broadcast = message => {
        const text = JSON.stringify(message);
        for(const {channel} of peers)channel.send(text);
    };
    function close(){
        if(closed)return;
        closed=true;
        core?.close();
        transport.close();
    }
    const guard = action => (...args) => {
        if(closed)return;
        try {return action(...args);}
        catch(error) {close();fail(error);}
    };
    function insert(owner,at,mask){
        if(!integer(at,Math.max(settled,delay),frame+maxAhead) || !validateInput(mask))
            throw Error('TH02 input stream is out of sequence');
        const old=rows[owner].get(at);
        if(old!==undefined&&old!==mask)throw Error('Conflicting TH02 seat input');
        if(old!==undefined)return;
        if(core){
            const touch=unpackTouch(mask);
            // Predicted rows have zero input age. TH04 uses the age above
            // MAX_INPUT for deathbomb timing, so mark any nonzero age with
            // a non-predictable bit outside the 12 wire buttons. Simulation
            // always takes the exact age from the original confirmed row.
            const buttons=mask%4096|(mask>MAX_INPUT?0x1000:0);
            core.submit(owner,at,{buttons,mode:touch.active?(touch.begin?4:3):0,
                x:touch.x,y:touch.y,flags:(touch.unlimited?1:0)|(touch.radial?2:0)});
        }
        rows[owner].set(at,mask);
    }
    function check(owner,at,hash){
        if(!integer(at,hashInterval,frame+maxAhead) || at%hashInterval || !integer(hash,0,0xffffffff) ||
            (owner!==seat&&at<=settled&&!hashes.has(at)))
            throw Error('Invalid TH02 state check');
        const record=hashes.get(at)??{hash,seats:new Set()};
        if(record.seats.has(owner)||record.hash!==hash)throw Error(`TH02 co-op state diverged at frame ${at}`);
        record.seats.add(owner);
        if(record.seats.size===count){hashes.delete(at);checkpoint(at,hash);}
        else hashes.set(at,record);
    }
    for(let remote=0;remote<count;++remote)if(remote!==seat){
        const channel=transport.channelFor(roles[remote]),peer={channel,hello:false};
        peers.push(peer);
        channel.onopen=guard(()=>channel.send(JSON.stringify({type:'hello',identity:runIdentity})));
        channel.onmessage=guard(event=>{
            const message=JSON.parse(event.data);
            if(message.type==='hello'){
                if(peer.hello||message.identity!==runIdentity)throw Error('TH02 room rules or build do not match');
                peer.hello=true;return;
            }
            // The relay can deliver an input ahead of its hello. Nothing in
            // rows is applied until every peer has confirmed the same run.
            if(message.type==='input'){
                insert(remote,message.frame,message.mask);
                onInput?.();
            }
            else if(message.type==='check')check(remote,message.frame,message.hash);
            else throw Error('Invalid TH02 peer message');
        });
    }
    const complete=at=>rows.every(row=>row.has(at));
    function settle(){
        while(settled<frame&&complete(settled)){
            const masks=rows.map(row=>row.get(settled));
            while(masks.length<3)masks.push(0);
            if(core)world.confirm(settled);
            confirmed(settled,masks);
            for(const row of rows)row.delete(settled);
            ++settled;
            if(settled%hashInterval===0){
                const hash=digests.get(settled);
                digests.delete(settled);
                check(seat,settled,hash);
                broadcast({type:'check',frame:settled,hash});
            }
        }
    }
    function simulate(render=true){
        const speculative=settled<frame||!complete(frame);
        if(speculative&&(!core||frame-settled>=rollback.limit||world.canPredict?.()===false))return false;
        const decision=core?.prepare(frame);
        if(core&&!decision)return false;
        // Never repeat a touch displacement. Only held buttons are predictable.
        const masks=rows.map((row,i)=>row.get(frame)??decision[i].buttons);
        while(masks.length<3)masks.push(0);
        finished=world.step(frame,masks,speculative,render);
        core?.commit(frame);
        ++frame;
        if(frame%hashInterval===0)digests.set(frame,world.hash());
        settle();
        return true;
    }
    function reconcile(){
        if(!core||closed)return;
        const dirty=core.dirty,end=frame;
        if(dirty!==null){
            if(dirty<settled||dirty>=frame)throw Error('TH02 correction outside rollback window');
            world.restore(dirty);
            core.rewind(dirty);
            frame=dirty;
            finished=false;
            ++corrections;
        }
        settle();
        while(frame<end&&!finished){
            if(simulate(!world.headlessReplay))continue;
            // A corrected hit can reach a dialogue or scene change earlier.
            // Keep the captured rows; resume when this tick is confirmed.
            if(world.canPredict?.()===false)break;
            throw Error('TH02 correction stalled');
        }
    }
    return {
        start:guard(()=>transport.connect()),
        reconcile:guard(reconcile),
        capture:guard(()=>{
            if(!ready()||finished)return false;
            if(core){
                if(nextCapture-settled>=rollback.limit)return false;
                if(nextCapture!==frame&&world.canPredict?.()!==false)return false;
            }else if(nextCapture>frame+delay+captureReserve)return false;
            const future=nextCapture++,mask=sample(future-frame);
            insert(seat,future,mask);
            broadcast({type:'input',frame:future,mask});
            return true;
        }),
        advance:guard((keepBufferedFrame=false,render=true)=>{
            if(!ready()||finished)return false;
            if(keepBufferedFrame&&!complete(frame+1))return false;
            return simulate(render);
        }),
        buffered(frames){
            for(let at=frame;at<frame+frames;++at)if(rows.some(row=>!row.has(at)))return false;
            return true;
        },
        close,
        get ready(){return ready();},
        get frame(){return frame;},
        delay,
        get captured(){return nextCapture-delay;},
        get rollback(){return !!core;},
        get confirmedOnly(){return world.canPredict?.()===false;},
        get canBatch(){return world.headlessReplay && frame-settled+1<rollback.limit && world.canPredict();},
        get confirmedFrame(){return settled;},
        get corrections(){return corrections;},
        get finished(){return finished&&settled===frame;},
    };
}

// Capture stays on the physical retrace clock. When a missing row consumes
// the playout margin, keep the newly built lead instead of spending it on
// catch-up and hitting the same network wait again.
export class ConfirmedRoomClock {
    constructor(period,{adaptive=false}={}){
        this.period=period;
        this.adaptive=adaptive;
        this.primed=!adaptive;
        this.last=undefined;
        this.captureDue=0;
        this.stepDue=0;
        this.playoutLead=0;
        this.stableFrames=0;
        this.waits=0;
        this.catchups=0;
    }
    frame(now,peer){
        peer.reconcile?.();
        const period=this.period;
        const elapsed=this.last===undefined?period:now-this.last;
        this.last=now;
        const horizon=(this.adaptive?maxPlayoutLead:4)*period;
        const delta=elapsed>=horizon?period:elapsed;
        this.stepDue=Math.min(this.stepDue+delta,horizon);
        // D0 samples immediately before simulation. At the prediction ceiling
        // stop both clocks together, never queue local rows for later playback.
        if(peer.rollback){
            // A script that must run on final input still needs one new input
            // per retrace, not one per network round trip. Bound the queue by
            // the same window and consume it before sampling live play again.
            if(peer.confirmedOnly){
                this.captureDue+=delta;
                if(this.captureDue>=period){
                    this.captureDue-=period;
                    peer.capture();
                }
            }else this.captureDue=0;
            for(let ticks=0;ticks<2&&this.stepDue>=period&&!peer.finished;++ticks){
                const batch=!ticks&&this.stepDue>=2*period&&peer.canBatch;
                if((peer.captured===peer.frame&&(peer.confirmedOnly||!peer.capture()))||!peer.advance(false,!batch)){
                    ++this.waits;
                    // Keep short waits on the original retrace timeline. Bound
                    // recovery after a long outage to one extra tick.
                    this.stepDue=Math.min(this.stepDue,2*period);
                    break;
                }
                this.stepDue-=period;
                if(ticks)++this.catchups;
            }
            return;
        }
        this.captureDue=Math.min(this.captureDue+delta,horizon);
        for(let ticks=0;ticks<2&&this.captureDue>=period;++ticks){
            this.captureDue-=period;
            if(!peer.capture()){
                this.captureDue=0;
                break;
            }
        }
        // Count captures until the slowest seat's first real input. The
        // initial neutral rows already cover part of that one-way delay.
        if(!this.primed){
            if(!peer.buffered(peer.delay+1))return;
            this.playoutLead=Math.min(maxPlayoutLead,Math.max(0,peer.captured-peer.delay+1));
            this.stepDue=period;
            this.primed=true;
        }
        let stepped=0;
        while(stepped<2&&this.stepDue>=period&&peer.frame+this.playoutLead<peer.captured&&!peer.finished){
            const catchup=this.adaptive&&!stepped&&this.stepDue>=2*period&&
                peer.frame+this.playoutLead+1<peer.captured&&peer.buffered(2);
            if(!peer.advance(false,!catchup)){
                ++this.waits;
                this.playoutLead=Math.min(maxPlayoutLead,peer.captured-peer.frame+1);
                this.stableFrames=0;
                this.stepDue=0;
                break;
            }
            this.stepDue-=period;
            ++stepped;
        }
        // A late render can create extra work beyond the network margin.
        if(stepped===1&&peer.frame+this.playoutLead<peer.captured&&peer.advance(true))++stepped;
        if(stepped>1)++this.catchups;
        if(stepped&&this.playoutLead){
            // Trim one tick only after a sustained surplus of confirmed input.
            // Reduce a large surplus quickly after startup or a transient
            // spike. Near the jitter margin keep the longer stability window.
            const credit=this.adaptive&&peer.buffered(5)?10:1;
            this.stableFrames=peer.buffered(3)?this.stableFrames+stepped*credit:0;
            if(this.stableFrames>=stablePlayoutFrames){--this.playoutLead;this.stableFrames=0;}
        }
    }
}
