from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

# Run after package-managed.mjs. Compare the native game's audio commands,
# including frame and order, with and without a late second player's Bomb.
# Check both guests' playfields after rolling back across P1's Bomb.
root = Path(__file__).resolve().parents[1]
class RuntimeHandler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map,
                      '.mjs': 'text/javascript', '.js': 'text/javascript', '.wasm': 'application/wasm'}


handler = partial(RuntimeHandler, directory=root)
with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(channel='chrome', args=['--enable-unsafe-swiftshader'])
    page = browser.new_page()
    page.goto(f'http://127.0.0.1:{server.server_port}/build-eagler/')
    result = page.evaluate("""async()=>{
        const {default:factory}=await import('./th04.mjs');
        const {fontCells}=await import('./font-cells.mjs');
        const {installAssets,decodeContent}=await import('./data.mjs');
        const {start,roomTick,predictedWorld}=await import('./managed-room.mjs');
        const assets=await decodeContent(await (await fetch('../content/th04.data')).arrayBuffer());
        async function run(rollback,seat=0,scenario=''){
            const events=[];
            let at=-1;
            const audio={measure:()=>-1,akyuAvailable:false};
            for(const method of ['bank','song','select','action','sound','focus'])
                audio[method]=(...args)=>events.push([at,method,...args]);
            const canvas=document.createElement('canvas');
            canvas.id='canvas';
            document.body.replaceChildren(canvas);
            canvas.width=640;canvas.height=400;
            const m=await factory({canvas,eaglerAudio:audio,eaglerError:message=>{throw Error(message);}});
            m.eaglerFontCells=await fontCells();
            m.FS.mkdirTree('/savesth04/replay');
            installAssets(m,assets);
            if(!m._th05_initialize())throw Error('init');
            start(m,scenario==='boss'?[3,1,5,2,0,318,0,0,0]:[3,1,2,3,0,17904,0,2,1],seat);
            events.length=0;
            const world=predictedWorld(m,3,seat);
            if(scenario==='stages'){
                // Force wrong full-window predictions across midboss creation,
                // defeat, dialogue and the transition to the next stage.
                const hashes=[],blink=[];
                const gl=canvas.getContext('webgl');
                const text=new Uint8Array(208*16*4);
                let restores=0;
                const row=f=>[32|512|(f%127<60?4:8)|(f%860===280?16:0),
                    32|(f%700===256?16:0),32|(f%989===12?16:0)];
                for(at=0;at<15500;){
                    let end=at;
                    if(rollback&&world.canPredict()){
                        while(end<Math.min(at+6,15500)&&world.canPredict())
                            world.step(end++,[0,0,0],true);
                        world.restore(at);
                        ++restores;
                    }else end++;
                    for(;at<end;at++){
                        if(world.step(at,row(at),false))throw Error('early exit at '+at);
                        if(at%120===0)hashes.push(world.hash());
                        // Draw through the first midboss shake while all six
                        // snapshot slots are reused. A stale texture fails here.
                        const settlement=at>=9536&&at<9664&&at%4===0;
                        if(at%200===0 || (at>=3800&&at<3900) || settlement){
                            world.draw(1);
                            if(settlement){
                                gl.readPixels(128,72,208,16,gl.RGBA,gl.UNSIGNED_BYTE,text);
                                let yellow=0;
                                for(let i=0;i<text.length;i+=4)
                                    if(text[i]===255&&text[i+1]===255&&!text[i+2])yellow++;
                                blink.push(yellow);
                            }
                            const error=gl.getError();
                            if(error)throw Error('WebGL '+error+' at '+at+' seat '+seat);
                        }
                    }
                }
                const stage=m._th04_stage_index(),hash=world.hash();
                m._th05_shutdown();
                return {stage,hash,hashes,restores,blink};
            }
            if(seat){
                const gl=canvas.getContext('webgl');
                const readPlayfield=()=>{
                    const pixels=new Uint8Array(384*368*4);
                    gl.readPixels(32,16,384,368,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
                    if(gl.getError())throw Error('playfield readback');
                    return pixels;
                };
                if(scenario==='boss'){
                    const flashes=[[72423,3],[72424,0],[75657,1],[75659,3],[75671,2]];
                    const isReducedFlashPixel=(rgba,i)=>rgba[i]===255&&rgba[i+1]===209&&rgba[i+2]===209;
                    const rows=[];
                    for(const [frame,expected] of flashes){
                        while(at<frame){
                            ++at;
                            const input=[0,1,2].map(k=>{
                                const x=m._th04_local_state(k,0);
                                const bomb=m._th04_local_state(k,5)>32&&m._th04_local_state(k,3)>0;
                                return 32|512|(x<191?8:x>193?4:0)|(bomb?16:0);
                            });
                            const sample=frame-at<6;
                            if(world.step(at,input,sample))throw Error('early exit at '+at);
                            rows[at%6]=input;
                            if(sample)world.draw(1);
                        }
                        const first=readPlayfield(),hash=world.hash();
                        let sides=0;
                        for(let i=0;i<first.length;i+=4)
                            if(isReducedFlashPixel(first,i))
                                sides|=i/4%384<192?1:2;
                        if(sides!==expected)throw Error('boss flash '+sides+' at '+at);
                        world.draw(1,true);
                        if(readPlayfield().some((v,i)=>first[i]!==v))throw Error('boss redraw at '+at);
                        world.restore(at-5);
                        for(let i=at-5;i<=at;i++)world.step(i,rows[i%6],true);
                        world.draw(1,true);
                        if(world.hash()!==hash||readPlayfield().some((v,i)=>first[i]!==v))
                            throw Error('boss rollback at '+at);
                    }
                    m._th05_shutdown();
                    return flashes.length;
                }
                const row=i=>[32|(i===257?16:0)|(i>=175?(Math.floor(i/30)%2?4:8):0),0,0];
                const firstRollback=190;
                for(at=0;at<500;at++){
                    if(rollback && at>firstRollback){
                        world.restore(at-5);
                        for(let i=at-5;i<at;i++)world.step(i,row(i),true);
                    }
                    world.step(at,row(at),rollback);
                    const redraw=rollback&&at===firstRollback;
                    world.draw(redraw?0.25:1);
                    if(redraw){
                        const x=m._th04_local_state(0,19);
                        if(x<0||x===16*m._th04_local_state(0,0))throw Error('expected remote smoothing');
                        const first=readPlayfield();
                        world.restore(at-5);
                        for(let i=at-5;i<=at;i++)world.step(i,row(i),true);
                        world.draw(0.25,true);
                        if(m._th04_local_state(0,19)!==x)throw Error('remote moved on same-frame redraw');
                        if(readPlayfield().some((v,i)=>first[i]!==v))throw Error('motion advanced on same-frame redraw');
                    }
                    if(at>=5)world.confirm(at-5);
                }
                m._th05_present();
                const pixels=readPlayfield();
                let lit=0;
                for(let i=0;i<pixels.length;i+=4)if(pixels[i]|pixels[i+1]|pixels[i+2])++lit;
                const hash=world.hash(),bombs=m._th04_local_state(0,3);
                m._th05_shutdown();
                return {lit,hash,bombs};
            }
            const row=i=>[32,i===257?16:0,0];
            for(let base=0;base<440;base+=5){
                if(!rollback){
                    for(at=base;at<base+5;at++)roomTick(m,row(at),false);
                    continue;
                }
                const before=events.length;
                for(let i=base;i<base+5;i++)
                    world.step(i,i===197?[32,16,0]:i===257?[32,0,0]:row(i),true);
                if(events.length!==before)throw Error('speculative audio');
                for(at=base;at<base+2;at++)world.confirm(at);
                const prefix=events.length;
                world.restore(base+2);
                for(let i=base+2;i<base+5;i++)world.step(i,row(i),true);
                if(events.length!==prefix)throw Error('audio during restore');
                for(;at<base+5;at++)world.confirm(at);
            }
            const bombs=m._th04_local_state(1,3);
            m._th05_shutdown();
            return {events,bombs};
        }
        const exact=await run(false),corrected=await run(true);
        if(JSON.stringify(exact)!==JSON.stringify(corrected)){
            const i=exact.events.findIndex((e,i)=>JSON.stringify(e)!==JSON.stringify(corrected.events[i]));
            throw Error(JSON.stringify([i,exact.events[i],corrected.events[i],exact.bombs,corrected.bombs]).slice(0,300));
        }
        if(exact.bombs!==2||!exact.events.some(e=>e[1]==='sound'))throw Error('no Bomb or sound');
        const reference=await run(false,1);
        if(!reference.lit)throw Error('empty reference playfield');
        for(const seat of [1,2]){
            const guest=await run(true,seat);
            if(guest.bombs!==2||guest.hash!==reference.hash||guest.lit<reference.lit*.95)
                throw Error(JSON.stringify({seat,reference,guest}));
        }
        const baseline=await run(false,1,'stages'),late=await run(true,2,'stages');
        if(new Set(baseline.blink).size<2||baseline.blink.join()!==late.blink.join())
            throw Error('settlement blink '+JSON.stringify([baseline.blink,late.blink]));
        const mismatch=baseline.hashes.findIndex((h,i)=>h!==late.hashes[i]);
        if(mismatch>=0||baseline.hash!==late.hash||late.stage<1||baseline.stage!==late.stage)
            throw Error(JSON.stringify({mismatch,stage:late.stage,hash:late.hash,expected:baseline.hash}));
        const bossFrames=await run(true,1,'boss');
        return {bossFrames,longRunRestores:late.restores,frames:440,restores:88,bombs:exact.bombs,events:exact.events.length,
            types:[...new Set(exact.events.map(e=>e[1]))]};
    }""")
    print(result)
    browser.close()
    server.shutdown()
