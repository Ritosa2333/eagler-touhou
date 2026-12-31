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
import {roomRecordingCheck,verifyViewerRecordings} from './native-room-recordings.mjs';

const screenWidth=1024, screenHeight=768;

function input(display,...args) {
    return execFileSync('xdotool',args,{env:{...process.env,DISPLAY:display},
        timeout:3000,encoding:'utf8'}).trim();
}

// Explicit RTC stalls also need ImageMagick's "import" in PATH. A failed
// transport replacement can otherwise look like a successful button press.
function clickWaiting(display,pid,choice,verifyPress=false) {
    const mouse=(...args)=>input(display,...args);
    const id=mouse('search','--onlyvisible','--pid',String(pid));
    assert.match(id,/^\d+$/);
    const size=mouse('getwindowgeometry','--shell',id);
    const width=Number(/WIDTH=(\d+)/.exec(size)[1]), height=Number(/HEIGHT=(\d+)/.exec(size)[1]);
    // SDL can place part of the window outside the private Xvfb screen.
    // ImageMagick captures only the visible region, invalidating the pixel stride.
    const left=Number(/^X=(-?\d+)/m.exec(size)[1]), top=Number(/^Y=(-?\d+)/m.exec(size)[1]);
    assert.ok(width<=screenWidth && height<=screenHeight,'The game window must fit the test display');
    if (left<0 || top<0 || left+width>screenWidth || top+height>screenHeight)
        mouse('windowmove','--sync',id,'0','0');
    // The shared HUD places the button center at (454,49) on a 640x480 canvas.
    const scale=Math.min(width/640,height/480);
    const [cx,cy]=choice==='exit' ? [454,49] : choice==='confirm' ? [400,264] : [240,264];
    const x=Math.round((width-640*scale)/2+cx*scale), y=Math.round((height-480*scale)/2+cy*scale);
    mouse('windowfocus',id,'mousemove','--window',id,String(x),String(y),'sleep','0.2');
    if (!verifyPress) return mouse('mousedown','1','sleep','0.2','mouseup','1');
    const picture=()=>{
        const image=execFileSync('import',['-silent','-window',id,'-depth','8','rgb:-'],
            {env:{...process.env,DISPLAY:display},timeout:5000,maxBuffer:width*height*3+4096});
        assert.equal(image.length,width*height*3,'Expected one RGB image of the game window');
        return image;
    };
    const before=picture();
    mouse('sleep','0.3');
    const hover=picture();
    mouse('mousedown','1','sleep','0.3');
    try {
        const down=picture();
        // Measure just inside the button, with an equally sized control area
        // on the static part of the same banner to reject scene transitions.
        const dx=Math.round(36*scale), dy=Math.round(13*scale);
        const changed=(center,other)=>{
            let pixels=0;
            for(let row=y-dy; row<y+dy; ++row) for(let col=center-dx; col<center+dx; ++col) {
                const i=3*(row*width+col);
                if (Math.abs(hover[i]-other[i])>8 || Math.abs(hover[i+1]-other[i+1])>8 ||
                    Math.abs(hover[i+2]-other[i+2])>8) ++pixels;
            }
            return pixels/(4*dx*dy);
        };
        const idle=changed(x,before), button=changed(x,down), banner=changed(x-3*dx,down);
        console.log('Waiting HUD changed pixels', {idle,button,banner});
        assert.ok(idle<0.1 && button>0.5 && banner<0.1,'Expected a visible local HUD press before release');
    } finally {
        mouse('mouseup','1');
    }
}

