from playwright.sync_api import sync_playwright
import os
import json
route=os.getenv('TH04_ROUTE')
seconds=int(os.getenv('TH04_SECONDS','15'))
touch=bool(os.getenv('TH04_TOUCH'))
challenge=bool(os.getenv('TH04_CHALLENGE'))

def check_drags(frames):
    gestures=[]
    for f,(dx,dy) in zip(frames,[(100,-40),(-30,-90),(-110,-25)]):
        assert f.evaluate("window.__eaglerPC98Options().netplayDisableCheatMovement")
        box=f.locator("canvas").bounding_box()
        x,y=box['x']+box['width']/2,box['y']+box['height']/2
        client=f.page.context.new_cdp_session(f.page)
        start=f.evaluate("window.__th04PeerTransport.timing()")
        client.send("Input.dispatchTouchEvent",dict(type="touchStart",touchPoints=[dict(x=x,y=y)]))
        client.send("Input.dispatchTouchEvent",dict(type="touchMove",touchPoints=[
            dict(x=x+dx*box['width']/640,y=y+dy*box['height']/400)]))
        gestures.append((f,client,start,dx,dy))
    frames[0].page.wait_for_timeout(160)
    for f,client,start,dx,dy in gestures:
        client.send("Input.dispatchTouchEvent",dict(type="touchEnd",touchPoints=[]))
        f.wait_for_function("n=>window.__th04PeerTransport.timing().frame>=n",arg=start['frame']+3)
        end=f.evaluate("window.__th04PeerTransport.timing()")
        a,b=end['x']-start['x'],end['y']-start['y']
        print("drag",dx,dy,"moved",a,b,flush=True)
        assert 0<a*dx+b*dy<dx*dx+dy*dy and abs(a*dy-b*dx)<=abs(dx)+abs(dy)
        assert a*a+b*b<=(4*(end['frame']-start['frame'])+1.5)**2

def measure(frames):
    for f in frames:
        f.evaluate("""()=>{
            const status=window.__th04PeerTransport;
            window.steps=[];window.bombAt=null;window.gameGap=0;window.rafGap=0;
            let gameAt,gameFrame,rafAt;
            function record(){
                const s=status.timing(),now=performance.now();
                if(rafAt!==undefined)rafGap=Math.max(rafGap,now-rafAt);
                rafAt=now;
                if(s.frame!==gameFrame){
                    if(gameAt!==undefined)gameGap=Math.max(gameGap,now-gameAt);
                    gameAt=now;gameFrame=s.frame;
                }
                if(steps.length&&s.bombs[1]<steps[0].bombs[1])window.bombAt??=performance.timeOrigin+performance.now();
                if(s.confirmed!==steps.at(-1)?.confirmed)
                    steps.push({...s,t:performance.timeOrigin+performance.now(),delay:window.__eaglerNetplayInputDelayFrames});
                requestAnimationFrame(record);
            }
            record();
        }""")
    frames[1].focus('canvas')
    if os.getenv('TH04_DEATHBOMB'):
        frames[1].wait_for_function("""()=>{const v=window.__th04PeerTransport.timing().death[1];
            return v>=36&&v<=39}""",timeout=60000)
        before=frames[1].evaluate("window.__th04PeerTransport.timing()")
        print('impact',before,flush=True)
    frames[1].page.evaluate("window.addEventListener('keydown',()=>window.pressed=performance.timeOrigin+performance.now(),{capture:true,once:true})")
    pressed=frames[1].page.evaluate('performance.timeOrigin+performance.now()')
    frames[1].page.keyboard.press('x',delay=110)
    if os.getenv('TH04_DEATHBOMB'):
        for f in frames:
            f.wait_for_function("frame=>window.__th04PeerTransport.timing().checkedFrame>frame+60",arg=before['frame'])
            after=f.evaluate("window.__th04PeerTransport.timing()")
            print('deathbomb',after,flush=True)
            assert after['lives'][1]==before['lives'][1] and after['bombs'][1]==before['bombs'][1]-1
            assert after['death'][1]==0
    for k in range(seconds):
        frames[0].page.keyboard.press('ArrowLeft' if k%2 else 'ArrowRight',delay=150)
        frames[0].page.wait_for_timeout(850)
    results=[]
    for i,f in enumerate(frames):
        s=f.evaluate("""async()=>{
            const paths=[];
            for(const {pc,channel} of window.__th04PeerTransport.peers.values()){
                if(window.__eaglerNetplayTransport==='relay'){paths.push(['relay']);continue;}
                const stats=await pc.getStats();
                const pair=stats.get([...stats.values()].find(x=>x.selectedCandidatePairId).selectedCandidatePairId);
                const local=stats.get(pair.localCandidateId),remote=stats.get(pair.remoteCandidateId);
                paths.push([local.relayProtocol||'direct',remote.candidateType,Math.round(pair.currentRoundTripTime*1000),channel.transportStats.fastReceived]);
            }
            const a=steps[0],b=steps.at(-1),gaps=steps.slice(1).map((x,i)=>x.t-steps[i].t).sort((a,b)=>a-b);
            return {paths,gameGap,rafGap,fps:(b.confirmed-a.confirmed)*1000/(b.t-a.t),confirmed:b.confirmed,checked:b.checkedFrame,
                waits:b.waits-a.waits,delay:b.delay,maxGap:gaps.at(-1),p99:gaps[Math.floor(gaps.length*.99)],
                stalls:steps.slice(1).filter((x,i)=>x.t-steps[i].t>=100&&x.waits>steps[i].waits).length,
                corrections:b.corrections-a.corrections,bomb:window.bombAt};
        }""")
        s['bombMs']=round(s['bomb']-(frames[1].page.evaluate("window.pressed") or pressed))
        del s['bomb']
        print('TH04',i,json.dumps(s),flush=True)
        assert s['delay']==0 and (i!=1 or s['bombMs']<100),s
        assert len(s['paths'])==2 and all(a[0]==route for a in s['paths'])
        if route in ('udp','tcp','tls'):
            assert all(a[1]=='relay' and a[3]>0 for a in s['paths'])
        results.append(s)
    assert all(s['confirmed']-s['checked']<240 and s['fps']>=55 and s['maxGap']<100 for s in results)
