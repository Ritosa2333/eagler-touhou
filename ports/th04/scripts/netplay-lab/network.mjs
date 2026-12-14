// Shape the two real WebRTC lanes before SCTP, including retransmits.
// The probe traverses the same fast lane as gameplay; it is not an ICE estimate.
export function shape(seat){
    let config,cutUntil=0,dropped=0;
    const samples=new Map(),channels=new WeakSet();
    const now=()=>performance.now();
    function attach(channel,remote){
        if(channels.has(channel))return;
        channels.add(channel);
        const send=channel.send.bind(channel);
        let last=0;
        channel.send=packet=>{
            const {target,rtt,jitter,loss}=config;
            const selected=target===-1||target===seat||target===remote;
            const t=now();
            if(selected&&!channel.ordered&&(t<cutUntil||Math.random()*100<loss)){dropped++;return;}
            let due=selected?Math.max(cutUntil,t+rtt/2+(Math.random()-.5)*jitter):t;
            if(channel.ordered)last=due=Math.max(last,due);
            if(due<=t)send(packet);
            else setTimeout(()=>{if(channel.readyState==='open')send(packet)},due-t);
        };
        if(channel.ordered)return;
        channel.addEventListener('message',event=>{
            const msg=event.data;
            if(!msg.startsWith('lab:'))return;
            event.stopImmediatePropagation();
            if(msg[4]==='?')channel.send('lab:!'+msg.slice(5));
            else samples.set(remote,{ms:Math.round(now()-Number(msg.slice(5))),at:now()});
        },true);
        const timer=setInterval(()=>{
            if(channel.readyState==='open')channel.send('lab:?'+now());
        },500);
        channel.addEventListener('close',()=>clearInterval(timer));
    }
    // managed-transport creates connections in ascending remote-seat order.
    const others=[0,1,2].filter(i=>i!==seat);
    window.RTCPeerConnection=class extends RTCPeerConnection {
        constructor(options){
            super(options);
            this.remoteSeat=others.shift();
            this.addEventListener('datachannel',e=>attach(e.channel,this.remoteSeat));
        }
        createDataChannel(...args){
            const c=super.createDataChannel(...args);
            attach(c,this.remoteSeat);
            return c;
        }
    };
    return {
        configure(value){config=value;},
        cut(ms){cutUntil=now()+ms;},
        stats(){
            const values=[...samples.values()].filter(s=>now()-s.at<1600).map(s=>s.ms);
            return {rtt:values.length?Math.max(...values):null,dropped};
        }
    };
}
