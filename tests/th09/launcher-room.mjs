import assert from 'node:assert/strict';
import {QUICK_CHAT_PHRASES} from '../../common/contracts/multiplayer-quick-chat.mjs';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {randomInt} from 'node:crypto';
import {createSocket} from 'node:dgram';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join,resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';

// Integration fixture for --launcher-room pipes. Linux uses separate Xvfb
// servers so both players get independent keyboard input. It needs xdotool.
// Only the temporary profiles, local Relay and children started here are used.
const [manifest, contentRoot, output] = process.argv.slice(2);
assert.ok(manifest && contentRoot && output, 'Expected package JSON, content directory and fresh output directory');
const root = resolve(import.meta.dirname, '../..');
const product = 'th09mp';
const content = resolve(contentRoot);
const work = resolve(output);
const [pkg] = JSON.parse(readFileSync(manifest, 'utf8').replace(/^\uFEFF/, ''));
const generation = pkg.runtimeGeneration;
assert.match(generation, /^[a-f0-9]{64}$/);
const {WebSocket} = createRequire(join(root,'services/relay/package.json'))('ws');

mkdirSync(work);
const children=[], sockets=[];
const linux=process.platform==='linux', displays=[];
const stallGuest=process.argv.includes('--stall-guest');
const playToResult=process.argv.includes('--settlement');
if (stallGuest) assert.ok(linux, '--stall-guest requires a Linux guest process');
function profile(save) {
    return linux ? {HOME:save,XDG_CONFIG_HOME:join(save,'config'),XDG_DATA_HOME:join(save,'data'),
        XDG_CACHE_HOME:join(save,'cache')} : {USERPROFILE:save,APPDATA:save,LOCALAPPDATA:save};
}
function child(name,executable,args,env={}) {
    const process = spawn(executable,args,{cwd:work,windowsHide:true,env:{...globalThis.process.env,...env},
        stdio:['pipe','pipe','pipe']});
    const ref={name,process,log:'',output:'',expectedExit:false};
    children.push(ref);
    process.on('error', error=>ref.error=error);
    process.on('close', ()=>ref.closed=true);
    for(const stream of [process.stdout,process.stderr]) stream.on('data',value=>{
        ref.log += String(value);
        if(stream===process.stdout) ref.output += String(value);
    });
    return ref;
}
async function until(read, description, timeout=18000) {
    const end=Date.now()+timeout;
    while(Date.now()<end) {
        for(const ref of children)
            if(ref.error||!ref.expectedExit&&ref.closed)
                throw Error(ref.name+' exited '+(ref.error??ref.process.signalCode??ref.process.exitCode));
        const value=read();
        if(value) return value;
        await sleep(40);
    }
    const events=children.filter(r=>r.frames).map(r=>[r.name,r.frames().map(frame=>frame.type)]);
    throw Error('Timeout: '+description+' '+JSON.stringify(events));
}
const udp = createSocket('udp4');
udp.bind(0,'127.0.0.1');
await once(udp,'listening');
const udpPort = udp.address().port;
udp.close();
await once(udp,'close');
const server=join(root,'services/relay/src/netplay-relay.mjs');
const relay = child('relay',process.execPath,[server],{
    EAGLER_NETPLAY_RELAY_HOST:'127.0.0.1',EAGLER_NETPLAY_RELAY_PORT:'0',
    EAGLER_NETPLAY_TH09_SPECTATOR_TIMELINE:'1',EAGLER_NETPLAY_STUN_URLS:'',EAGLER_NETPLAY_TURN_URLS:'',EAGLER_NETPLAY_PUBLIC_NICKNAMES:'0',
    EAGLER_NETPLAY_NATIVE_UDP_ADDRESS:'127.0.0.1:'+udpPort,EAGLER_NETPLAY_NATIVE_UDP_BIND:'127.0.0.1'
});
const roomId=product+'-'+randomInt(120000,980000);
const peers=[0,1,2].map(i=>({client:'handoff-'+product+'-player-'+i,member:'handoff-'+product+'-member-'+i,
    events:[],closed:null}));
