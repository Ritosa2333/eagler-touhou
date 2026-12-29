"""Exercise STG Launcher mapping and production Runtime JS receivers in Chromium.

Key sinks record delivered actions; virtual controllers exercise gamepad mapping.
"""
import argparse
import json
from pathlib import Path
import subprocess
import sys
import traceback

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def bundle_launcher():
    script = """import {build} from 'esbuild';
    const result=await build({stdin:{resolveDir:process.cwd(),loader:'ts',contents:
      \"export {createPlayerKeyboard} from './app/services/player-keyboard.ts';export {createKeyboardPreferences} from './src/launcher/keyboard-preferences.mts';export {createPlayerGamepad} from './app/services/player-gamepad.ts';export {createGamepadMappingModel} from './src/launcher/gamepad-mapping.mts';export {deliverRuntimeInput,postHostedKey} from './src/launcher/touch-runtime-protocol.mts';\"},
      bundle:true,write:false,format:'iife',globalName:'ProductionKeyboard',platform:'browser'});
    process.stdout.write(result.outputFiles[0].text);"""
    return subprocess.run(["node", "--input-type=module", "-e", script], cwd=ROOT,
                          capture_output=True, text=True, encoding="utf-8", check=True).stdout


def declared_source_targets():
    script = """import {targets} from './tools/ports/inputs.mjs';
    process.stdout.write(JSON.stringify(targets().map(({game,variant,recipe})=>({game,variant,kind:recipe.kind}))));"""
    return json.loads(subprocess.run(["node", "--input-type=module", "-e", script], cwd=ROOT.parent,
                                     capture_output=True, text=True, encoding="utf-8", check=True).stdout)


def runtime_source(workspace, target):
    game = target["game"]
    repo = workspace / target["directory"]
    if game == "th12":
        return managed_runtime_fixture(repo)
    receiver = (workspace / "common/browser/directory-keyboard.mjs" if game == "th05" or target["kind"] == "managed-import"
                else repo / "web/sdl-runtime/directory-keyboard.mjs")
    contents = """
      import {createBrowserKeyboard} from 'KEYBOARD';
      const held=new Set();window.fixtureProfile='standard';
      const keyboard=createBrowserKeyboard({hostContext:{protocol:'eagler-touhou/1',game:'GAME',epoch:1,origin:location.origin,
        ready:()=>true,reset:()=>keyboard.clear(),profile:()=>window.fixtureProfile},
        send(code,down){if(down)held.add(code);else held.delete(code);}});
      for(const type of ['keydown','keyup'])window.addEventListener(type,e=>{
        if(keyboard.mapNative(e,type==='keydown')){e.preventDefault();e.stopImmediatePropagation();return;}
        if(keyboard.mapped())return;
        keyboard.event(e,type==='keydown');
      },true);
      window.clearRuntime=()=>keyboard.clear();window.getKeys=()=>({keys:[...held].sort()});
    """.replace("GAME", game).replace("KEYBOARD", receiver.as_posix())
    return bundle_runtime_fixture(contents)


def managed_runtime_fixture(repo):
    # Exercise the production th12 input mapper and asynchronous shell receiver.
    # The sink records canonical keys; no game simulation or WASM is supplied.
    contents = """
      import {ManagedInput,keyboardCode} from 'INPUT';
      import {installManagedShell} from 'SHELL';
      const input=new ManagedInput(),held=new Set();
      const dispatch=(code,down)=>{if(down)held.add(code);else held.delete(code);};
      const key=(raw,down,source)=>{if(!input.key(raw,down,source,dispatch))dispatch(keyboardCode(raw),down);};
      window.clearRuntime=()=>{input.clear();held.clear();};
      window.getKeys=()=>({keys:[...held].sort()});
      window.managedPad=()=>input.pad();
      installManagedShell({key:(code,down,raw)=>key(raw,down,raw.inputSource==='physical'?'physical':'virtual'),clearKeyboard:clearRuntime});
      for(const type of ['keydown','keyup'])addEventListener(type,event=>{if(input.key(event,type==='keydown','physical',dispatch))event.preventDefault();},true);
    """.replace("INPUT", (repo / "src/managed-input.mjs").as_posix()).replace("SHELL", (repo / "src/managed-shell.mjs").as_posix())
    return bundle_runtime_fixture(contents)