// Uses a private relay, separate save folders and the installed game's real
// room generation. Each title supplies only its progress signal.
export async function nativeRoom({
    game, runtime, progress, setup=()=>({}), loadouts=[0,0], checkSave, challengeMode, checkRecordingSlots=false,
    spectatorProgress, gameArgs=['--limit-presentation-to-60'], gameplayTimeout=30000, exitSeat=1, restartProgress, webSeat, inputStall=false, stallRoute='native-udp', settlement,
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
    if (inputStall) {
        assert.ok(!webSeat && (players===2 || stallRoute==='rtc'),'Expected native RTC or a native UDP pair');
        assert.ok(['native-udp','rtc'].includes(stallRoute),'Expected a native room transport');
    }
    const work = mkdtempSync(join(tmpdir(),game+'-room-'));
    const peers = loadouts.map((loadout,seat)=>({loadout,seat,client:'fixture-player-'+seat,member:'fixture-member-'+seat,frame:0}));
    const nativePeers=peers.filter(p=>p.seat!==webSeat?.seat);
    if(webSeat) {
        assert.equal(webSeat.seat,exitSeat,'The browser seat must leave first');
        assert.ok(!restartProgress,'This fixture votes through the native launcher pipe');
    }
    if (settlement) assert.ok(players===2 && !webSeat && !inputStall && !restartProgress,
        'Settlement requires two native players in one uninterrupted run');
    const pauseBeforeViewer=settlement?.pauseExit && settlement.pauseBeforeViewer;
    if (settlement?.pauseExit) {
        assert.ok(checkRecordingSlots && ['th15','th17'].includes(game));
        spectatorProgress=line=>{
            const row=/^TH(?:15|17)_VIEW (.*)$/.exec(line);
            if (row) return JSON.parse(row[1]).position;
        };
    }
    let error, endpoint, serial, web, observedRoute;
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
        if (challengeMode && intent==='create') query.set('challengeMode','1');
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
        if (challengeMode!==undefined) assert.equal(initial.challengeMode,challengeMode,'Challenge mode for '+client);
        const role = spectator ? {spectator:client} : {player:seat};
        const frameOf = spectator ? spectatorProgress : progress;
        const query = new URLSearchParams({room,member,...role,run:serial,players,runtimeGeneration:generation});
        if (initial.roomInstance) query.set('roomInstance',initial.roomInstance);
        const gameplay = endpoint+'/?'+query;
        const save = peer.save = join(work,spectator?'spectator':'seat-'+seat);
        mkdirSync(save);
        if (checkRecordingSlots && !spectator) peer.recording = roomRecordingCheck(save,runtime,seat);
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
            peer.recording?.observe(line);
            peer.frame=frameOf(line,seat)??peer.frame;
            if (settlement && (!spectator || pauseBeforeViewer)) {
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
            if (restartProgress && row.type==='start' && row.room?.restartFrom===serial && row.serial===serial+1) {
                if (challengeMode!==undefined && row.room.challengeMode!==challengeMode)
                    fail(Error('Restart changed challenge mode'));
                peer.nextRun=row.serial;
            }
            if (row.serial!==serial) return;
            if (row.type==='run-abandon-result') peer.receipt=row;
            if (row.type==='room-game-ready') peer.lobby.send({type:'prepare-room-handoff',owner:'game',serial});
            if (row.type==='room-handoff-result' && row.ok) peer.owner=row.owner;
            if (row.type==='room-handoff-ready' && row.owner==='lobby') peer.back=connect(peer,'handoff',row.ticket);
        });
        peer.send({code:'8034',run:serial,seat,client,gameplay,signal:spectator?gameplay:gameplay+'&signal=1',spectator,
            room:{runtimeGeneration:generation,difficulty:initial.difficulty,adonisMode:initial.adonisMode,
                chapterThreshold:initial.chapterThreshold,challengeMode:initial.challengeMode,
                seats:initial.seats.slice(0,players).map(s=>({loadout:s.loadout}))}});
    }
    // Stop one established peer without closing its sockets. A second
    // interruption must still allow the active player to leave via the HUD.
    async function interrupt(leave) {
        const paused=peers[(exitSeat+1)%players], active=peers[exitSeat];
        assert.ok(paused.proc.kill('SIGSTOP'));
        let frames;
        try {
            await delay(2000); // let queued inputs and progress reports drain
            frames=peers.map(p=>p.frame);
            // On RTC, leave only after the initial replacement attempt can
            // time out. The room must remain open for the user's decision.
            await delay(leave && stallRoute==='rtc' ? 21500 : 15500);
            assert.ok(peers.every(p=>!p.done && p.owner==='game'),'A stalled game returned to the lobby');
            assert.deepEqual(peers.map(p=>p.frame),frames,'Gameplay advanced without peer input');
            console.log(game,'waiting for input, frames',...frames);
            clickWaiting(active.display,active.proc.pid,'exit',leave && stallRoute==='rtc');
            await delay(400);
            assert.ok(!active.done && !active.receipt,'Opening the confirmation must not leave the game');
            clickWaiting(active.display,active.proc.pid,leave ? 'confirm' : 'cancel');
            if (leave) {
                await wait(()=>active.done,'HUD exit while the other game is stopped');
                returned(active);
                assert.ok(active.receipt?.ok && active.receipt.seat===exitSeat &&
                    active.receipt.roomInstance===peers[0].lobby.start.room.roomInstance,
                    'Expected the relay to confirm the departing player before handback');
                console.log(game,'left via waiting HUD before peer resumed');
            } else {
                await delay(400);
                assert.ok(!active.done && !active.receipt,'Cancelled departure must keep the current run');
            }
        } finally {
            paused.proc.kill('SIGCONT');
        }
        if (!leave) {
            await wait(()=>peers.every((p,i)=>p.frame>=frames[i]+120),'same run resuming after pause',gameplayTimeout);
            console.log(game,'resumed run',serial,'frames',...peers.map(p=>p.frame));
        }
    }
    async function tapKey(peer,key,ms=250) {
        input(peer.display,'keydown',key);
        await delay(ms);
        input(peer.display,'keyup',key);
    }
    async function pauseExit() {
        // Keep each edge shorter than menu auto-repeat (26 ticks at
        // 60 Hz), with a separate neutral interval for software rendering.
        const tap=async(seat,key,settle=1100)=>{
            await tapKey(peers[seat],key,330);
            await delay(settle);
        };
        // TH15 accepts menu edges from either pilot. TH17 follows P1.
        const driver=game==='th15'?1:0;
        if (!pauseBeforeViewer) {
            await wait(()=>peers.every(p=>p.frame>=320),'active combat before shared pause',gameplayTimeout);
            await tap(0,'Escape',3300);
        }
        await tap(driver,'Down');
        await tap(0,'Down');
        await tap(0,'z',5800);
        assert.ok(peers.every(p=>!p.done && !p.result),'Exited before the Yes/No decision');
        await tap(driver,'Up');
        await tap(driver,'z');
        await wait(()=>peers.every(p=>p.result>0),'confirmed pause exit',gameplayTimeout);
    }
    async function finishResults() {
        await wait(()=>peers.every(p=>p.result>0),'both result menus',300000);
        assert.equal(peers[0].result,peers[1].result,'Inconsistent end frames');
        assert.equal(peers[0].resultScore,peers[1].resultScore,'Inconsistent final scores');
        assert.ok(peers.every(p=>p.owner==='game' && !p.done && !p.back));
        console.log(game,'both players reached results at frame',peers[0].result);
        await delay(settlement.pauseExit?4000:2000);
        for (const p of [peers[exitSeat],peers[1-exitSeat]]) {
            // A peer disconnect can trigger a delayed handoff. No request
            // to return to the lobby may precede this player's own input.
            if (p.seat!==exitSeat) await delay(2000);
            assert.ok(!p.done && !p.back && p.owner==='game','The other player skipped this result menu');
            const tap=(key,ms)=>tapKey(p,key,ms);
            if (settlement.pauseExit) await p.recording.leavePause(p.result,tap,wait);
            else {
                await p.recording?.results(p.result,tap,wait);
                await settlement.finish({seat:p.seat,save:p.save,frames:p.result,tap,delay,returned:()=>p.done});
            }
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
            if (settlement?.pauseExit) await pauseExit();
            else assert.ok(!viewer.done && viewer.proc.kill('SIGTERM'));
            await wait(()=>viewer.done,'spectator return',settlement?.pauseExit?90000:15000);
            returned(viewer);
            if (settlement?.pauseExit) verifyViewerRecordings(viewer.save);
            if (pauseBeforeViewer) {
                assert.equal(viewer.result,peers[0].result,'Spectator ended on a different frame');
                assert.equal(viewer.resultScore,peers[0].resultScore,'Spectator ended with a different score');
            }
        }
        viewer.back.send({type:'leave-spectator'});
        await wait(()=>viewer.back.state?.room.spectators.every(s=>s.clientId!==viewer.client),'spectator left');
        if (settlement?.pauseExit) return;
        const before=peers.map(p=>p.frame);
        await wait(()=>peers.every((p,i)=>p.frame>before[i]),'continued gameplay after spectator exit',gameplayTimeout);
        console.log(game,watch?'Web spectator playback':'spectator playback',viewer.frame,'returned and left while players continued');
    }
    try {
        const env = {PATH:process.env.PATH,HOME:work,XDG_RUNTIME_DIR:work,SDL_VIDEODRIVER:'offscreen',
            SDL_AUDIODRIVER:'dummy',LP_NUM_THREADS:'2'};
        for (const peer of nativePeers) {
            if (!settlement && !(inputStall && peer.seat===exitSeat)) continue;
            const server=start('Xvfb',['-displayfd','1','-nolisten','tcp','-screen','0',`${screenWidth}x${screenHeight}x24`,'-noreset'],env);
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
            const prefix='ROUTE room='+room+' run='+serial+' mode=';
            if (inputStall && line.startsWith(prefix))
                observedRoute={serial,mode:line.slice(prefix.length).split(' ',1)[0]};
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
            assert.ok(host.lobby.start.room.roomInstance);
            assert.ok(peers.every(p=>p.lobby.start.room.roomInstance===host.lobby.start.room.roomInstance));
            assert.deepEqual(observedRoute,{serial,mode:stallRoute},'Unexpected current room transport');
            console.log(game,'verified',stallRoute,'route for run',serial);
            await interrupt(false);
        }
        if (pauseBeforeViewer) await pauseBeforeViewer({
            delay, tap:(seat,key,ms)=>tapKey(peers[seat],key,ms),
            waitForFrame:n=>wait(()=>peers.every(p=>p.frame>=n),'combat frame '+n,gameplayTimeout),
        });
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
        for (const p of nativePeers) {
            if (inputStall) {
                assert.equal(p.back.state.room.roomInstance,host.lobby.start.room.roomInstance);
                assert.equal(p.back.state.room.startSerial,serial);
            }
            p.recording?.verify();
            checkSave?.(p.save,p.seat,p.resultScore);
        }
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
