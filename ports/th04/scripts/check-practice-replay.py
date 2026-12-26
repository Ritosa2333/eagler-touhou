"""Run after build-eagler.mjs. Record normal Extra via Practice, then use a new Chrome process."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright


class Site(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.mjs': 'text/javascript'}

    def log_message(self, *args):
        pass


def launch(pw, url):
    browser = pw.chromium.launch(channel='chrome', args=['--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required'])
    page = browser.new_page()

    def controlled_clock(route):
        response = route.fetch()
        body = response.text().replace('requestAnimationFrame(frame)', '(window.advance=frame,0)')
        body = body.replace('if(mp&&!options.replayViewer){', 'window.engine=m; if(mp&&!options.replayViewer){', 1)
        route.fulfill(response=response, body=body)

    page.route('**/managed-shell.mjs', controlled_clock)
    page.on('pageerror',lambda error: print(error,flush=True))
    page.add_init_script("""window.__eaglerPrepareManagedRuntimeDataV1=async()=>({
        buffer:await (await fetch('../content/th04.data')).arrayBuffer()});
        addEventListener('message', e=>{
            if(e.data?.event==='ready')for(const command of ['configure','launch'])
                postMessage({game:'th04',epoch:1,protocol:'eagler-touhou/1',command,options:{}},location.origin);
        });""")
    page.goto(url)
    page.wait_for_function("window.engine && !!window.advance")
    page.evaluate("""()=>{
        const m=engine;
        window.path='/savesth04/replay/normal.rpy';
        window.replay=(op,...args)=>m.ccall('th05_replay_'+op,'number',
            ['string',...args.map(()=>'number')],[path,...args]);
        window.read=k=>m._th04_local_state(0,k);
        window.run=live=>{
            const states=[];
            for(let i=0;i<2200 && read(12)<1300;i++){
                const frame=read(12)+1;
                if(live)m._th05_key(88,+(frame>=442 && (frame-442)%10===0));
                if(!m._th05_tick(0))throw Error('tick failed');
                if(read(12)>=0)states.push([12,6,3,0,1,4,10].map(read));
            }
            return states;
        };
    }""")
    return browser, page


def check(pw, url):
    browser, page = launch(pw, url)
    data, live = page.evaluate("""()=>{
        const m=engine;
        let now=performance.now();
        advance(now);
        function ticks(n){
            const target=m._th05_ticks()+n;
            for(let i=0;i<6*n+30 && m._th05_ticks()<target;i++)advance(now+=5);
            if(m._th05_ticks()!==target)throw Error('clock stalled '+[target,m._th05_ticks(),m._th05_scene()]);
        }
        function press(code,n=4){
            for(const down of [true,false]){
                dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{code,bubbles:true}));
                ticks(down?2:n);
            }
        }
        if(m._th05_scene()===1)press('KeyZ');
        ticks(280);
        // Practice, Reimu A, Extra, normal mode, Start.
        press('ArrowDown');press('ArrowDown');press('KeyZ',60);
        press('KeyZ',32);press('KeyZ',32);
        press('ArrowUp');press('KeyZ',15);
        press('ArrowDown');press('ArrowRight');press('ArrowUp');
        press('KeyZ',1);
        for(let i=0;i<100 && m._th05_scene()!==4;i++)ticks(1);
        if(m._th05_scene()!==4)throw Error('Practice did not start: '+m._th05_scene());
        const states=run(true);
        if(!replay('save'))throw Error('recording failed');
        return [Array.from(m.FS.readFile(path)),states];
    }""")
    browser.close()
    print('Frame, lives, Bombs:', [live[i][:3] for i in (441, 902, 1270)])
    assert data[44]==4 and data[52]==1 and data[59]
    assert b'TPC5\x06\0\0\0\0\0\0\0' in bytes(data)
    browser, page = launch(pw, url)
    played = page.evaluate("""data=>{
        engine.FS.writeFile(path,new Uint8Array(data));
        if(!replay('validate') || !replay('open',6))throw Error('replay failed');
        return run(false);
    }""",data)
    browser.close()
    assert len(live)==len(played)==1301, (len(live),len(played))
    for i, (a,b) in enumerate(zip(live,played)):
        assert a==b and a[0]==i, (i,a,b)
    assert live[441][1:3]==[8,8] and live[902][1:3]==[8,5] and live[1270][1]==8
    print('Normal Extra: 1301 frames matched, including respawn and three Bombs')


root=Path(__file__).resolve().parents[1]
with ThreadingHTTPServer(('127.0.0.1',0),partial(Site,directory=root)) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever,daemon=True).start()
    try:
        check(pw,f'http://127.0.0.1:{server.server_port}/build-eagler/th04.html?runtimeEpoch=1')
    finally:
        server.shutdown()