const closeWindows=String.raw`
import ctypes,sys
u=ctypes.windll.user32
T=ctypes.WINFUNCTYPE(ctypes.c_int,ctypes.c_void_p,ctypes.c_void_p)
@T
def post(hwnd,_):
    pid=ctypes.c_ulong()
    u.GetWindowThreadProcessId(ctypes.c_void_p(hwnd),ctypes.byref(pid))
    if pid.value==int(sys.argv[1]):
        u.PostMessageW(ctypes.c_void_p(hwnd),int(sys.argv[2]),int(sys.argv[3]),int(sys.argv[4]))
    return 1
u.EnumWindows(post,0)
`;
async function post(ref,message,key=0,lparam=0) {
    if (linux) {
        if (message===0x10) {
            ref.process.kill('SIGINT'); // SDL requests a graceful window close.
            return;
        }
        const action = [0x104,0x100].includes(message) ? 'keydown' : 'keyup';
        const keys = {16:'Shift_L',18:'Alt_L',27:'Escape',37:'Left',49:'1',90:'z'};
        const event=spawn('xdotool',['search','--onlyvisible','--pid',String(ref.process.pid),'windowfocus',action,keys[key]],{
            env:{...process.env,DISPLAY:ref.display}});
        const [status]=await once(event,'exit');
        assert.equal(status,0);
        return;
    }
    const helper=spawn('python',['-c',closeWindows,ref.process.pid,message,key,lparam].map(String),{windowsHide:true});
    const [code]=await once(helper,'exit');
    assert.equal(code,0);
}
function send(peer,msg){ peer.ws.send(JSON.stringify(msg)); }
function state(peer){ return peer.events.findLast(row=>row.type==='state')?.room; }
const events=(peer,type)=>peer.events.find(row=>row.type===type);
function launch(i,base,initial) {
    const peer=peers[i],spectator=i===2;
    const room=initial.room;assert.equal(room.runtimeGeneration,generation);
    assert.ok(room.roomInstance,'start snapshot must identify the room instance');
    const gameplay=base+'&roomInstance='+encodeURIComponent(room.roomInstance)+
        '&run='+initial.serial+'&players=2&runtimeGeneration='+generation+'&member='+peer.member+
        (spectator?'&spectator='+peer.client:'&player='+i);
    const save=join(work,'save-'+i);
    mkdirSync(save,{recursive:true});
    const ref=child('seat-'+i,pkg.entry,['--archive',join(content,'th09.dat'),'--save',save,'--content',content,'--no-music','--launcher-room'],
        {...profile(save),SDL_WINDOW_ACTIVATE_WHEN_SHOWN:'0',SDL_WINDOW_ACTIVATE_WHEN_RAISED:'0',SDL_AUDIODRIVER:'dummy',
            ...(linux ? {SDL_VIDEODRIVER:'x11',DISPLAY:displays[i]} : {SDL_VIDEODRIVER:'windows'}),
            SDL_LOGGING:'app=debug'});
    ref.display=displays[i];
    ref.frames=()=>ref.output.split(/\r?\n/).filter(l=>l.startsWith('EAGLER_ROOM ')).map(l=>{
       try {return JSON.parse(l.slice(12));}catch{return {};}
    });
    ref.send=msg=>ref.process.stdin.write(JSON.stringify(msg)+'\n');
    const fields=['runtimeGeneration','difficulty','adonisMode','inputDelay','inputDelayAuto','predictionReserve',
        'disableLocalChargePriority','reworkPoFV','spectatorTimeline'];
    const setup=Object.fromEntries(fields.filter(k=>room[k]!=null).map(k=>[k,room[k]]));
    setup.seats=room.seats.slice(0,2).map(player=>({loadout:player?.loadout??0}));
    ref.send({room:setup,run:initial.serial,seat:spectator?0:i,spectator,code:roomId.split('-')[1],client:peer.client,
        gameplay,signal:spectator?gameplay:gameplay+'&signal=1'});
    return ref;
}
try {
    if(linux) {
        for(const i of peers.keys()) {
            const server=child('display-'+i,'Xvfb',['-displayfd','1','-nolisten','tcp','-screen','0','1024x768x24']);
            displays.push(':'+await until(()=>server.output.match(/^(\d+)\n/)?.[1],'Xvfb startup'));
        }
    }
    if(process.argv.includes('--check-local')) {
        const save=join(work,'save-local');
        mkdirSync(save);
        const local=child('local',pkg.entry,['--archive',join(content,'th09.dat'),'--save',save,'--content',content,'--no-music'],{
            ...profile(save),EAGLER_DESKTOP_ROOM:'invalid',TH09_LAUNCHER_ROOM:'invalid',SDL_AUDIODRIVER:'dummy',
            ...(linux ? {SDL_VIDEODRIVER:'x11',DISPLAY:displays[0]} : {SDL_VIDEODRIVER:'windows'})});
        await until(()=>local.log.includes('SDL GL swap interval'),'ordinary game startup');
        await sleep(2000);
        local.expectedExit=true;
        await post(local,0x10);
        await until(()=>local.closed,'ordinary game exit');
        assert.equal(local.process.exitCode,0);
        assert.doesNotMatch(local.log,/EAGLER_ROOM |parse error/);
    }
    const url=await until(()=>relay.log.match(/listening (ws:\/\/127\.0\.0\.1:\d+)/)?.[1],'Relay listen');
    const base=url+'/?room='+roomId;
    for(const [i,peer] of peers.entries()){
        const ws = new WebSocket(base+'&'+new URLSearchParams({lobby:peer.client,member:peer.member,intent:i?'join':'create'}));
        sockets.push(ws);
        peer.ws=ws;
        ws.on('message',data=>peer.events.push(JSON.parse(String(data))));
        ws.on('close',code=>peer.closed=code);
        await once(ws,'open');
        await until(()=>state(peer),'initial room state');
        assert.equal(events(peer,'state').roomHandoff,1);
        send(peer,i===2?{type:'spectate'}:{type:'take-seat',seat:i,loadout:i,nativeRuntime:true});
    }
    await play(base,1);
    if(process.argv.includes('--reopen')) {
        for(const peer of peers.slice(0,2)) send(peer,{type:'run-returned',serial:1});
        await until(()=>peers.slice(0,2).every(peer=>state(peer)?.phase==='lobby'),'both seats return');
        // A broken connection after handback must still reclaim its seat.
        const [host,guest]=peers;
        guest.ws.terminate();
        await until(()=>state(host)?.seats[1]?.offline,'guest disconnected');
        const address=new URLSearchParams({lobby:guest.client,member:guest.member,intent:'join'});
        const reconnect=new WebSocket(base+'&'+address);
        sockets.push(reconnect);
        guest.ws=reconnect;
        guest.closed=null;
        guest.events=[];
        reconnect.on('message',data=>guest.events.push(JSON.parse(String(data))));
        reconnect.on('close',code=>guest.closed=code);
        await once(reconnect,'open');
        await until(()=>state(guest)?.seats[1]?.clientId===guest.client&&!state(host)?.seats[1]?.offline,'guest seat recovered');
        await play(base,2);
    }
} finally {
    for(const ws of sockets) ws.terminate();
    for(const ref of children) if(ref.process.exitCode===null) ref.process.kill();
}

