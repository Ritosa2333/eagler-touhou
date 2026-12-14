from playwright.sync_api import sync_playwright
import os
base=os.environ.get("PC98_LAUNCHER_URL","http://127.0.0.1:18414/")
with sync_playwright() as pw:
    b=pw.chromium.launch(channel="chrome",args=["--enable-unsafe-swiftshader","--autoplay-policy=no-user-gesture-required","--disable-background-timer-throttling","--disable-renderer-backgrounding","--disable-backgrounding-occluded-windows"])
    pages=[]
    def openpage(url):
        p=b.new_page(viewport={"width":1400,"height":900})
        pages.append(p)
        p.set_default_timeout(9500)
        p.on("pageerror",lambda e: print("error",e,flush=True))
        p.on("console",lambda m: print(m.text[:250],flush=True) if m.type=="error" or m.text.startswith("event:") else None)
        p.on("response",lambda r: print(r.status,r.url[:150],flush=True) if r.status>=400 else None)
        p.add_init_script("""addEventListener("message",e=>{if(e.data?.protocol==="eagler-touhou/1"&&(e.data.error||["first-frame","ready"].includes(e.data.event)))console.log("event:"+JSON.stringify(e.data).slice(0,300))})""")
        p.add_init_script("""addEventListener('message',e=>{if(e.data?.spectatorPlayback)window.playback=e.data.spectatorPlayback})""")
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
        h=openpage(base+"lobby.html?test=th04")
        h.click("#createButton")
        h.select_option("#gameSelect","th04mp")
        h.click("#submitRoom")
        code=h.inner_text("#mpRoomCode")
        print("room",code,flush=True)
        url=base+"?game=th04mp&mpRoom="+code+"&lobbyAction=join&test=th04"
        install(h)
        h.click("#roomWorkspaceTab-game")
        h.select_option("#mpRoomPlayerCount","3")
        for i in range(3):
            p=openpage(url) if i else h
            if i:install(p)
            btn=p.locator(f"[data-mp-seat-drop=\"{i}\"] button").first
            if btn.is_visible() and btn.is_enabled():btn.click()
            print("seat",i,flush=True)
        for p in pages:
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
        bombs=frame.evaluate("window.__th04PeerTransport.timing().bombs")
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
        obs.wait_for_function("window.playback?.position>=120")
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
