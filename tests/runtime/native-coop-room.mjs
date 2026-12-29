import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {once} from 'node:events';
import {createSocket} from 'node:dgram';
import {mkdtempSync, mkdirSync, rmSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {setTimeout as delay} from 'node:timers/promises';

function input(display,...args) {
    return execFileSync('xdotool',args,{env:{...process.env,DISPLAY:display},
        timeout:3000,encoding:'utf8'}).trim();
}

function clickWaitingExit(display,pid) {
    const mouse=(...args)=>input(display,...args);
    const id=mouse('search','--onlyvisible','--pid',String(pid));
    assert.match(id,/^\d+$/);
    const size=mouse('getwindowgeometry','--shell',id);
    const width=Number(/WIDTH=(\d+)/.exec(size)[1]), height=Number(/HEIGHT=(\d+)/.exec(size)[1]);
    // The shared HUD places the button center at (454,49) on a 640x480 canvas.
    const scale=Math.min(width/640,height/480);
    const x=Math.round((width-640*scale)/2+454*scale), y=Math.round((height-480*scale)/2+49*scale);
    mouse('windowfocus',id,'mousemove','--window',id,String(x),String(y),'sleep','0.2',
        'mousedown','1','sleep','0.2','mouseup','1');
}

// Uses a private relay, separate save folders and the installed game's real
// room generation. Each title supplies only its progress signal.
export async function nativeRoom({
    game, runtime, progress, setup=()=>({}), loadouts=[0,0], checkSave,
    spectatorProgress, gameArgs=['--limit-presentation-to-60'], gameplayTimeout=30000, exitSeat=1, restartProgress, webSeat, inputStall=false, settlement,
}) {
    assert.equal(process.platform,'linux');
    assert.equal(process.argv.length,4,'Expected installed '+game+' executable and '+game+'.dat');
    const [entry,archive] = process.argv.slice(2).map(path=>resolve(path));
    const relayDir = resolve(import.meta.dirname,'../../services/relay');
    const {WebSocket} = createRequire(join(relayDir,'package.json'))('ws');
    const children = new Set(), sockets = new Set();
    const room = runtime+'-8034';
    const players = loadouts.length;
    assert.ok(players===2 || players===3);
    assert.ok(Number.isInteger(exitSeat) && exitSeat>=0 && exitSeat<players, 'Invalid departing seat');
    if (inputStall) assert.ok(players===2 && !webSeat,'Expected two native players');
    const work = mkdtempSync(join(tmpdir(),game+'-room-'));
    const peers = loadouts.map((loadout,seat)=>({loadout,seat,client:'fixture-player-'+seat,member:'fixture-member-'+seat,frame:0}));
    const nativePeers=peers.filter(p=>p.seat!==webSeat?.seat);
    if(webSeat) {
        assert.equal(webSeat.seat,exitSeat,'The browser seat must leave first');
        assert.ok(!restartProgress,'This fixture votes through the native launcher pipe');
    }
    if (settlement) assert.ok(players===2 && !webSeat && !inputStall && !restartProgress,
        'Settlement requires two native players in one uninterrupted run');
    let error, endpoint, serial, web, udpRun;
    function fail(reason) { error ??= reason; }
    async function wait(read, description, timeout=10000) {
        const end = Date.now()+timeout;
        while (Date.now()<end) {
            if (error) throw error;
            const result = read();
            if (result) return result;
            await delay(25);
        }
        throw Error('Timed out waiting for '+description);
    }
    function start(file,args,env) {
        const child = spawn(file,args,{cwd:work,env,stdio:'pipe'});
        children.add(child);
        child.on('error',fail);
        child.stdin.on('error',fail);
        child.on('close',()=>children.delete(child));
        return child;
    }
    function connect(peer,intent,ticket) {
        const query = new URLSearchParams({room,intent,lobby:peer.client,member:peer.member,players});
        if (settlement && intent==='create') query.set('difficulty',String(settlement.difficulty));
        const socket = new WebSocket(endpoint+'/?'+query);
        sockets.add(socket);
        const channel = {send:row=>socket.send(JSON.stringify(row))};
        socket.on('error',fail);
        socket.on('close',code=>{ channel.closed=code; sockets.delete(socket); });
        socket.on('message',raw=>{
            const frame = JSON.parse(raw);
            if (frame.type==='error') fail(Error(frame.error));
            channel[frame.type]=frame;
        });
        if (ticket) socket.on('open',()=>channel.send({type:'complete-room-handoff',ticket}));
        return channel;
    }
    function launch(peer,initial,generation,env) {
        const {client,seat,member,spectator=false} = peer;
        const role = spectator ? {spectator:client} : {player:seat};
        const frameOf = spectator ? spectatorProgress : progress;
        const query = new URLSearchParams({room,member,...role,run:serial,players,runtimeGeneration:generation});
        const gameplay = endpoint+'/?'+query;
        const save = peer.save = join(work,spectator?'spectator':'seat-'+seat);
        mkdirSync(save);
        const {args=[], env: extra={}}=setup(save,seat,spectator);
        if (peer.display)
            env={...env,SDL_VIDEODRIVER:'x11',DISPLAY:peer.display};
        const proc = peer.proc = start(entry,['--archive',archive,'--save',save,'--content',dirname(entry),
            '--no-music',...gameArgs,...args,'--launcher-room'],{...env,HOME:save,...extra});
        peer.send = frame=>proc.stdin.write(JSON.stringify(frame)+'\n');
        proc.on('close',(code,signal)=>{
            if (code!==0) fail(Error((spectator?'Spectator':'Seat '+seat)+' exited with '+(code??signal)));
            peer.done=true;
        });
        const record=line=>{
            peer.frame=frameOf(line,seat)??peer.frame;
            if (settlement && !spectator) {
                const match=/\b(TH\d+)_ROOM_RESULTS (\d+)(?: score=(-?\d+))?$/.exec(line);
                if (match && match[1]===game.toUpperCase()) {
                    peer.result=Number(match[2]);
                    peer.resultScore=match[3];
                }
            }
        };
        createInterface({input:proc.stderr}).on('line',line=>{
            record(line);
            if (line.includes('ERROR:') || process.env.EAGLER_ROOM_VERBOSE) console.error(line);
        });
        createInterface({input:proc.stdout}).on('line',line=>{
            if (!line.startsWith('EAGLER_ROOM ')) {
                const resumed=restartProgress?.(line);
                if (resumed) {
                    peer.resumed=resumed;
                    peer.frame=0;
                }
                record(line);
                return;
            }
            const row = JSON.parse(line.slice('EAGLER_ROOM '.length));
            if (restartProgress && row.room?.startSerial===serial) peer.vote=row.room.restartVote;
            if (restartProgress && row.type==='start' && row.room?.restartFrom===serial && row.serial===serial+1)
                peer.nextRun=row.serial;
            if (row.serial!==serial) return;
            if (row.type==='room-game-ready') peer.lobby.send({type:'prepare-room-handoff',owner:'game',serial});
            if (row.type==='room-handoff-result' && row.ok) peer.owner=row.owner;
            if (row.type==='room-handoff-ready' && row.owner==='lobby') peer.back=connect(peer,'handoff',row.ticket);
        });
        peer.send({code:'8034',run:serial,seat,client,gameplay,signal:spectator?gameplay:gameplay+'&signal=1',spectator,
            room:{runtimeGeneration:generation,difficulty:initial.difficulty,adonisMode:initial.adonisMode,
                chapterThreshold:initial.chapterThreshold,
                seats:initial.seats.slice(0,players).map(s=>({loadout:s.loadout}))}});
    }
    // Stop one established UDP peer without closing its sockets. A second
    // interruption must still allow the active player to leave via the HUD.
    async function interrupt(leave) {
        const paused=peers[1-exitSeat], active=peers[exitSeat];
        assert.ok(paused.proc.kill('SIGSTOP'));
        let frames;
        try {
            await delay(2000); // let queued inputs and progress reports drain
            frames=peers.map(p=>p.frame);
            await delay(15500);
            assert.ok(peers.every(p=>!p.done && p.owner==='game'),'A stalled game returned to the lobby');
            assert.deepEqual(peers.map(p=>p.frame),frames,'Gameplay advanced without peer input');
            console.log(game,'waiting for input, frames',...frames);
            if (leave) {
                clickWaitingExit(active.display,active.proc.pid);
                await wait(()=>active.done,'HUD exit while the other game is stopped');
                returned(active);
                console.log(game,'left via waiting HUD before peer resumed');
            }
        } finally {
            paused.proc.kill('SIGCONT');
        }
        if (!leave) {
            await wait(()=>peers.every((p,i)=>p.frame>=frames[i]+120),'same run resuming after pause',gameplayTimeout);
            console.log(game,'resumed run',serial,'frames',...peers.map(p=>p.frame));
        }
    }
    async function finishResults() {
        await wait(()=>peers.every(p=>p.result>0),'both result menus',300000);
        assert.equal(peers[0].result,peers[1].result,'Inconsistent end frames');
        assert.equal(peers[0].resultScore,peers[1].resultScore,'Inconsistent final scores');
        assert.ok(peers.every(p=>p.owner==='game' && !p.done && !p.back));
        console.log(game,'both players reached results at frame',peers[0].result);
        await delay(2000);
        for (const p of [peers[exitSeat],peers[1-exitSeat]]) {
            // A peer disconnect can trigger a delayed handoff. No request
            // to return to the lobby may precede this player's own input.
            if (p.seat!==exitSeat) await delay(2000);
            assert.ok(!p.done && !p.back && p.owner==='game','The other player skipped this result menu');
            const tap=async(key,ms=250)=>{
                input(p.display,'keydown',key);
                await delay(ms);
                input(p.display,'keyup',key);
            };
            await settlement.finish({seat:p.seat,save:p.save,frames:p.result,tap,delay,returned:()=>p.done});
            await wait(()=>p.done,'seat '+p.seat+' to leave its own result menus',15000);
            returned(p);
            console.log(game,'seat',p.seat,'returned after local results');
        }
    }
    async function handoff(group) {
        await wait(()=>group.every(p=>p.lobby['room-handoff-ready']),'handoff offers',60000);
        for (const p of group) p.send(p.lobby['room-handoff-ready']);
        await wait(()=>group.every(p=>p.owner==='game' && p.lobby.closed===4008),'game ownership');
    }
    function returned(p) {
        assert.equal(p.owner,'lobby');
        assert.deepEqual(p.back['room-handoff-result'],{type:'room-handoff-result',owner:'lobby',serial,ok:true});
    }
    async function visit(generation,env,watch) {
        const suffix=watch?'-web':'';
        const viewer={client:'fixture-viewer'+suffix,member:'fixture-member-viewer'+suffix,seat:0,spectator:true,frame:0};
        viewer.lobby=connect(viewer,'join');
        await wait(()=>viewer.lobby.state,'spectator lobby');
        viewer.lobby.send({type:'spectate'});
        const start=await wait(()=>viewer.lobby['spectator-start'],'late spectator admission',gameplayTimeout);
        assert.equal(start.serial,serial);
        if(watch){
            const query=new URLSearchParams({room,run:serial,member:viewer.member,spectator:viewer.client,
                players,runtimeGeneration:generation});
            const browser=await watch({game,archive,room:start.room,generation,spectator:viewer.client,
                url:endpoint+'/?'+query,progress:frame=>viewer.frame=frame,fail});
            try{await wait(()=>viewer.frame>=(webSeat?.spectatorFrames??60),'browser spectator playback',gameplayTimeout);}
            finally{await browser.close();}
            viewer.back=viewer.lobby;
        }else{
            launch(viewer,start.room,generation,env);
            await handoff([viewer]);
            await wait(()=>viewer.frame>=(webSeat?.spectatorFrames??60),'spectator playback',gameplayTimeout);
            assert.ok(!viewer.done && viewer.proc.kill('SIGTERM'));
            await wait(()=>viewer.done,'spectator return',15000);
            returned(viewer);
        }
        viewer.back.send({type:'leave-spectator'});
        await wait(()=>viewer.back.state?.room.spectators.every(s=>s.clientId!==viewer.client),'spectator left');
        const before=peers.map(p=>p.frame);
        await wait(()=>peers.every((p,i)=>p.frame>before[i]),'continued gameplay after spectator exit',gameplayTimeout);
        console.log(game,watch?'Web spectator playback':'spectator playback',viewer.frame,'returned and left while players continued');
    }
    try {
        const env = {PATH:process.env.PATH,HOME:work,XDG_RUNTIME_DIR:work,SDL_VIDEODRIVER:'offscreen',
            SDL_AUDIODRIVER:'dummy',LP_NUM_THREADS:'2'};
        for (const peer of nativePeers) {
            if (!settlement && !(inputStall && peer.seat===exitSeat)) continue;
            const server=start('Xvfb',['-displayfd','1','-nolisten','tcp','-screen','0','1024x768x24','-noreset'],env);
            server.stderr.pipe(process.stderr,{end:false});
            const output=createInterface({input:server.stdout});
            output.once('line',line=>{if (/^\d+$/.test(line)) peer.display=':'+line;});
            await wait(()=>peer.display,'private display for seat '+peer.seat);
        }
        const generation = execFileSync(entry,['--room-generation'],{cwd:work,env,encoding:'utf8'}).trim();
        assert.match(generation,/^[a-f0-9]{64}$/);
        const udp = createSocket('udp4');
        udp.bind(0, '127.0.0.1');
        await once(udp, 'listening');
        const udpPort = udp.address().port;
        udp.close();
        await once(udp, 'close');
        const relay = start(process.execPath,[join(relayDir,'src/netplay-relay.mjs')],{...env,
            EAGLER_NETPLAY_RELAY_HOST:'127.0.0.1',EAGLER_NETPLAY_RELAY_PORT:'0',EAGLER_NETPLAY_PUBLIC_NICKNAMES:'0',
            EAGLER_NETPLAY_NATIVE_UDP_ADDRESS:'127.0.0.1:'+udpPort,EAGLER_NETPLAY_NATIVE_UDP_BIND:'127.0.0.1',
            EAGLER_NETPLAY_STUN_URLS:'',EAGLER_NETPLAY_TURN_URLS:'',EAGLER_NETPLAY_SWARM_CONTROL_URL:'ws://127.0.0.1:1/'});
        relay.stderr.pipe(process.stderr,{end:false});
        createInterface({input:relay.stdout}).on('line',line=>{
            if (inputStall && line.startsWith('ROUTE room='+room+' run='+serial+' mode=native-udp')) udpRun=serial;
            endpoint ??= /listening (ws:\/\/127\.0\.0\.1:\d+)/.exec(line)?.[1];
        });
        await wait(()=>endpoint,'local relay');
        const [host] = peers;
        for (const p of peers) {
            p.lobby=connect(p,p.seat?'join':'create');
            await wait(()=>p.lobby.state,'lobby connection');
            p.lobby.send({type:'take-seat',seat:p.seat,loadout:p.loadout,nativeRuntime:p.seat!==webSeat?.seat});
            await wait(()=>p.lobby.state.room.seats[p.seat]?.clientId===p.client,'seat assignment');
        }
        for (const p of peers) p.lobby.send({type:'set-ready',ready:true,nativeRuntime:p.seat!==webSeat?.seat,runtimeGeneration:generation});
        await wait(()=>peers.every(p=>host.lobby.state.room.seats[p.seat]?.ready),'all players ready');
        host.lobby.send({type:'start',adonisMode:0});
        await wait(()=>peers.every(p=>p.lobby.start),'start');
        serial=host.lobby.start.serial;
        for (const p of nativePeers) launch(p,p.lobby.start.room,generation,env);
        if(webSeat) {
            const p=peers[webSeat.seat];
            const query=new URLSearchParams({room,run:serial,member:p.member,player:p.seat,players,runtimeGeneration:generation});
            web=await webSeat.start({game,seat:p.seat,archive,room:p.lobby.start.room,generation,
                url:endpoint+'/?'+query,progress:frame=>p.frame=frame,fail});
        }
        await handoff(nativePeers);
        await wait(()=>peers.every(p=>p.frame>=(webSeat?.minimumFrames??120)),'active gameplay',gameplayTimeout);
        if (inputStall) {
            assert.equal(udpRun,serial,'Expected a native UDP route for the current run');
            await interrupt(false);
        }
        if (spectatorProgress) await visit(generation,env);
        if (webSeat?.watch) await visit(generation,env,webSeat.watch);

        if (restartProgress) {
            host.send({type:'restart-request',serial});
            const vote=await wait(()=>peers.every(p=>p.vote?.status==='voting') && host.vote,'restart vote');
            for (const p of peers) {
                assert.equal(p.vote.id,vote.id);
                p.send({type:'restart-vote',serial,id:vote.id,accept:true});
            }
            await wait(()=>peers.every(p=>p.nextRun===serial+1),'relay restart',15000);
            ++serial;
            await wait(()=>peers.every(p=>p.resumed===serial),'native restart');
            await wait(()=>peers.every(p=>p.frame>=120),'restarted gameplay',gameplayTimeout);
            console.log(game, 'restarted run',serial,'frames',...peers.map(p=>p.frame));
        }

        // SDL handles SIGTERM as a quit request. All other players must return without a signal.
        assert.ok(peers.every(p=>!p.done));
        const departing=exitSeat===0?'host':exitSeat===1?'guest':'seat '+exitSeat;
        if(webSeat) {
            await web.check();
            await web.close();
            const p=peers[exitSeat];
            p.done=true;
            p.back=p.lobby;
            p.back.send({type:'run-returned',serial});
        } else if (settlement) await finishResults();
        else if (inputStall) await interrupt(true);
        else assert.ok(peers[exitSeat].proc.kill('SIGTERM'));
        await wait(()=>peers.every(p=>p.done),'normal exit after '+departing+' departure',15000);
        for (const p of nativePeers) {
            returned(p);
            p.back.send({type:'run-returned',serial});
        }
        await wait(()=>peers.every(p=>p.back.state.room.phase==='lobby' &&
            peers.every(q=>{ const seat=p.back.state.room.seats[q.seat]; return seat?.clientId===q.client && !seat.offline; })),'all original seats');
        for (const p of nativePeers) checkSave?.(p.save);
        console.log(game, 'frames', ...peers.map(p=>p.frame), departing+' left first, all games exited normally and returned their seats');
    } finally {
        await web?.close();
        for (const socket of sockets) socket.terminate();
        const closing = [...children].map(child=>once(child,'close'));
        for (const child of children) child.kill('SIGKILL');
        await Promise.allSettled(closing);
        rmSync(work,{recursive:true,force:true});
    }
}