def bundle_runtime_fixture(contents):
    script = """import {build} from 'esbuild';const result=await build({stdin:{resolveDir:process.cwd(),contents:CONTENTS},bundle:true,write:false,format:'iife',platform:'browser'});process.stdout.write(result.outputFiles[0].text);""".replace("CONTENTS", json.dumps(contents))
    return subprocess.run(["node", "--input-type=module", "-e", script], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", check=True).stdout


def open_runtime(page, workspace, target):
    game = target["game"]
    shell = game in ("th06", "th07")
    if shell:
        # Fill Emscripten's script slot with a key sink. The whole production
        # shell, including focus handling and the launch inbox, runs unmodified.
        template = workspace / target["directory"] / "resources/shell.html"
        html = template.read_text(encoding="utf-8").replace("{{{ SCRIPT }}}", """<script>
          window.FS={writeFile(){}};
          Object.assign(Module,{eaglerBuiltAt:'2026-12-01T00:00:00Z',callMain(){}});
          window.clearRuntime=Module.eaglerResetBrowserKeyboard;
          window.getKeys=()=>({bits:Module.eaglerControls.keyboardBits,pulse:Module.eaglerControls.keyboardPulseBits});
          Module.onRuntimeInitialized();
        </script>""")
    else:
        html = '<canvas tabindex="0" width="200" height="100"></canvas>'
    host = ('<div id="host" tabindex="0">host input</div>'
            f'<iframe src="/runtime?hosted=1&runtimeEpoch=1&runtimeVariant={target["variant"]}"></iframe>')
    page.route("http://keyboard.test/**", lambda route: route.fulfill(
        content_type="text/html", body=html if "/runtime" in route.request.url else host))
    page.goto("http://keyboard.test/")
    frame = page.frames[1]
    frame.wait_for_selector("canvas")
    if shell:
        page.evaluate("""async game=>{
          const target=document.querySelector('iframe').contentWindow;
          function send(command,options={}) {
            return new Promise((resolve,reject)=>{
              const timer=setTimeout(()=>reject(Error(command+' timeout')),5000);
              function receive({source,data}) {
                if(source!==target||data?.request!==command)return;
                removeEventListener('message',receive);clearTimeout(timer);
                data.ok?resolve():reject(Error(data.error));
              }
              addEventListener('message',receive);
              target.postMessage({protocol:'eagler-touhou/1',game,epoch:1,request:command,command,...options},location.origin);
            });
          }
          await send('configure',{music:'none',resources:[],sharedResources:[],options:{}});
          await send('launch');
        }""", game)
    else:
        frame.add_script_tag(content=runtime_source(workspace, target))
    return frame


def run(browser, launcher, workspace, target, broken=False):
    game = target["game"]
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda message: errors.append(message.text) if message.type == "error" else None)
    frame = open_runtime(page, workspace, target)
    frame.evaluate("window.fixtureKeyDown=code=>typeof window.__eaglerKeyboardInputBridge?.keyDown==='function'?__eaglerKeyboardInputBridge.keyDown(code):getKeys().keys.includes(code)")
    page.add_script_tag(content=launcher)
    page.evaluate("""game=>{
      const frame=document.querySelector('iframe'),target=frame.contentWindow;
      const context={target,targetOrigin:location.origin,protocol:'eagler-touhou/1',game,epoch:1,launched:true,ready:true,spectator:false};
      window.messages=0;window.fullscreens=0;const notify=[];
      const runtime={getInputContext:()=>context,getMidiEventContext:()=>({target,document:target.document,game,epoch:1,music:'none'}),
        getSnapshot:()=>({launched:true,ready:true}),subscribe:fn=>{notify.push(fn);return()=>{};},
        postInput:(command,body)=>ProductionKeyboard.deliverRuntimeInput(context,{...body,protocol:context.protocol,game,epoch:1,command})};
      const post=target.postMessage.bind(target);target.postMessage=(...args)=>{window.messages++;post(...args);};
      window.flushInput=()=>new Promise(resolve=>{const done=event=>{if(event.data!=='fixture-input-drained')return;target.removeEventListener('message',done);resolve();};target.addEventListener('message',done);post('fixture-input-drained',location.origin);});
      window.keyboardPreferences=ProductionKeyboard.createKeyboardPreferences(null,game==='th19'?'th19':undefined);
      window.owner=ProductionKeyboard.createPlayerKeyboard({runtime,window,document,frame,preferences:keyboardPreferences,th19Preferences:keyboardPreferences,playerOpen:()=>true,
        launcherOwnsTarget:t=>!!t?.closest?.('input,textarea,select,button'),releaseHeldTouchFire(){},cancelTouchFunction(){},
        toggleFullscreen(){window.fullscreens++;},isPlayerFullscreen:()=>true,android:false});
      window.pad={id:'Input boundary fixture',index:0,connected:true,mapping:'standard',buttons:Array.from({length:17},()=>({pressed:false,value:0})),axes:[0,0,0,0]};
      window.gamepadModel=ProductionKeyboard.createGamepadMappingModel({storage:null,scope:game==='th19'?'th19':undefined,getGamepads:()=>[window.pad]});
      gamepadModel.refresh();gamepadModel.select(0,gamepadModel.getSnapshot().devices[0].key);gamepadModel.setEnabled(true);
      window.gamepadOwner=ProductionKeyboard.createPlayerGamepad({runtime,model:gamepadModel,th19Model:gamepadModel,window,document,playerOpen:()=>true});
      window.touch=down=>ProductionKeyboard.postHostedKey(context,game==='th19'?{code:'KeyX',key:'x',keyCode:88}:{code:'KeyC',key:'c',keyCode:67},down);
      window.hostKey=(code,down)=>document.querySelector('#host').dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{code,key:'',keyCode:0,bubbles:true,cancelable:true}));
    }""", game)
    if broken:
        frame.evaluate("delete window.__eaglerKeyboardInputBridge;delete window.__eaglerKeyboardMapping;window.__eaglerDirectInputBridge={schema:'eagler-touhou/direct-input/1',protocol:'eagler-touhou/1',game:'" + game + "',epoch:1,origin:location.origin,submit:()=>true}")
        page.evaluate("keyboardPreferences.selectLayout('wasd');hostKey('KeyJ',true)")
        state = frame.evaluate("getKeys()")
        assert state.get("bits", 0) & 1 or "KeyZ" in state.get("keys", []), "disconnected receiver did not receive shooting"
    frame.locator("canvas").click()
    # The managed shell queues its initial layout clear. Drain it before the
    # neutral pad sample arms the controller, so it cannot suspend the next press.
    page.evaluate("flushInput()")
    frame.evaluate("window.samplePad=()=>window.managedPad?managedPad():__eaglerGamepadInputBridge.sample(0)")
    assert frame.evaluate("window.managedPad?managedPad()!==null:__eaglerGamepadInputBridge.owned()")
    assert frame.evaluate("samplePad()") == 0
    page.evaluate("pad.buttons[0]={pressed:true,value:1}")
    assert frame.evaluate("samplePad()") == 1
    page.evaluate("pad.buttons[0]={pressed:false,value:0};pad.axes[0]=.8")
    assert frame.evaluate("samplePad()") == 128
    page.evaluate("pad.axes[0]=0")
    frame.evaluate("clearRuntime()")
    page.evaluate("pad.buttons[0]={pressed:true,value:1}")
    assert frame.evaluate("samplePad()") == 0
    page.evaluate("pad.buttons[0]={pressed:false,value:0}")
    assert frame.evaluate("samplePad()") == 0

    # Closing the editor restores focus to its launcher button. Gamepad
    # input must resume from there after release, without a click in Runtime.
    page.evaluate("""()=>{
      const trigger=document.createElement('button'),dialog=document.createElement('dialog');
      const field=document.createElement('input');
      dialog.appendChild(field);document.body.append(trigger,dialog);
      trigger.focus();dialog.showModal();field.focus();
      window.hideFixtureEditor=()=>{dialog.close();trigger.focus();};
      pad.buttons[0]={pressed:true,value:1};
    }""")
    assert frame.evaluate("samplePad()") == 0
    page.evaluate("hideFixtureEditor()")
    assert frame.evaluate("samplePad()") == 0, "held gamepad input must wait for neutral"
    page.evaluate("pad.buttons[0]={pressed:false,value:0}")
    assert frame.evaluate("samplePad()") == 0
    page.evaluate("pad.buttons[0]={pressed:true,value:1}")
    assert frame.evaluate("samplePad()") == 1, "launcher button focus kept gamepad mapping suspended"
    page.evaluate("pad.buttons[0]={pressed:false,value:0}")
    frame.locator("canvas").focus()


    def expect_held(code, bit, down=True):
        frame.wait_for_function("([code,bit,down])=>{const state=getKeys();return ('bits' in state?!!(state.bits&bit):state.keys.includes(code))===down}", arg=[code, bit, down], timeout=3000)

    assert page.evaluate("keyboardPreferences.getLayoutSnapshot().selected") == 'arrows'
    page.evaluate("flushInput()")
    page.keyboard.down("w")
    assert not frame.evaluate("fixtureKeyDown('ArrowUp')"), (game, "Arrow keys preset still maps W")
    page.keyboard.up("w")
    page.evaluate("async()=>{keyboardPreferences.selectLayout('wasd');await flushInput();}")
    page.keyboard.down("w")
    frame.wait_for_function("fixtureKeyDown('ArrowUp')", timeout=3000)
    page.evaluate("async()=>{keyboardPreferences.selectLayout('arrows');await flushInput();}")
    frame.wait_for_function("!fixtureKeyDown('ArrowUp')", timeout=3000)
    frame.evaluate("window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyW',key:'w',repeat:true,bubbles:true}))")
    assert not frame.evaluate("fixtureKeyDown('ArrowUp')")
    page.keyboard.up("w")
    page.evaluate("async()=>{keyboardPreferences.selectLayout('wasd');await flushInput();}")

    page.keyboard.down("w")
    expect_held("ArrowUp", 16)
    page.keyboard.down("ArrowUp")
    page.keyboard.up("w")
    expect_held("ArrowUp", 16)
    page.keyboard.up("ArrowUp")
    expect_held("ArrowUp", 16, False)
    page.keyboard.down("z")
    page.keyboard.down("j")
    page.keyboard.up("z")
    expect_held("KeyZ", 1)
    page.keyboard.up("j")
    expect_held("KeyZ", 1, False)
    for key in ("l", "Space", "ShiftLeft"):
        page.keyboard.down(key)
    for key in ("l", "ShiftLeft"):
        page.keyboard.up(key)
        expect_held("ShiftLeft", 4)
    page.keyboard.up("Space")
    expect_held("ShiftLeft", 4, False)

    page.keyboard.down("k")
    bomb_key = "KeyC" if game == "th19" else "KeyX"
    expect_held(bomb_key, 2)
    page.keyboard.up("k")
    expect_held(bomb_key, 2, False)

    # Touch is already canonical and must not be remapped or own a physical H.
    function_key = "KeyX" if game == "th19" else "KeyC"
    page.keyboard.down("h")
    frame.wait_for_function("code=>fixtureKeyDown(code)", arg=function_key, timeout=3000)
    page.evaluate("touch(true);touch(false)")
    frame.wait_for_function("code=>fixtureKeyDown(code)", arg=function_key, timeout=3000)
    page.keyboard.up("h")
    frame.wait_for_function("code=>!fixtureKeyDown(code)", arg=function_key, timeout=3000)
    page.keyboard.press("Alt+Enter")
    assert page.evaluate("fullscreens") == 1
    expect_held("Enter", 4096, False)

    # Host focus uses the same production receiver as native-window focus.
    page.evaluate("hostKey('KeyJ',true)")
    expect_held("KeyZ", 1)
    page.evaluate("hostKey('KeyJ',false)")
    expect_held("KeyZ", 1, False)
    if game != "th12":
        assert page.evaluate("messages") == 0, (game, "keyboard fell back to queued postMessage")
    else:
        assert page.evaluate("messages") > 0, "th12 production shell uses postMessage"

    page.keyboard.down("w")
    expect_held("ArrowUp", 16)
    frame.evaluate("clearRuntime()")
    frame.evaluate("window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyW',key:'w',keyCode:87,repeat:true,bubbles:true,cancelable:true}))")
    expect_held("ArrowUp", 16, False)
    page.keyboard.up("w")
    expect_held("ArrowUp", 16, False)
    page.keyboard.down("w")
    expect_held("ArrowUp", 16)
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    expect_held("ArrowUp", 16, False)
    page.keyboard.up("w")
    if game == "th09":
        for profile, expected in (("th09-left", "KeyT"), ("th09-right", "Numpad8")):
            frame.evaluate("p=>{clearRuntime();fixtureProfile=p}", profile)
            page.keyboard.down("w")
            expect_held(expected, 16)
            page.keyboard.up("w")
    page.evaluate("owner.dispose();gamepadOwner.dispose()")
    assert errors == [], errors
    page.close()
    return {"game": game, "variant": target["variant"], "keyboardBoundary": "PASS", "transport": "postMessage" if game == "th12" else "synchronous"}


