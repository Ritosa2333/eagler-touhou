"""Run against scripts/serve-web.py with a fresh, isolated Chromium profile."""
import argparse
from pathlib import Path
from playwright.sync_api import sync_playwright

def main():
    args = argparse.ArgumentParser()
    args.add_argument('--assets', type=Path, required=True)
    args.add_argument('--url', default='http://127.0.0.1:8044/')
    args.add_argument('--channel', help='e.g. chrome for installed Chrome')
    args.add_argument('--screenshots', type=Path)
    opt = args.parse_args()
    names = ['東方幻想.郷', '幻想郷ED.DAT']
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel=opt.channel, args=['--enable-unsafe-swiftshader'])
        page = browser.new_page(viewport={'width': 1024, 'height': 800})
        errors = []
        page.on('pageerror', lambda error: (errors.append(str(error)), print('ERROR', error)))
        page.on('console', lambda msg: print(msg.type, msg.text[:500]) if msg.type in ('warning','error') else None)
        page.on('requestfailed', lambda r: print('Request failed', r.url, r.failure))
        page.set_default_timeout(30000)
        def start():
            page.locator('#start').click()
            page.wait_for_function('window.th04 || !document.querySelector("#start").disabled')
            assert page.evaluate('!!window.th04'), page.inner_text('#status')
            page.wait_for_function('th04.m._th05_ticks()>2')
        def ticks(n):
            page.wait_for_function('end=>th04.m._th05_ticks()>=end', arg=page.evaluate('th04.m._th05_ticks()')+n)
        def scene():
            return page.evaluate('th04.m._th05_scene()')
        def press(key):
            page.keyboard.down(key)
            ticks(3)
            page.keyboard.up(key)
            ticks(4)
        def capture(name):
            dims=page.eval_on_selector('canvas','c=>[c.width,c.height,c.clientWidth/c.clientHeight]')
            assert dims[:2]==[640,400] and abs(dims[2]-16/10)<.01, dims
            if opt.screenshots:
                opt.screenshots.mkdir(parents=True, exist_ok=True)
                page.locator('canvas').screenshot(path=opt.screenshots/(name+'.png'))
        page.goto(opt.url+'?debug=1')
        page.set_input_files('#files',[opt.assets/name for name in names])
        start()
        if scene()==1:
            press('z')
        page.wait_for_function('th04.m._th05_scene()===2')
        ticks(260)
        capture('title')
        page.wait_for_function('''()=>{
            const a=th04.audio.analyser, v=new Float32Array(a.fftSize);
            a.getFloatTimeDomainData(v); window.peak=Math.max(...v.map(Math.abs));
            return peak>0.0001 && th04.audio.measure()>=0;
        }''')
        print('Title OPNA peak and bar',page.evaluate('[peak,th04.audio.measure()]'))
        for _ in range(25):
            if scene()==4:
                break
            press('z')
            ticks(10)
        assert scene()==4, scene()
        ticks(180)
        x=page.evaluate('th04.m._th05_player_x()')
        page.keyboard.down('ArrowLeft')
        ticks(14)
        page.keyboard.up('ArrowLeft')
        moved=page.evaluate('th04.m._th05_player_x()')
        print('Stage 1 X',x,moved)
        assert moved<x
        capture('stage1')
        page.click('#record')
        page.wait_for_function('document.querySelector("#replays").length>0')
        assert page.evaluate('th04.m._th05_practice_enabled()')
        before=page.evaluate('th04.m._th05_practice_tool(0)')
        press('F1')
        assert page.evaluate('th04.m._th05_practice_tool(0)') != before
        press('Backspace')
        capture('practice')
        press('Backspace')
        press('F12')
        capture('advanced')
        print('Canvas2D',page.evaluate('th04.m.eaglerFontStats'))
        assert page.evaluate('th04.m.eaglerFontStats.practiceGlyphs>0')
        press('F12')
        press('F1')
        page.click('#save')
        page.wait_for_function('document.querySelector("#status").textContent.includes("已保存到本机")')
        # Alter only the disposable profile. Native SaveConfig/SaveHighScore
        # after reload must reserialize these non-default values.
        page.evaluate('''async()=>{
            // Simulate closing after an external save import. Prevent the old
            // page from overwriting the fixture with its in-memory defaults.
            window.addEventListener('pagehide', e=>e.stopImmediatePropagation(), true);
            document.addEventListener('visibilitychange', e=>e.stopImmediatePropagation(), true);
            const s=th04.store, cfg=s.read('th04_game.cfg'), scores=s.read('th04_score.dat');
            new DataView(cfg.buffer).setInt32(0,5,true);
            new DataView(scores.buffer).setInt32(10,123456,true);
            s.write('th04_game.cfg',cfg); s.write('th04_score.dat',scores);
            await s.sync();
        }''')
        page.reload()
        start()
        values=page.evaluate('''async()=>{
            if(!th04.m._th05_save()) throw Error('save failed');
            await th04.store.sync();
            const val=(path,offset)=>new DataView(th04.store.read(path).buffer).getInt32(offset,true);
            return [val('th04_game.cfg',0),val('th04_score.dat',10)];
        }''')
        print('After reload',values)
        assert values==[5,123456]
        # Isolate EFC from music. Wait for the analyser to drain before triggering SE.
        page.evaluate('''()=>{th04.audio.action(0); window.samplePeak=()=>{
            const a=th04.audio.analyser, v=new Float32Array(a.fftSize);
            a.getFloatTimeDomainData(v); return Math.max(...v.map(Math.abs));
        }}''')
        page.wait_for_function('samplePeak()===0')
        page.evaluate('th04.audio.sound(1)')
        page.wait_for_function('(window.effectPeak=samplePeak())>0.0001')
        print('Isolated EFC peak',page.evaluate('effectPeak'))
        page.click('#play')
        page.wait_for_function('th04.m._th05_scene()===4 && th04.m._th05_replay_frame()>5')
        assert page.evaluate('th04.m._th05_practice_enabled()')
        assert page.evaluate('th04.m._th05_replay_stage()===0')
        with page.expect_download() as download:
            page.click('#download')
        page.set_input_files('#import',download.value.path())
        page.wait_for_function('document.querySelector("#replays").length===2')
        # Ordinary refresh, including the native pagehide handlers.
        page.reload()
        start()
        assert page.evaluate('document.querySelector("#replays").length')==2
        assert page.evaluate('''['th04_game.cfg','th04_score.dat'].map((p,i)=>
            new DataView(th04.store.read(p).buffer).getInt32(i?10:0,true))''')==values
        if scene()==1:
            press('z')
        page.wait_for_function('th04.m._th05_scene()===2')
        ticks(260)
        # Start -> Extra (locked, but still selectable) -> Practice.
        press('ArrowDown')
        press('ArrowDown')
        press('z')
        page.wait_for_function('th04.m._th05_scene()===3')
        ticks(32)
        press('z')
        ticks(32)
        press('z')
        ticks(20)
        assert scene()==3
        press('z')
        ticks(20)
        capture('practice-setup')
        press('z')
        page.wait_for_function('th04.m._th05_scene()===4')
        ticks(65)
        print('Practice stage started')
        optional=['MIKO.CFG','GENSOU.SCR']
        if all((opt.assets/n).is_file() for n in optional):
            page.close()
            page=browser.new_page()
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.goto(opt.url+'?debug=1')
            page.evaluate('''()=>{const picker=document.createElement('input');
                picker.id='drag';picker.type='file';picker.multiple=true;document.body.append(picker)}''')
            page.set_input_files('#drag',[opt.assets/name for name in names+optional])
            page.evaluate('''()=>{const dataTransfer=new DataTransfer();
                for(const f of document.querySelector('#drag').files)dataTransfer.items.add(f);
                window.dispatchEvent(new DragEvent('drop',{dataTransfer}))}''')
            page.wait_for_function('!document.querySelector("#start").disabled')
            page.reload()
            start()
            cfg=(opt.assets/optional[0]).read_bytes()
            actual=page.evaluate('Array.from(new Int32Array(th04.store.read("th04_game.cfg").buffer,0,3))')
            assert actual==[cfg[1],cfg[2],cfg[0]],actual
            rec=(opt.assets/optional[1]).read_bytes()[:196]
            decoded=bytes((a+rec[0]+((((b>>3)|(b<<5))&255)^rec[1]))&255 for a,b in zip(rec[4:],rec[5:]))
            score=sum(max(0,d-160)*10**i for i,d in enumerate(decoded[90:98]))//10
            assert page.evaluate('new DataView(th04.store.read("th04_score.dat").buffer).getInt32(10,true)')==score
            print('Four-file drop and native imports',actual,score)
        assert not errors, errors
        print('Web smoke passed')
        browser.close()

if __name__ == '__main__':
    main()
