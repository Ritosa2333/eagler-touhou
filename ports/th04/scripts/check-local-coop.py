"""Run against play-local.py with Chrome, Playwright and Pillow."""
import argparse
from io import BytesIO
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

args = argparse.ArgumentParser()
args.add_argument('--url', default='http://127.0.0.1:8045/')
args.add_argument('--players', nargs='+', type=int, default=[3, 2, 1])
args.add_argument('--elimination', action='store_true')
args.add_argument('--transfer', action='store_true')
args.add_argument('--kurumi', action='store_true')
args.add_argument('--deathbomb', action='store_true')
args.add_argument('--mixed', action='store_true')
opt = args.parse_args()


def check(browser, count):
    page = browser.new_page(viewport={'width': 960, 'height': 720})
    page.on('pageerror', lambda e: print('Error:', e))
    page.on('console', lambda msg: print(msg.text[:300]) if msg.type == 'error' else None)
    page.set_default_timeout(15000)
    extra = '&spares=70' if opt.mixed else ''
    page.goto(f'{opt.url}?players={count}&debug=1&view=split{extra}')
    page.wait_for_function('window.th04 && th04.m._th05_ticks()>1')

    def ticks(n):
        end = page.evaluate('th04.m._th05_ticks()') + n
        page.wait_for_function('end=>th04.m._th05_ticks()>=end', arg=end)

    def press(key):
        page.keyboard.down(key)
        ticks(3)
        page.keyboard.up(key)
        ticks(10)

    def state():
        return page.evaluate('''n=>Array.from({length:n},(_,i)=>
            Array.from({length:12},(_,k)=>th04.m._th04_local_state(i,k)))''', count)

    def capture(label):
        boxes = [c.bounding_box() for c in page.locator('canvas:visible').all()]
        assert len(boxes) == count, boxes
        data = page.screenshot(path=Path('artifacts') / f'{count}p-{label}.png')
        image = Image.open(BytesIO(data))
        views = []
        for box in boxes:
            x,y,w,h = (round(box[k]) for k in ('x','y','width','height'))
            assert 0 <= x <= image.width-w and 0 <= y <= image.height-h, box
            view = image.crop((x,y,x+w,y+h))
            assert len(view.getcolors(1000000)) > 12
            views.append(view.tobytes())
        assert len(set(views)) == count, label

    if opt.deathbomb:
        cases=page.evaluate("""count=>{
            const m=th04.m, read=m._th04_local_state, cases=[];
            for(let seat=0;seat<count;++seat)for(const [age,press] of [[0,8],[0,9],[3,8],[9,8],[9,9],[9,10]]){
                m._th05_clear();
                const stage=count===1?2:1, section=count===1?1:0;
                if(!m._th04_launch_practice(stage,0,0,2,section))throw Error('Practice launch');
                let hit,stock;
                for(let t=0;t<300;t++){
                    const elapsed=t-hit;
                    // The last case skips the final input tick during catch-up.
                    const lag=press===10&&elapsed>=age+7?age-2:age;
                    const x=elapsed===press-1+lag;
                    m._th04_input_age(lag,lag,lag);
                    m._th05_key(88,+(seat===0&&x));
                    m._th04_local_input(seat===1&&x?16:0,seat===2&&x?16:0);
                    if(!m._th05_tick(0))throw Error('Impact tick');
                    if(hit===undefined&&read(seat,5)===39){
                        hit=t;stock=[read(seat,6),read(seat,3)];
                    }
                    if(elapsed===55)break;
                }
                if(!stock)throw Error('No collision');
                cases.push({seat,age,press,lost:stock[0]-read(seat,6),spent:stock[1]-read(seat,3)});
            }
            return cases;
        }""",count)
        for c in cases:
            assert c['lost']==int(c['press']>8) and c['spent']==int(c['press']==8),c
        print(count,'players:',len(cases),'deathbomb boundaries passed')
        page.close()
        return
    if opt.kurumi:
        page.set_viewport_size({'width':640*count, 'height':480})
        result = page.evaluate('''()=>{
            const m=th04.m, read=k=>m._th04_local_state(0,k);
            if(!m._th04_launch_practice(1,0,0,2,0)) throw Error('Practice launch');
            const trace=[];
            for(let tick=0;tick<500;++tick){
                if(!m._th05_tick(0)) throw Error('Stage tick');
                const a=[14,15,16,17].map(read).filter(v=>v>=0);
                if(a.length!==trace.at(-1)?.angles.length) trace.push({frame:read(12),angles:a});
                if(a.length || read(13) || read(8)) break;
            }
            return {trace,dialog:read(13),boss:read(8),frame:read(12)};
        }''')
        print('Kurumi', count, result)
        angles = result['trace'][-1]['angles']
        assert result['frame']==6957 and not result['dialog'] and not result['boss'], result
        assert len(angles)==count and len(set(angles))==count, result
        ticks(30)
        capture('kurumi')
        remaining = page.evaluate('''()=>{
            const m=th04.m, read=k=>m._th04_local_state(0,k);
            const counts=[];
            while(read(12)<7030 && !read(13) && counts.length<100) {
                if(!m._th05_tick(0)) throw Error('Stage tick');
                counts.push([14,15,16,17].map(read).filter(v=>v>=0).length);
            }
            return {frame:read(12), dialog:read(13), counts};
        }''')
        assert remaining['dialog'] or remaining['frame']>=7030, remaining
        assert max(remaining['counts'],default=0)<=count, remaining
        variants = page.evaluate('''count=>{
            const m=th04.m;
            const read=(s,k)=>m._th04_local_state(s,k);
            const cases=[];
            for(const [label,dx,dy,late] of [
                ['spawn',0,0,0], ['left',-11,0,0], ['right',15,0,0],
                ['far',28,8,0], ['top',-16,-42,0], ['diagonal',6,-16,0],
                ['dodge',0,0,8]
            ]){
                if(count===1 && label!=='spawn' && label!=='dodge') continue;
                if(!m._th04_launch_practice(1,0,0,2,0)) throw Error('Practice launch');
                const hits=Array(count).fill(null);
                let positions, lives, shots;
                for(let t=0;t<300;t++){
                    const x=t<Math.abs(dx)?Math.sign(dx):(t>=130 && t<130+late?1:0);
                    const y=t<Math.abs(dy)?Math.sign(dy):0;
                    const keys=(x<0?4:x>0?8:0)|(y<0?1:y>0?2:0);
                    m._th05_key(37,+(x<0)); m._th05_key(39,+(x>0));
                    m._th05_key(38,+(y<0)); m._th05_key(40,+(y>0));
                    m._th04_local_input(keys,keys);
                    if(!m._th05_tick(0)) throw Error('Impact tick');
                    const frame=read(0,12);
                    if(frame===6957) {
                        positions=hits.map((_,s)=>[read(s,0),read(s,1)]);
                        lives=hits.map((_,s)=>read(s,6));
                        shots=[14,15,16,17].map(k=>read(0,k)).filter(a=>a>=0);
                    }
                    for(let s=0;s<count;s++) if(!hits[s] && read(s,5)>0) hits[s]=frame;
                    if(frame>=7120)break;
                }
                cases.push({label,positions,shots,hits,lost:lives.map((v,s)=>v-read(s,6))});
            }
            return cases;
        }''',count)
        for case in variants:
            expected = 0 if case['label']=='dodge' else 1
            assert len(case['shots'])==count, case
            assert [int(frame is not None) for frame in case['hits']]==[expected]*count, case
            assert case['lost']==[expected]*count, case
            print(count, case['label'], case['hits'])
        page.close()
        return
    if page.evaluate('th04.m._th05_scene()') == 1:
        press('z')
    page.wait_for_function('th04.m._th05_scene()===2')
    if opt.mixed:
        page.evaluate('()=>{for(let i=0;i<265;i++)th04.m._th05_tick(0)}')
        for _ in range(20):
            if page.evaluate('th04.m._th05_scene()') == 3:
                break
            press('z')
        ticks(35)
        if count>=2:
            for key in ['d','f','g','s','f']:
                press(key)
        if count==3:
            press('k')
            press('u')
        assert page.evaluate('th04.m._th05_scene()') == 3
        press('z')
        if count==1:
            ticks(22)
            press('z')
        page.wait_for_function('th04.m._th05_scene()===4')
        styles=page.evaluate('n=>Array.from({length:n},(_,i)=>th04.m._th04_local_state(i,18))',count)
        assert styles==[0,3,1][:count],styles
        if count==1:
            print('solo selection',styles)
            page.close()
            return
        result=page.evaluate('''count=>{
            const m=th04.m, dialog=()=>m._th04_local_state(0,13);
            for(let i=0;i<9300 && !dialog();i++)m._th05_tick(0);
            if(!dialog())throw Error("No story dialogue");
            m._th05_key(90,1);
            for(let i=0;i<180;i++)m._th05_tick(0);
            if(!dialog())throw Error("Held shot skipped dialogue");
            for(let i=0;i<950 && dialog();i++){
                const down=i%4===0;
                m._th04_local_input(count===2 && down?32:0,count===3 && down?32:0);
                m._th05_tick(0);
            }
            return dialog();
        }''',count)
        assert result==0,result
        print(count,'styles',styles,'dialogue confirmed by',count)
        page.close()
        return
    ticks(255)
    for _ in range(25):
        if page.evaluate('th04.m._th05_scene()') == 4:
            break
        if page.evaluate('th04.m._th05_scene()') == 3:
            for key in ['f','u'][:count-1]:
                press(key)
        press('z')
    assert page.evaluate('th04.m._th05_scene()') == 4
    ticks(190)
    capture('spawn')
    before = state()
    print(count, 'spawn', before)
    assert len(set(p[0] for p in before)) == count
    assert [p[9] for p in before] == list(range(count)), before
    if opt.transfer and count>1:
        page.keyboard.down('ArrowRight')
        ticks(8)
        page.keyboard.up('ArrowRight')
        for _ in range(5):
            page.keyboard.down('ShiftLeft')
            ticks(2)
            page.keyboard.up('ShiftLeft')
            ticks(2)
        print('transfer',state())
        assert [p[6] for p in state()[:2]] == [before[0][6]-1,before[1][6]+1]
        page.set_viewport_size({'width':640*count,'height':480})
        capture('transfer')
        page.close()
        return
    assert page.evaluate('n=>th04.m._th04_local_state(n,0)', count) == -1
    directions = ['ArrowLeft', 'w', 'l'][:count]
    for key in directions:
        page.keyboard.down(key)
    ticks(7)
    for key in directions:
        page.keyboard.up(key)
    after = state()
    print(count, 'move', after)
    assert after[0][0] < before[0][0] and after[0][1] == before[0][1]
    if count >= 2:
        assert after[1][1] < before[1][1] and after[1][0] == before[1][0]
    if count == 3:
        assert after[2][0] > before[2][0] and after[2][1] == before[2][1]
    for key in ['z', 'f', 'u'][:count]:
        page.keyboard.down(key)
    ticks(50)
    capture('desktop')
    for _ in range(12):
        ticks(55)
        if all(p[2] > 0 for p in state()):
            break
    capture('combat')
    print(count, 'shots', state())
    assert all(p[2] > 0 for p in state())
    bombs = [p[3] for p in state()]
    press(['x', 'g', 'o'][count-1])
    print(count, 'bomb', state())
    bombs[-1] -= 1
    assert [p[3] for p in state()] == bombs
    assert all(p[10]>0 for p in state())
    page.set_viewport_size({'width': 390, 'height': 844})
    ticks(8)
    capture('mobile')
    if opt.elimination and count>1:
        page.set_viewport_size({'width': 1920, 'height': 480})
        for key in ['z', 'f', 'u'][:count]:
            page.keyboard.up(key)
        seen = set()
        captured = False
        boss = False
        for _ in range(350):
            page.evaluate('''()=>{const m=th04.m;
                for(let j=0;j<20 && m._th05_scene()===4 && !m._th04_local_state(0,7);j++)
                    m._th05_tick(0);
            }''')
            rows = state()
            if rows[0][8] and not boss:
                ticks(8)
                capture('boss')
                print('Boss HUD', rows)
                boss = True
            lives = tuple(p[6] for p in rows)
            targets = {i for i,p in enumerate(rows) if p[11]}
            for p in rows:
                assert p[9] in targets if targets else p[9]==-1, rows
                if p[6]==0:
                    assert not p[11], rows
            if lives not in seen:
                print('lives', lives, 'continue', rows[0][7])
                seen.add(lives)
            assert bool(rows[0][7]) == (max(lives)==0)
            if not max(lives):
                break
            if min(lives)==0 and not captured:
                ticks(3)
                capture('ghost')
                captured = True
        assert any(min(v)==0<max(v) for v in seen)
        assert rows[0][7]
    page.close()


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome', args=['--enable-unsafe-swiftshader'])
    for players in opt.players:
        check(browser, players)
    browser.close()