// Observe a completed match through the spectator's lobby socket. The
// watcher and both players still run the released host without test hooks.
async function settleMatch(host) {
    const totals = () => state(peers[2]).seats.slice(0,2).map(({stats}) => stats);
    assert.ok(totals().every(stats=>stats.wins===0 && stats.losses===0));
    const deadline = Date.now()+540000;
    while (!totals().some(stats=>stats.wins)) {
        assert.ok(Date.now()<deadline, 'No match result reached the spectator');
        await post(host,0x100,90,0x002c0001);
        await sleep(1200);
        await post(host,0x101,90,0xc02c0001);
        await sleep(150);
    }
    const score = totals();
    assert.equal(score[0].wins+score[1].wins,1);
    assert.equal(score[0].wins,score[1].losses);
    assert.equal(score[1].wins,score[0].losses);
    return score;
}

async function play(base,run) {
    const [host,guest]=peers;
    await until(()=>state(host)?.seats.slice(0,2).every(Boolean),'seats assigned');
    send(host,{type:'settings',playerCount:2,difficulty:1,adonisMode:0,inputDelayAuto:false});
    for(const peer of peers.slice(0,2)) send(peer,{type:'set-ready',nativeRuntime:true,ready:true,runtimeGeneration:generation});
    await until(()=>state(host)?.seats.slice(0,2).every(row=>row?.ready),'players Ready');
    send(host,{type:'start',adonisMode:0,inputDelay:0,inputDelayAuto:false});
    const initial=await until(()=>host.events.find(frame=>frame.type==='start'&&frame.serial===run),'normal room start');
    const clients=[launch(0,base,initial),launch(1,base,initial)];
    await until(()=>clients.every(ref=>ref.frames().find(e=>e.type==='room-game-ready')),'two gameplay readies',65000);
    async function takeRoom(seat) {
        const peer=peers[seat], game=clients[seat], before=Date.now();
        send(peer,{type:'prepare-room-handoff',owner:'game',serial:initial.serial});
        game.send(await until(()=>events(peer,'room-handoff-ready'),'offer for seat '+seat));
        const ack=await until(()=>game.frames().find(e=>e.type==='room-handoff-result'),
            'game handoff acknowledgement for seat '+seat,6000);
        assert.equal(ack.ok,true);
        assert.equal(ack.owner,'game');
        assert.equal(ack.serial,run);
        await until(()=>peer.closed===4008,'original owner closed');
        return Date.now()-before;
    }
    const handoffMs=await takeRoom(0), oldSocketClose=host.closed;
    clients[0].send({type:'quick-chat',phrase:'follow-me',serial:initial.serial});
    await until(()=>guest.events.some(row=>row.type==='quick-chat'&&row.clientId===host.client&&row.phrase==='follow-me'),
        'frontend fixture forwards a message through the game owner');
    // Leave the guest in the lobby so the receiving end is independent of
    // both the sending process and its launcher pipe.
    const hud = clients[0];
    async function toggleChat() {
        await post(hud,0x104,18,0x20380001); // Alt down
        await post(hud,0x105,18,0xc0380001);
    }
    const firstPhrase=QUICK_CHAT_PHRASES[0].id;
    const beforeShortcut=guest.events.length;
    const received=()=>guest.events.slice(beforeShortcut).some(row=>row.type==='quick-chat'&&row.clientId===host.client&&row.phrase===firstPhrase);
    // Room handoff can precede the first HUD frame. Repeat the gesture while
    // the game initializes its fonts, stopping as soon as the peer confirms.
    for(let attempt=0;attempt<4&&!received();attempt++){
        await toggleChat();
        await post(hud,0x100,49,0x00020001); // first quick-chat slot
        await post(hud,0x101,49,0xc0020001);
        for(let i=0;i<25&&!received();i++) await sleep(40);
    }
    assert.ok(received(),'guest receives the in-game HUD shortcut');
    await toggleChat();
    const guestHandoffMs=await takeRoom(1);
    const settle=playToResult && run===1;
    if (settle) {
        // Hold Shift + Left during selection to lower the guest's health.
        await post(clients[1],0x100,16,0x002a0001);
        await post(clients[1],0x100,37,0x014b0001);
        await sleep(2800);
        await post(clients[1],0x101,37,0xc14b0001);
        await post(clients[1],0x101,16,0xc02a0001);
    }
    for(let tap=0;tap<8&&!clients.every(c=>c.log.includes('th09 confirmed'));tap++){
        for(const player of clients) await post(player,0x100,90,0x002c0001);
        await sleep(170);
        for(const player of clients) await post(player,0x101,90,0xc02c0001);
        await sleep(230);
    }
    let stall;
    if (stallGuest && run===1) {
        const confirmed = () => clients.map(({log}) =>
            Number([...log.matchAll(/th09 confirmed (\d+) /g)].at(-1)?.[1] ?? 0));
        await until(()=>confirmed().every(frame=>frame>=240),'entered confirmed gameplay',36000);
        const before=confirmed();
        // Suspend only this fixture's guest. Both the room and UDP sockets
        // remain open beyond the 15-second wait prompt. Always resume the
        // child, including on a failed host-liveness assertion.
        const guestProcess=clients[1].process;
        const started=Date.now(), offset=hud.log.length;
        assert.ok(guestProcess.kill('SIGSTOP'));
        let frozen, shortcutMs;
        try {
            // The five-second shortcut asks locally. Leave the question
            // unanswered through the waiting banner and let recovery close it.
            await until(()=>hud.log.slice(offset).includes('Peer unresponsive: Esc'),'early exit shortcut',12000);
            shortcutMs=Date.now()-started;
            await post(hud,0x100,27);
            await sleep(150);
            await post(hud,0x101,27);
            await sleep(Math.max(0,17000-(Date.now()-started)));
            assert.ok(!hud.frames().some(e=>e.type==='room-handoff-ready' && e.owner==='lobby'),
                'Esc handed the seat back without an explicit exit choice');
            assert.equal(state(peers[2])?.abandonedBy,undefined,'Esc abandoned the match without confirmation');
            assert.ok(clients.every(({process})=>process.exitCode===null && process.signalCode===null),
                'a stalled peer ended the run');
            frozen=confirmed();
        } finally {
            guestProcess.kill('SIGCONT');
        }
        const frontier=Math.max(...frozen);
        await until(()=>confirmed().every(frame=>frame>frontier),'both seats resumed the same match');
        stall={before,shortcutMs,frozen,resumed:confirmed()};
    }
    const watcher=launch(2,base,initial);
    // A late viewer can emit its first trace at the restart cursor before
    // consuming any input. Wait for a frame beyond that match's beginning.
    const spectator=await until(()=>{
        let begin;
        for (const [,event,value] of watcher.log.matchAll(/th09 spectator (begin|frame) (\d+)(?=\s)/g)) {
            if (event==='begin') begin=Number(value);
            else if (begin!==undefined && Number(value)>begin) return {begin, frame:Number(value)};
        }
    },'spectator playback past match start',45000);
    clients.push(watcher);
    const score=settle ? await settleMatch(clients[0]) : undefined;
    for(const target of clients)target.expectedExit=true;
    const hostLeavesFirst = process.argv.includes('--host-leaves-first');
    if (hostLeavesFirst) {
        await post(clients[0],0x10);
    } else {
        await Promise.all(clients.map(target=>post(target,0x10)));
    }
    async function handBack(seat) {
        const peer=peers[seat];
        const returnOffer=await until(()=>clients[seat].frames().find(e=>e.type==='room-handoff-ready'&&e.owner==='lobby'),'return ticket for seat '+seat,18000);
        const returnStart=Date.now();
        const resumed=new WebSocket(base+'&'+new URLSearchParams({lobby:peer.client,member:peer.member,intent:'handoff'}));
        sockets.push(resumed);
        const resumedEvents=[];
        resumed.on('message',data=>resumedEvents.push(JSON.parse(String(data))));
        await once(resumed,'open');
        resumed.send(JSON.stringify({type:'complete-room-handoff',ticket:returnOffer.ticket}));
        const resume=await until(()=>resumedEvents.find(row=>row.type==='room-handoff-result'),'frontend handback');
        assert.deepEqual(resume,{type:'room-handoff-result',ok:true,owner:'lobby',serial:initial.serial});
        const handbackMs=Date.now()-returnStart;
        assert.equal(resumedEvents.find(row=>row.type==='state').room.seats[seat].clientId,peer.client);
        assert.equal(resumedEvents.find(row=>row.type==='state').room.seats[seat].offline,false);
        peer.ws=resumed;
        peer.closed=null;
        peer.events=resumedEvents;
        resumed.on('close',code=>{ if (peer.ws===resumed) peer.closed=code; });
        return handbackMs;
    }
    const [handbackMs,guestHandbackMs]=await Promise.all([handBack(0),handBack(1)]);
    // The launcher acknowledges immediately, while the departing guest
    // can still be draining its final input packets.
    if (hostLeavesFirst) {
        await until(()=>clients[1].closed, 'guest returns after host departure', 14000);
        if (watcher.process.exitCode===null) await post(watcher,0x10);
    }
    await until(()=>clients.every(ref=>ref.closed),'normal process exit',14000);
    const exits=clients.map(ref=>ref.process.exitCode);
    assert.deepEqual(exits,[0,0,0]);
    const hashes = clients.slice(0,2).map(({name,log}) => {
        const samples = new Map();
        for (const [,frame,hash] of log.matchAll(/th09 confirmed (\d+) (\d+)/g)) {
            if (samples.has(frame))
                assert.equal(Number(hash),samples.get(frame),name+' changed its confirmed hash at frame '+frame);
            samples.set(frame,Number(hash));
        }
        return samples;
    });
    const playerFrameHashes = [...hashes[0]].filter(([frame]) => hashes[1].has(frame))
        .map(([frame,host]) => ({frame:Number(frame), host, guest:hashes[1].get(frame)}));
    assert.ok(playerFrameHashes.length, 'No comparable frame samples');
    for (const {frame,host,guest} of playerFrameHashes) assert.equal(host,guest,'Frame '+frame);
    if (stall) assert.ok(playerFrameHashes.some(({frame})=>frame>Math.max(...stall.frozen)),
        'no matching confirmed state after recovery');
    const report={product,hostLeavesFirst,stall,score,playerFrameHashes,generation,realNativeProcesses:3,
        spectator,spectatorFrameCount:watcher.log.match(/th09 spectator frame (\d+)/g)?.at(-1),gameplayReady:true,serial:initial.serial,handoffMs,
        oldSocketClose,seatContinuous:true,handbackMs,guestHandoffMs,guestHandbackMs,
        frontendChatForwarded:true,hudShortcut:firstPhrase,returnedFromMatch:true,normalExitCodes:exits,
        roomAdapter:'desktop launcher stdin and stdout protocol',relayUdpOffsetFixture:false};
    writeFileSync(join(work,run===1?'result.json':'result-'+run+'.json'),JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify(report));
}