base=os.environ.get("PC98_LAUNCHER_URL","http://127.0.0.1:18414/")
with sync_playwright() as pw:
    b=pw.chromium.launch(channel="chrome",args=["--enable-unsafe-swiftshader","--autoplay-policy=no-user-gesture-required","--disable-background-timer-throttling","--disable-renderer-backgrounding","--disable-backgrounding-occluded-windows"])
    pages=[]
    def openpage(url):
        p=b.new_page(viewport={"width":1400,"height":900},has_touch=touch)
        if touch:
            p.add_init_script("""localStorage.setItem('eagler-touhou-touch-options-v1',
                JSON.stringify({touchMovementMode:'touch',touchSensitivity:100}))""")
        pages.append(p)
        p.set_default_timeout(30000 if route else 9500)
        if route=='relay':
            p.add_init_script("if(window!==parent)window.RTCPeerConnection=undefined")
        delay=float(os.getenv('TH04_SEND_DELAY',0))
        if delay:
            jitter=float(os.getenv('TH04_SEND_JITTER',0))
            # Delay data-channel writes, keeping reliable messages in order.
            p.add_init_script("""(()=>{
                const send=RTCDataChannel.prototype.send, due=new WeakMap();
                RTCDataChannel.prototype.send=function(data){
                    if(!this.label.startsWith('th04-inputs'))return send.call(this,data);
                    const now=performance.now(), at=Math.max(due.get(this)||0,now+%f+%f*(Math.random()*2-1));
                    if(this.ordered)due.set(this,at);
                    setTimeout(()=>{if(this.readyState==='open')send.call(this,data)},at-now);
                };
            })()"""%(delay,jitter))
        p.on("pageerror",lambda e: print("error",e,flush=True))
        p.on("console",lambda m: print(m.text[:250],flush=True) if m.type=="error" or m.text.startswith("event:") else None)
        p.on("response",lambda r: print(r.status,r.url[:150],flush=True) if r.status>=400 else None)
        p.add_init_script("""addEventListener("message",e=>{if(e.data?.protocol==="eagler-touhou/1"&&(e.data.error||["first-frame","ready"].includes(e.data.event)))console.log("event:"+JSON.stringify(e.data).slice(0,300))})""")
        p.add_init_script("""addEventListener('message',e=>{if(e.data?.spectatorPlayback)window.playback=e.data.spectatorPlayback})""")
        if os.getenv('TH04_AUDIO'):
            p.add_init_script("""if(window!==parent){
                const connect=AudioWorkletNode.prototype.connect;
                window.channels=[];
                AudioWorkletNode.prototype.connect=function(output,...args){
                    const meter=this.context.createAnalyser();
                    output.connect(meter);
                    channels.push({node:this,output,meter});
                    return connect.call(this,output,...args);
                };
                window.levels=()=>channels.map(c=>c.output.gain.value);
                window.peaks=async()=>{
                    const peak=[0,0],samples=new Float32Array(2048);
                    // Trigger the same EFC voice in each mix, even between enemy waves.
                    channels[1].node.port.postMessage({command:7,value:1,generation:0});
                    for(let i=0;i<15;i++){
                        await new Promise(r=>setTimeout(r,16));
                        channels.forEach(({meter},n)=>{
                            meter.getFloatTimeDomainData(samples);
                            for(const s of samples)peak[n]=Math.max(peak[n],Math.abs(s));
                        });
                    }
                    return peak;
                };
            }""")
        p.goto(url)
        p.evaluate("""setInterval(()=>{document.querySelector('#decisionDialog[open] #decisionConfirm')?.click();document.querySelector('#touchHelpClose')?.click()},100)""")
        p.wait_for_timeout(700)
        p.evaluate('document.querySelector("#firstUseNoticeDialog")?.close()')
        return p
    def install(p):
        p.locator(".game-install-dialog footer button:has(.lucide-download):not(:disabled)").click()
        p.locator(".game-install-dialog").wait_for(state="hidden")
        p.wait_for_timeout(600)
    def runtime(p):
        return next(f for f in p.frames if "th04.html" in f.url and "runtimeEpoch" in f.url)
    try:
        h=openpage(base+"lobby.html")
        h.click("#createButton")
        h.select_option("#gameSelect","th04mp")
        if touch:h.select_option("#cheatSelect","1")
        h.click("#submitRoom")
        code=h.inner_text("#mpRoomCode")
        print("room",code,flush=True)
        url=base+"?game=th04mp&mpRoom="+code+"&lobbyAction=join"
        install(h)
        h.click("#roomWorkspaceTab-game")
        h.select_option("#mpRoomPlayerCount","3")
        if challenge:
            h.click("#mpRoomChallengeToggle")
            if h.get_attribute("#mpChallengeKeepBullets","aria-checked")!="true":
                h.click("#mpChallengeKeepBullets")
        for i in range(3):
            p=openpage(url) if i else h
            if i:install(p)
            btn=p.locator(f"[data-mp-seat-drop=\"{i}\"] button").first
            if btn.is_visible() and btn.is_enabled():btn.click()
            print("seat",i,flush=True)
        for p in pages:
            if route in ('udp','tcp','tls'):
                turn=p.locator('.room-startup-routes button',has_text='TURN').first
                turn.evaluate("b=>{if(b.getAttribute('aria-pressed')!=='true')b.click()}")
                p.wait_for_function("""()=>[...document.querySelectorAll('.room-startup-routes button')]
                    .some(b=>b.textContent==='TURN'&&b.getAttribute('aria-pressed')==='true')""")
            p.evaluate("""setInterval(()=>document.querySelector('#decisionDialog[open] #decisionConfirm')?.click(),100)""")
            p.click("#mpReady")
        h.click("#mpStartGame")
        h.wait_for_timeout(4000)
        for p in pages:
            f=runtime(p)
            f.wait_for_function("window.__eaglerNetplayLanConfirmed>=130")
            print(f.evaluate("window.__th04PeerTransport.timing()"),flush=True)
        guest=pages[1]
        frame=runtime(guest)
        frame.wait_for_function("window.__th04PeerTransport.timing().stageFrame>180")
        if touch:check_drags([runtime(p) for p in pages])
        if os.getenv('TH04_AUDIO'):
            guest.click('.game-settings-toggle')
            sliders=guest.locator('.game-settings-popover .game-audio-control [role=slider]')
            for channel,key,music,effects in [(0,'Home',0,1),(1,'Home',0,0),(0,'End',1,0),(1,'End',1,1)]:
                sliders.nth(channel).press(key)
                frame.wait_for_function("([m,s])=>levels()[0]===m&&levels()[1]===s",arg=[music,effects])
                guest.wait_for_timeout(120)
                peaks=frame.evaluate("peaks()")
                print("room audio",music,effects,peaks,flush=True)
                assert [v>0.0001 for v in peaks]==[bool(music),bool(effects)],peaks
                for other in (h,pages[2]):
                    assert runtime(other).evaluate("levels()")==[1,1]
            guest.keyboard.press('Escape')
        if challenge:
            frame.focus('canvas')
            guest.keyboard.press('x',delay=120)
            for p in pages:
                f=runtime(p)
                assert f.evaluate("()=>{const o=__eaglerPC98Options();return o.netplayChallengeMode&&o.netplayChallengeKeepBullets}")
                state=f.evaluate("__th04PeerTransport.timing()")
                assert state['bombs']==[0,0,0] and state['lives']==[3,3,3],state
                replay=f.evaluate("""async()=>{
                    const {decode}=await import('./managed-replay.mjs');
                    const result=q=>new Promise((resolve,reject)=>{
                        q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
                    });
                    const name='/savesth04mp', deadline=performance.now()+15000;
                    while(performance.now()<deadline){
                        if((await indexedDB.databases()).some(db=>db.name===name&&db.version===21)){
                            const db=await result(indexedDB.open(name));
                            try{
                                const rows=await result(db.transaction('FILE_DATA').objectStore('FILE_DATA').getAll());
                                const files=rows.filter(row=>row.contents);
                                if(files.length)return files.map(row=>{
                                    const r=decode(row.contents);
                                    return [r.frames,r.rules[0],r.rules[4]];
                                });
                            }finally{db.close();}
                        }
                        await new Promise(resolve=>setTimeout(resolve,100));
                    }
                    throw Error('Timed out waiting for the first confirmed replay');
                }""")
                assert replay==[[120,3,2]],replay
            print("challenge and saved recordings passed",flush=True)
            raise SystemExit(0)
        if route:
            for p in pages:
                options=runtime(p).evaluate("""()=>{const o=window.__eaglerPC98Options();
                    return [o.netplayAdonisMode,o.netplayPredictionLimit]}""")
                assert options==[0,12],options
            measure([runtime(p) for p in pages])
            raise SystemExit(0)
        bombs=frame.evaluate("window.__th04PeerTransport.timing().bombs")
        if touch:guest.locator("#touchBomb").tap()
        else:
            frame.click("canvas")
            guest.keyboard.press("x",delay=120)
        bombs[1]-=1
        for p in pages:
            runtime(p).wait_for_function("v=>JSON.stringify(window.__th04PeerTransport.timing().bombs)===JSON.stringify(v)",arg=bombs)
        print("bombs",bombs,flush=True)
        runtime(h).wait_for_function("window.__th04PeerTransport.timing().checkedFrame>=480")
        h.screenshot(path="artifacts/room.png")
        guest.set_viewport_size({"width":390,"height":844})
        guest.wait_for_timeout(450)
        guest.screenshot(path="artifacts/room-mobile.png")
        obs=openpage(url)
        install(obs)
        obs.click("#mpSpectatorPreviewJoin")
        obs.wait_for_function("window.playback?.position>=120",timeout=30000)
        obs.screenshot(path="artifacts/watch.png")
        obs.click(".spectator-pause-button")
        obs.wait_for_function("window.playback.paused&&!window.playback.seeking")
        paused=obs.evaluate("window.playback.position")
        obs.wait_for_function("window.playback.received>window.playback.position+15")
        assert obs.evaluate("window.playback.position")==paused
        obs.click("#cooperativeSpectatorLive")
        obs.wait_for_function("p=>window.playback.following&&window.playback.position>p",arg=paused)
        print("passed",flush=True)
    except Exception as e:
        for p in pages[-2:]:
            print(p.url,p.locator("body").inner_text()[-550:],flush=True)
            p.screenshot(path="artifacts/issue.png")
        raise
    finally:b.close()
