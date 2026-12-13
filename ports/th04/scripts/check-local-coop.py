"""Run against play-local.py with Chrome, Playwright and Pillow."""
import argparse
from io import BytesIO
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

args = argparse.ArgumentParser()
args.add_argument('--url', default='http://127.0.0.1:8045/')
args.add_argument('--players', nargs='+', type=int, default=[3, 2, 1])
opt = args.parse_args()


def check(browser, count):
    page = browser.new_page(viewport={'width': 960, 'height': 720})
    page.on('pageerror', lambda e: print('Error:', e))
    page.on('console', lambda msg: print(msg.text[:300]) if msg.type == 'error' else None)
    page.set_default_timeout(15000)
    page.goto(f'{opt.url}?players={count}&debug=1')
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
            [0,1,2,3,4,5].map(k=>th04.m._th04_local_state(i,k)))''', count)

    def capture(label):
        box = page.locator('canvas').bounding_box()
        size = page.viewport_size
        assert box['width'] <= size['width'] and box['height'] <= size['height'], box
        data = page.locator('canvas').screenshot(path=Path('artifacts') / f'{count}p-{label}.png')
        assert len(Image.open(BytesIO(data)).getcolors(1000000)) > 12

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
    bombs = state()[0][3]
    press(['x', 'g', 'o'][count-1])
    print(count, 'bomb', state())
    assert state()[0][3] == bombs-1
    page.set_viewport_size({'width': 390, 'height': 844})
    ticks(8)
    capture('mobile')
    page.close()


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome', args=['--enable-unsafe-swiftshader'])
    for players in opt.players:
        check(browser, players)
    browser.close()
