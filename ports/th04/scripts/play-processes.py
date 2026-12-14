"""Run independent TH04 clients over Playwright's local process pipes."""
import argparse
import asyncio
import runpy
import threading
from functools import partial
from pathlib import Path
from http.server import ThreadingHTTPServer

from playwright.async_api import async_playwright, Error

local = runpy.run_path(str(Path(__file__).with_name('play-local.py')))


class Handler(local['LocalGame']):
    def log_message(self, *args):
        pass


class AssetServer(ThreadingHTTPServer):
    request_queue_size = 64


class Session:
    def __init__(self, pages):
        self.pages = pages
        self.frame = 0
        self.inputs = [0, 0, 0]
        self.scene = 0

    async def step(self):
        row = [self.frame, *self.inputs]
        replies = await asyncio.gather(*(p.evaluate('row=>peer.advance(row)', row) for p in self.pages))
        states = {(r['frame'], r['scene'], r['hash'], r['period']) for r in replies}
        if len(states) != 1:
            raise RuntimeError(f'Desync after frame {self.frame}: {replies}')
        self.frame, self.scene, self.digest, period = states.pop()
        self.inputs = [a | b | c for a, b, c in zip(*(r['inputs'] for r in replies))]
        return period

    async def play(self):
        loop = asyncio.get_running_loop()
        deadline = loop.time()
        while True:
            period = await self.step()
            if not self.scene:
                return
            deadline = max(deadline + period, loop.time() - period)
            await asyncio.sleep(max(0, deadline - loop.time()))


async def check(session):
    pages = session.pages

    async def ticks(count):
        for _ in range(count):
            await session.step()

    async def press(i, key):
        await pages[i].keyboard.press(key)
        await ticks(7)

    await ticks(4)
    for _ in range(65):
        if session.scene == 3:
            break
        await press(0, 'z')
    assert session.scene == 3, session.scene
    await ticks(24)
    await press(1, 'ArrowRight')
    await press(2, 'ArrowDown')
    for i in [2, 0, 1]:
        await press(i, 'z')
    await ticks(205)
    assert session.scene == 4, session.scene

    async def read():
        values = await asyncio.gather(*(p.evaluate("""()=>[0,1,2].map(i=>
            [18,0,1,3,12].map(k=>th04.m._th04_local_state(i,k)))""") for p in pages))
        assert values[0] == values[1] == values[2], values
        return values[0]

    before = await read()
    assert [v[0] for v in before] == [0, 2, 1], before
    moves = ['ArrowLeft', 'ArrowUp', 'ArrowRight']
    for p, key in zip(pages, moves):
        await p.keyboard.down(key)
        await p.keyboard.down('z')
    await ticks(10)
    after = await read()
    assert after[0][1]<before[0][1] and after[1][2]<before[1][2] and after[2][1]>before[2][1]
    for p, key in zip(pages, moves):
        await p.keyboard.up(key)
    # Delay a single reply. The coordinator cannot start another frame yet.
    await pages[2].evaluate("""()=>{const next=peer.advance;peer.advance=async row=>{
        peer.advance=next;await new Promise(done=>setTimeout(done,250));return next(row)
    }}""")
    old = session.frame
    task = asyncio.create_task(session.step())
    await asyncio.sleep(.1)
    assert session.frame == old
    await task
    await ticks(90)
    await pages[2].set_viewport_size({'width':390,'height':844})
    mobile = await pages[2].locator('canvas').bounding_box()
    assert 0 <= mobile['x'] and mobile['x']+mobile['width']<=391 and 0<=mobile['y']<=844-mobile['height']
    await pages[2].screenshot(path=local['RUNTIME'].parent/'process-mobile.png')
    await pages[2].set_viewport_size({'width':640,'height':480})
    shots = await asyncio.gather(*(p.screenshot(path=local['RUNTIME'].parent/f'process-{i+1}.png')
                                   for i, p in enumerate(pages)))
    assert len(set(shots)) == 3
    await press(1, 'x')
    assert (await read())[1][3] == before[1][3]-1
    await ticks(245)
    final = await read()
    assert final[0][4] > after[0][4]+300
    assert await pages[0].screenshot()!=shots[0]
    print('confirmed', session.frame, 'hash', session.digest, 'players', final, flush=True)


async def main(url, test):
    async with async_playwright() as pw:
        browsers = []
        pages = []
        ids = []
        try:
            for i in range(3):
                browser = await pw.chromium.launch(channel='chrome', headless=test, args=[
                    '--enable-unsafe-swiftshader', '--disable-background-timer-throttling',
                    '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
                    '--window-size=560,550', f'--window-position={i*555},60'])
                browsers.append(browser)
                cdp = await browser.new_browser_cdp_session()
                info = await cdp.send('SystemInfo.getProcessInfo')
                ids.append(next(p['id'] for p in info['processInfo'] if p['type']=='browser'))
                page = await browser.new_page(no_viewport=not test)
                if test:
                    await page.set_viewport_size({'width':640,'height':480})
                page.on('pageerror', lambda e: print(e, flush=True))
                page.on('requestfailed', lambda r: print(r.url, r.failure, flush=True))
                page.on('console', lambda msg: print(msg.text[:240], flush=True) if msg.type=='error' else None)
                page.on('response', lambda r: print(r.status,r.url,flush=True) if r.status>=400 else None)
                pages.append(page)
            print('Chrome PIDs', ids, flush=True)
            assert len(set(ids)) == 3
            await asyncio.gather(*(p.goto(f'{url}?players=3&process&view={i+1}&debug=1')
                                   for i, p in enumerate(pages)))
            await asyncio.gather(*(p.wait_for_function('window.peer !== undefined') for p in pages))
            session = Session(pages)
            if test:
                await check(session)
            else:
                await pages[0].bring_to_front()
                try:
                    await session.play()
                except Error:
                    if not any(p.is_closed() for p in pages):
                        raise
        finally:
            await asyncio.gather(*(b.close() for b in browsers))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    with AssetServer(('127.0.0.1', 0), partial(Handler, directory=str(local['RUNTIME']))) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            asyncio.run(main(f'http://127.0.0.1:{server.server_port}/', args.check))
        finally:
            server.shutdown()
