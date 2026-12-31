"""Run after build-eagler.mjs with Chrome and Playwright."""
import json
from functools import partial
from contextlib import ExitStack
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

class Site(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.mjs': 'text/javascript'}
    def log_message(self, *args):
        pass

root=Path(__file__).resolve().parents[1]
with ThreadingHTTPServer(('127.0.0.1',0),partial(Site,directory=root)) as server, sync_playwright() as pw, ExitStack() as cleanup:
    thread=Thread(target=server.serve_forever,daemon=True)
    thread.start()
    cleanup.callback(thread.join)
    cleanup.callback(server.shutdown)
    browser=pw.chromium.launch(channel='chrome',args=['--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required'])
    url=f'http://127.0.0.1:{server.server_port}/build-eagler/th04.html?runtimeEpoch=1'
    def launch(standalone=False, spectator=False):
        page=browser.new_page()
        def expose(route):
            response=route.fetch()
            body=response.text().replace('requestAnimationFrame(frame)','(window.advance=frame,0)').replace('if(mp&&!options.replayViewer){','window.m=m; if(mp&&!options.replayViewer){',1)
            route.fulfill(response=response,body=body)
        page.route('**/managed-shell.mjs',expose)
        if spectator:
            page.route('**/pc98-spectator-channel.mjs',lambda route:route.fulfill(
                content_type='text/javascript',body='export const createPc98SpectatorChannel=()=>window.watchChannel()'))
        page.on('console',lambda msg: print(msg.text[:180],flush=True) if msg.type=='log' else None)
        page.add_init_script("""window.__eaglerPrepareManagedRuntimeDataV1=async()=>({buffer:await (await fetch('../content/th04.data')).arrayBuffer()});
        let id=0;
        window.rpc=(command,args={})=>new Promise((resolve,reject)=>{
          const request=++id;
          function receive({data}){if(data.request!==request||data.command)return;
            removeEventListener('message',receive);data.ok?resolve(data):reject(Error(data.error));}
          addEventListener('message',receive);
          postMessage({game:'th04',epoch:1,protocol:'eagler-touhou/1',command,request,...args},location.origin);
        });
        addEventListener('message',e=>{if(e.data?.event==='ready')window.ready=true});
        window.tick=n=>{while(n--)if(!m._th05_tick(0))throw Error('tick')};
        window.file=(op,path,...args)=>m.ccall('th05_replay_'+op,'number',['string',...args.map(()=> 'number')],[path,...args]);
        window.expect=(ok,msg)=>{if(!ok)throw Error(msg)};
        """)
        if standalone:
            page.route('**/clock.mjs',lambda route: route.fulfill(response=(r:=route.fetch()),body=r.text().replace('requestAnimationFrame(frame)','0')))
            page.goto(url.split('build-eagler')[0]+'artifacts/runtime/th04.html?debug=1')
            page.set_input_files('#files',[str(root/'resources'/name) for name in ('東方幻想.郷','幻想郷ED.DAT')])
            page.click('#start',timeout=5000)
            page.wait_for_function('window.th04',timeout=5000)
            page.evaluate('window.m=th04.m')
            return page
        page.goto(url)
        page.wait_for_function('window.ready')
        page.evaluate("rpc('configure',{options:{}})")
        return page
    # Enter the room from a saved solo game, without a Launcher locale override.
    story=json.loads((root/'portable/StoryText.json').read_text(encoding='utf8'))
    first_box=story['D00-0'][1].splitlines()
    page=launch()
    page.evaluate("""async()=>{
        await rpc('configure',{language:'lang_zh-hans',options:{}});
        await rpc('launch');
        await rpc('sync');
    }""")
    for replay in (False,True):
        page.goto(url+'&runtimeVariant=multiplayer')
        page.wait_for_function('window.ready')
        page.evaluate("""async ([replayViewer,expected])=>{
            const options={netplayPlayer:2,replayViewer};
            await rpc('configure',{language:'ja',options});
            await rpc('prepare-room');
            const {start,roomTick,sampleInput}=await import('./managed-room.mjs');
            const {managedInput}=await import('./managed-input.mjs');
            const input=managedInput({game:'th04',epoch:1,active:()=>true,options:()=>options,scene:()=>1});
            window.__eaglerGamepadMapping={...__eaglerGamepadInputBridge,enabled:()=>true,clear(){},
                sample:slot=>slot===0?1|128|256:0};
            expect(sampleInput(input)===(32|8|512),'P3 local pad: fire, right and skip');
            start(m,[3,1,5,2,0,17904,0,2,1],2);
            const dialog=()=>m._th04_local_state(0,13);
            for(let i=0;i<9300&&!dialog();i++)roomTick(m,[0,0,0],false);
            expect(dialog(),'missing first dialogue');
            const lines=[],raster=m.eaglerFontCells.raster;
            m.eaglerFontCells.raster=(pixels,text,...args)=>{lines.push(text);return raster(pixels,text,...args)};
            for(let i=0;i<275;i++)roomTick(m,[0,0,0],i===274);
            expect(expected.every(line=>lines.includes(line)),'wrong room dialogue: '+JSON.stringify(lines));
        }""",[replay,first_box])
    page.close()
    page=launch()
    data=page.evaluate("""async()=>{
        await rpc('launch');
        const {start}=await import('./managed-room.mjs');
        start(m,[1,1,2,2,0,318,3,0,0],0);
        const path='/savesth04/replay/sample.rpy';
        m._th05_key(90,1);
        const samples=[];
        for(const n of [8,700,1400,1500]){
            for(let i=0;i<2000&&m._th04_local_state(0,12)<n-1;i++)tick(1);
            expect(file('save',path),'save');
            const bytes=m.FS.readFile(path),view=new DataView(bytes.buffer);
            console.log('record '+[n,view.getUint32(340,true),view.getUint32(284,true)*10]);
            expect(view.getUint32(340,true)===n&&(!samples.length||view.getUint32(284,true)>0),'snapshot');
            samples.push(Array.from(bytes));
        }
        return samples;
    }""")
    page.close()
    page=launch()
    page.evaluate("""async data=>{
        await rpc('list');
        const paths=['replay/REPLAY07.RPY','replay/练习/replay09.rpy','replay/Easy runs/replay10.rpy'];
        for(const path of paths){
            let rejected=false;
            try{await rpc('write',{path,bytes:data[0].slice(0,342)})}catch{rejected=true}
            expect(rejected,'invalid replay accepted '+path);
            await rpc('write',{path,bytes:data[0]});
            expect(file('validate','/savesth04/'+path),'cold validate');
            expect(JSON.stringify((await rpc('read',{path})).bytes)===JSON.stringify(data[0]),'readback');
        }
        const list=await rpc('list');
        expect(paths.every(path=>list.files.some(f=>f.path===path)),'listing');
        await rpc('launch');
        const {viewer}=await import('./managed-replay.mjs');
        const store={read:p=>m.FS.readFile('/savesth04/'+p)};
        const api=viewer({m,store,mp:false,audio:{focus(){}},emit(){},fail:e=>{throw e}});
        for(const bytes of data){
            const path=paths[1];
            await rpc('write',{path,bytes});
            const {description:d}=await api.playback({action:'inspect',path});
            const score=new DataView(new Uint8Array(bytes).buffer).getUint32(284,true)*10;
            expect(d.character===1&&d.shot===1&&d.stages[0].score===score,'metadata '+JSON.stringify(d));
        }
        for(const score of [8150,28480]){
            const bytes=new Uint8Array(data[2]);
            new DataView(bytes.buffer).setUint32(284,score/10,true);
            await rpc('write',{path:paths[0],bytes:Array.from(bytes)});
            const {description:d}=await api.playback({action:'inspect',path:paths[0]});
            expect(d.shot===1&&d.stages[0].score===score,'score scale');
        }
        api.stop();
        const path='/savesth04/replay/demo.rpy';
        m.FS.writeFile(path,new Uint8Array(data[1]));
        const play=()=>{
          expect(file('open',path,0),'open');
          const states=[];
          for(let n=0;n<550;n++){
            tick(1);
            if(n===249||n===549)states.push([m._th05_input_scene(),m._th05_replay_frame(),m._th04_local_state(0,2)]);
          }
          return states;
        };

        for(let i=0;i<4000&&m._th05_input_scene()!==14;i++)tick(1);
        expect(m._th05_input_scene()===14,'demo '+m._th05_input_scene());
        const after=play(),normal=play();
        console.log('demo '+JSON.stringify([after,normal]));
        expect(JSON.stringify(after)===JSON.stringify(normal)&&after[1][0]===4&&after[0][1]===250&&after[1][1]===550,'demo takeover');
        const revision=bytes=>new TextDecoder('latin1').decode(bytes).indexOf('TSH5')+4;
        const old=m.FS.readFile(path),offset=revision(old);
        expect(offset>3&&old[offset]===5,'new combat revision');
        old[offset]=4;
        m.FS.writeFile(path,old);
        play();
        const {start}=await import('./managed-room.mjs');
        start(m,[1,1,2,2,0,318,3,0,0],0);
        tick(120);
        expect(file('save',path),'save after replay');
        const saved=m.FS.readFile(path);
        expect(saved[revision(saved)]===5,'legacy combat leaked into new run');
    }""",data)
    page.close()
    for standalone in (False,True):
        page=launch(standalone)
        page.evaluate("""async standalone=>{
            if(!standalone)await rpc('launch');
            document.querySelector('canvas').focus();
            let now=performance.now();
            if(!standalone)advance(now);
            const steps=n=>{
                if(standalone)return tick(n);
                const end=m._th05_ticks()+n;
                for(let i=0;i<6*n+50&&m._th05_ticks()<end;i++)advance(now+=5);
                expect(m._th05_ticks()===end,'clock');
            };
            const press=async(code,keyCode,down)=>{
                if(standalone)window.dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{code,keyCode,bubbles:true}));
                else await rpc('keyboard',{code,keyCode,down});
            };
            const tap=async(code,key)=>{await press(code,key,true);steps(2);await press(code,key,false);steps(9)};
            await tap('KeyZ',90);steps(280);
            await tap('ArrowUp',38);await tap('ArrowUp',38);await tap('KeyZ',90);
            for(const c of 'BADAPPLE')await tap('Key'+c,c.charCodeAt(0));
            m._th05_save();
            const cfg=m.FS.readFile('/savesth04/th04_game.cfg');
            expect(cfg.at(-2)===1,'unlock '+standalone);
            await tap('Escape',27);await tap('KeyR',82);steps(60);
            expect(m._th05_scene()===6,'R scene '+m._th05_scene());
            expect(m._th04_launch_room(1,318,0,0,0,0),'start');
            for(let i=0;i<300&&m._th04_local_state(0,12)<0;i++)tick(1);
            const masks=[];
            for(const [code,key] of [['Space',32],['Numpad7',103],['ControlLeft',17],['KeyJ',74],['KeyK',75]]){
                await press(code,key,true);steps(1);await press(code,key,false);steps(1);
            }
            const path='/savesth04/replay/key.rpy';
            expect(file('save',path),'keys save');
            const bytes=m.FS.readFile(path),view=new DataView(bytes.buffer);
            for(let i=1;i<=9;i+=2)masks.push(view.getUint16(344+i*2,true));
            console.log('keys '+[standalone,...masks]);
            expect(masks.join()==='32,256,128,32,16','masks');
        }""",standalone)
        page.close()
    page=launch(spectator=True)
    page.evaluate("""async()=>{
        await rpc('launch');
        const {start,roomTick,tick:soloTick,watchRoom}=await import('./managed-room.mjs');
        const {viewer,encode,decode}=await import('./managed-replay.mjs');
        const header={game:'04',version:3,players:2,tickMs:1000/56,spectatorInputOnly:true,rules:[2,1,2,2,0,318,0,0,0]};
        const rows=Array.from({length:131},(_,i)=>[i>=90?8:0,0,0]);
        const canvas=document.querySelector('canvas');
        const image=()=>canvas.toDataURL();
        const x=()=>m._th04_local_state(0,0);
        let error,state,shown;
        const fail=e=>{error=e};
        const wait=async done=>{
            for(let i=0;i<500&&!done();i++){
                if(error)throw error;
                await new Promise(r=>setTimeout(r,5));
            }
            expect(done(),'seek timeout');
        };
        const reference={};
        start(m,header.rules,-1);
        m._th05_draw();m._th05_present();reference[0]=image();
        for(let i=1;i<=121;i++){
            roomTick(m,rows[i-1]);
            if(i===64||i>=119){m._th05_present();reference[i]=image()}
        }
        expect(reference[0]!==reference[120]&&reference[120]!==reference[121],'distinct frames');
        const bytes=encode(header,rows,[0]);
        const api=viewer({m,store:{read:()=>bytes},mp:true,audio:{focus(){}},emit:e=>{
            state=e.playback;
            if(state.paused&&!state.seeking)shown=image();
        },fail});
        await api.playback({action:'open',path:'mp.rpy'});
        await api.playback({action:'pause'});
        for(const frame of [120,0]){
            await api.playback({action:'seek',value:frame});
            await wait(()=>!state.seeking);
            const before=shown;
            console.log('replay '+[frame,state.frame,x(),before===reference[frame]]);
            expect(state.frame===frame&&x()===(frame?280:160)&&before===reference[frame],'replay frame');
        }
        api.stop();
        window.watchChannel=()=>({postMessage({viewer,first}){
            queueMicrotask(()=>this.onmessage({data:{type:'slice',viewer,first,header,available:rows.length,rows:rows.slice(first,first+60)}}));
        },close(){}});
        const present=m._th05_present,images=[];
        m._th05_present=()=>{present();images.push(image())};
        const watch=watchRoom({m,canvas,options:{netplayUrl:'ws://localhost/?room=test&run=1'},
            emit:e=>state=e.spectatorPlayback,fail});
        watch.playback({action:'pause'});
        await wait(()=>state.received===rows.length&&!state.seeking);
        for(const frame of [119,120,121,119,0]){
            images.length=0;
            watch.playback({action:'seek',frame});
            await wait(()=>!state.seeking);
            console.log('watch '+[frame,state.position,x(),images.at(-1)===reference[frame]]);
            expect(state.position===frame&&x()===(frame?160+4*(frame-90):160)&&images.at(-1)===reference[frame],'watch frame '+frame);
            if(frame)expect(!images.includes(reference[0]),'unexpected opening frame');
        }
        for(const action of ['pause','play','live']){
            watch.playback({action:'seek',frame:121});
            await wait(()=>!state.seeking&&state.position===121);
            const now=performance.now;
            performance.now=()=>0;
            watch.playback({action:'seek',frame:119});
            for(let batch=0;batch<2;batch++)await new Promise(r=>setTimeout(r,0));
            watch.playback({action});
            performance.now=now;
            console.log('interrupted '+[action,state.position,images.at(-1)===reference[64]]);
            expect(state.paused===(action==='pause')&&!state.seeking&&state.position===64,'seek interrupted');
            expect(images.at(-1)===reference[64],action+' seek image');
        }
        watch.stop();
        m._th05_present=present;
        const team={...header,players:3,rules:[3,1,5,2,0,17904,0,0,0]};
        const gl=canvas.getContext('webgl'),label=new Uint8Array(208*16*4);
        function bonusVisible(){
            gl.readPixels(128,72,208,16,gl.RGBA,gl.UNSIGNED_BYTE,label);
            expect(!gl.getError(),'bonus label readback');
            return label.some((red,j)=>j%4===0&&red===255&&label[j+1]===255&&!label[j+2]);
        }
        function step(i,row,blink){
            const settlement=i>=9384&&i<9512;
            roomTick(m,row,settlement);
            if(settlement)blink.push(bonusVisible());
        }
        const tape=[],liveBlink=[];
        start(m,team.rules,0);
        for(let i=0;i<54000;i++){
            const row=[0,1,2].map(seat=>{
                const state=field=>m._th04_local_state(seat,field),x=state(0);
                const move=x<191?8:x>193?4:0;
                return 32|512|move|(state(5)>32&&state(3)>0?16:0);
            });
            step(i,row,liveBlink);
            tape.push(row);
        }
        expect(liveBlink.filter(Boolean).length===96,'bonus label duty cycle');
        const live=m._th04_coop_hash();
        for(const [version,stage5] of [[3,53134],[4,53100]]){
            const rec=decode(encode({...team,version},tape,[0,9889,20764,33862,stage5]));
            start(m,rec.rules,-1);
            const starts=[0],blink=[];
            for(let i=0;i<rec.frames;i++){
                step(i,rec.row(i),blink);
                if(m._th04_stage_index()===starts.length)starts.push(i+1);
            }
            expect(blink.join()===liveBlink.join(),'room v'+version+' bonus label after rewind');
            expect(starts.join()===rec.starts.join(),'room v'+version+' stages '+starts);
            if(version===4)expect(m._th04_coop_hash()===live,'new recording diverged');
        }
        const soloPath='/savesth04/replay/solo.rpy';
        start(m,[1,1,5,2,0,318,0,0,0],0);
        m._th05_key(90,1);
        m._th05_key(162,1);
        for(let i=0;i<11000&&m._th04_stage_index()===0;i++){
            m._th05_key(88,+(m._th04_local_state(0,5)>32&&m._th04_local_state(0,3)>0));
            tick(1);
        }
        expect(file('save',soloPath),'save solo stage');
        function soloBlink(pause){
            expect(file('open',soloPath,0),'reopen solo stage');
            tick(10272);
            const blink=[];
            for(let i=0;i<128;i++){
                if(pause&&i===32){
                    for(const key of [128,0,0,0,0,0,32,0]){
                        soloTick(m,[key,0,0]);
                        expect(m._th05_replay_frame()===10304&&bonusVisible()===blink.at(-1),'paused bonus label');
                    }
                }
                soloTick(m,[0,0,0]);
                blink.push(bonusVisible());
            }
            return blink;
        }
        const first=soloBlink(false);
        expect(first.indexOf(true)===32&&first.filter(Boolean).length===96,'solo bonus label duty cycle');
        tick(180);
        expect(first.join()===soloBlink(true).join(),'solo bonus label after rewind');
    }""")
    page.close()
    browser.close()