def keyboard_targets(game, variant):
    command = ["node", str(ROOT.parent / "tools/ports/runtime-targets.mjs"), "--input-profile=standard", "--variant=" + variant]
    if game is not None:
        command.append("--game=" + game)
    catalog_targets = json.loads(subprocess.run(command, capture_output=True, text=True, encoding="utf-8", check=True).stdout)
    declared = {(target["game"], target["variant"]): target["kind"] for target in declared_source_targets()}
    targets = [{**target, "kind": declared[target["game"], target["variant"]]}
               for target in catalog_targets if (target["game"], target["variant"]) in declared]
    source_less = [target for target in catalog_targets if (target["game"], target["variant"]) not in declared]
    builds = json.loads((ROOT.parent / "tools/ports/runtime-builds.json").read_text(encoding="utf-8"))["games"]
    for target in source_less:
        build = builds[target["game"]]
        definition = build["variants"][target["variant"]]
        assert build.get("builder") == "prebuilt" and build.get("sourceBuild") is None and definition.get("sourceBuild") is None, (
            f"{target['game']}/{target['variant']} has no declared source-build test owner")
    assert targets, "No source-declared Runtime targets for keyboard receiver testing"
    return targets, source_less


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--workspace", type=Path, default=ROOT.parent, help="Monorepo root")
    parser.add_argument("--game", help="Comma-separated STG products")
    parser.add_argument("--variant", choices=["normal", "multiplayer", "all"], default="all")
    args = parser.parse_args()
    targets, source_less = keyboard_targets(args.game, args.variant)
    launcher = bundle_launcher()
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        try:
            results = []
            for target in targets:
                try:
                    results.append(run(browser, launcher, args.workspace, target))
                except Exception:
                    results.append({"game": target["game"], "variant": target["variant"], "keyboardBoundary": "FAIL", "error": traceback.format_exc()})
                finally:
                    for context in browser.contexts:
                        context.close()
            # Known broken delivery must fail the same shooting assertion.
            try:
                run(browser, launcher, args.workspace, targets[0], broken=True)
            except AssertionError as error:
                assert str(error) == "disconnected receiver did not receive shooting", str(error)
            else:
                raise AssertionError("Known disconnected receiver passed")
        finally:
            browser.close()
    print(json.dumps({"scope": "STG Launcher mapping to source-declared production JS receivers and recorded key sink",
                      "required": len(targets), "executed": len(results), "prebuiltWithoutSourceEvidence": source_less,
                      "negativeControl": "PASS", "keyboardMappingBrowser": results}, ensure_ascii=False))
    if any(row["keyboardBoundary"] != "PASS" for row in results):
        sys.exit(1)


if __name__ == "__main__":
    main()
