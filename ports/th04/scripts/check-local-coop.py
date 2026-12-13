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
opt = args.parse_args()


def check(browser, count):
    page = browser.new_page(viewport={'width': 960, 'height': 720})
    page.on('pageerror', lambda e: print('Error:', e))
    page.on('console', lambda msg: print(msg.text[:300]) if msg.type == 'error' else None)
    page.set_default_timeout(15000)
    page.goto(f'{opt.url}?players={count}&debug=1&view=split')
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
            [0,1,2,3,4,5,6,7,8].map(k=>th04.m._th04_local_state(i,k)))''', count)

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

    if page.evaluate('th04.m._th05_scene()') == 1:
        press('z')
    page.wait_for_function('th04.m._th05_scene()===2')
    ticks(255)
    for _ in range(25):
        if page.evaluate('th04.m._th05_scene()') == 4:
            break
        press('z')
    assert page.evaluate('th04.m._th05_scene()') == 4
    ticks(190)
    capture('spawn')
    before = state()
    print(count, 'spawn', before)
    assert len(set(p[0] for p in before)) == count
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
