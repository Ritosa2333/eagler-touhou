"""Build the THAD room transport and assemble the multiplayer runtime."""
import os
from pathlib import Path
import shutil
import subprocess

ASSETS = Path(__file__).resolve().parents[1] / "multiplayer"
EXTRA_FILES = ("room.mjs", "room-scripts.mjs", "room-wire.mjs", "room-wire.wasm",
               "rollback-preview.mjs", "ph3-rollback.wasm")


def replace(source, anchor, replacement):
    if source.count(anchor) != 1:
        raise ValueError("Unexpected THAD runtime source: " + anchor)
    return source.replace(anchor, replacement, 1)


def edit(path, changes):
    source = path.read_text(encoding="utf-8")
    for anchor, replacement in changes:
        source = replace(source, anchor, replacement)
    path.write_text(source, encoding="utf-8", newline="\n")


def build_transport(output, common, env):
    sdk = Path(env["EMSDK"])
    compiler = next((p for p in (sdk / "upstream/emscripten/emcc.py", sdk / "install/emscripten/emcc.py")
                     if p.is_file()), None)
    if compiler is None:
        raise ValueError("The Emscripten SDK does not contain emcc.py")
    env = {**env, "EM_CONFIG": env.get("EM_CONFIG", str(sdk / ".emscripten"))}
    units = ("BrowserPeerTransport", "NetplayProtocol", "NetplayCore", "NetplaySession", "SessionChannel")
    subprocess.run([
        env["PH3_PYTHON"], str(compiler), "-std=c++20", "-O3", "-flto", "-sDEFAULT_TO_CXX=1",
        "-I", str(common / "include"), "-I", str(ASSETS), str(ASSETS / "room-wire.cpp"),
        *(str(common / "src/netplay" / (unit + ".cpp")) for unit in units),
        "-sMODULARIZE=1", "-sEXPORT_ES6=1", "-sENVIRONMENT=web",
        "-sEXPORTED_RUNTIME_METHODS=ccall,UTF8ToString,HEAPU32", "--no-entry",
        "-o", str(output / "room-wire.mjs"),
    ], env=env, check=True)


def build_prediction(runtime, env):
    sdk = Path(env["EMSDK"])
    suffix = ".exe" if os.name == "nt" else ""
    dirs = (sdk / "upstream/bin", sdk / "install/bin")
    binaryen = next((path for path in dirs if all((path / (tool + suffix)).is_file()
                for tool in ("wasm-dis", "wasm-as", "wasm-opt"))), None)
    if binaryen is None:
        raise ValueError("The Emscripten SDK does not contain Binaryen")
    subprocess.run([env["PH3_PYTHON"], str(ASSETS / "wasm-journal.py"), str(runtime / "ph3-open.wasm"),
                    str(runtime / "ph3-rollback.wasm"), str(binaryen)], env=env, check=True)


def adapt_runtime(runtime):
    for name in ("room.mjs", "room-scripts.mjs", "rollback-preview.mjs"):
        shutil.copyfile(ASSETS / name, runtime / name)
    edit(runtime / "eagler-host.mjs", [
        ("emit('transfer',{mode:'data',loaded:bytes.byteLength,total:bytes.byteLength,files});\n}",
         """emit('transfer',{mode:'data',loaded:bytes.byteLength,total:bytes.byteLength,files});
 const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
 return Array.from(hash,byte=>byte.toString(16).padStart(2,'0')).join('');
}"""),
    ])
    edit(runtime / "ph3-open.mjs", [
        ("wasmExports = await createWasm();", """Module['thadGuardImports']?.(wasmImports);
Module['ph3StackSave'] = stackSave;
Module['ph3StackRestore'] = stackRestore;
Object.defineProperty(Module,'thadHeapU32',{get:()=>HEAPU32});
wasmExports = await createWasm();
if(wasmExports.thad_journal_begin) Module.thadJournal={
 begin:wasmExports.thad_journal_begin,restore:wasmExports.thad_journal_restore,
 mark:wasmExports.thad_journal_mark,failed:wasmExports.thad_journal_failed,
};"""),
    ])
    edit(runtime / "shell.mjs", [
        ("import createWoo from './ph3-open.mjs';", """import createWoo from './ph3-open.mjs';
import {createRoomInput,readRoomOptions,startRoom} from './room.mjs';
import {prepareRoomScripts} from './room-scripts.mjs';
import {createRollbackPreview,supportsRollback} from './rollback-preview.mjs';"""),
        ("const saveRoot='/savethad';", """const saveRoot='/savethadmp';
const roomInput=createRoomInput();
const prediction=supportsRollback()?createRollbackPreview():null;
let roomConfig=null,room=null,roomFinished=false,contentHash=null,roomTitle=false;"""),
        ("if(path.toLowerCase().startsWith('savethad/'))path=path.slice('savethad/'.length);",
         "if(path.toLowerCase().startsWith(saveRoot.slice(1)+'/'))path=path.slice(saveRoot.length);"),
        ("function sampleGamepad(){", "function sampleGamepad(seat=0){"),
        ("const bits=window.__eaglerGamepadInputBridge.sample(0);",
         "const bits=window.__eaglerGamepadInputBridge.sample(seat);"),
        ("if(launched)throw Error('Cannot configure a running game');",
         """if(room||launched&&!roomTitle)throw Error('Cannot configure a running game');
 roomConfig=readRoomOptions(message.options);"""),
        ("options=normalizeOptions(message.options);musicMode=message.music;applyTouchConfig();",
         """options=normalizeOptions(message.options);Module.eaglerOptions=options;
 musicMode=message.music;applyTouchConfig();"""),
        ("function launch(){", "function launchNative(){"),
        ("updateGamepads();canvas.focus({preventScroll:true});", "updateGamepads();if(!roomTitle)canvas.focus({preventScroll:true});"),
        ("normalizedY,performance.now()],['number','number','number','number','number']);",
         """normalizedY,performance.now(),roomFinished?-1:roomConfig?.seat??-1,Number(roomInput.focusHeld())],
  ['number','number','number','number','number','number','number']);"""),
        ("async function command(message){", ROOM_COMMANDS + "\nasync function command(message){"),
        ("case 'launch':launch();return {};", """case 'prepare-room':return prepareRoom();
 case 'launch':await launch();return {};
 case 'spectator-playback':if(!room?.control)throw Error('Spectator playback is unavailable');return room.control(message);"""),
        ("case 'keyboard':{const dik=DIK[runtimeKeyboardCode(message)];if(dik!==undefined)setSource(keyboard,dik,!!message.down);return {};}",
         """case 'keyboard':{
  const code=runtimeKeyboardCode(message);
  if(roomTitle||diagnostics.phase==='disconnected')return {};
  if(roomConfig&&!roomFinished){if(!roomConfig.spectator)roomInput.key(code,!!message.down);return {};}
  const dik=DIK[code];if(dik!==undefined)setSource(keyboard,dik,!!message.down);return {};
 }"""),
        ("const byKey={z:'KeyZ',x:'KeyX',r:'KeyR',", "const byKey={z:'KeyZ',x:'KeyX',c:'KeyC',r:'KeyR',"),
        ("function clearSource(source){", "function clearSource(source){roomInput.clear();"),
        ("window.addEventListener('blur',", ROOM_KEYBOARD + "\nwindow.addEventListener('blur',"),
        ("case 'touch-controls':applyTouchControls(message);return {};", "case 'touch-controls':if(!roomTitle)applyTouchControls(message);return {};"),
        ("case 'direct-touch':directTouch(message);return {};", "case 'direct-touch':if(!roomTitle)directTouch(message);return {};"),
        ("async function resumeAudio(){", "async function resumeAudio(){if(diagnostics.phase==='disconnected')return;"),
        ("window.addEventListener('pagehide',()=>{if(Module&&ready)",
         "window.addEventListener('pagehide',()=>{room?.close();if(Module&&ready)"),
        ("if(!firstFrame&&presented>0){", "if(!roomTitle&&!firstFrame&&presented>0&&(!roomConfig||Module._thad_coop_frame()>0)){"),
        ("createWoo({canvas,noInitialRun:true,", """createWoo({canvas,noInitialRun:true,
  locateFile:(file,base)=>base+(prediction&&file==='ph3-open.wasm'?'ph3-rollback.wasm':file),
  thadGuardImports:prediction?.guardImports,thadPrediction:prediction,"""),
        ("await mountManagedData(Module,{game,parentWindow:parent,query,emit});",
         "contentHash=await mountManagedData(Module,{game,parentWindow:parent,query,emit});\n prepareRoomScripts(Module.FS);"),
        ("startHealth();emit('ready');", "startHealth();emit('ready',{roomPreview:true});"),
    ])


ROOM_COMMANDS = """async function prepareRoom(){
 if(!configured||roomConfig||room||launched&&!roomTitle)throw Error('THAD room title is unavailable');
 if(!roomTitle){
  roomTitle=true;
  Module._thad_coop_set_room_title_preview(1);
  launchNative();
  void resumeAudio();
 }
 for(;;){
  if(diagnostics.phase==='error')throw Error(diagnostics.errors.at(-1));
  if(diagnostics.presentedFrames>Module.thadTitleReadyAfter)return {presented:true};
  await new Promise(requestAnimationFrame);
 }
}

function startGame(){
 const fromTitle=roomTitle;
 roomTitle=false;
 firstFrame=false;
 launchNative();
 if(fromTitle)canvas.focus({preventScroll:true});
 void resumeAudio();
}

function stopRoom(reason){
 diagnostics.phase='disconnected';
 window.__eaglerNetplayLanActive=false;
 window.__eaglerNetplayFailed=true;
 window.__eaglerNetplayError=reason;
 clearSource(keyboard);
 cancelTouches();
 suspendAudio();
 emit('runtime-info',{netplayStopped:true});
}

async function launch(){
 if(!roomConfig){
  if(roomTitle)Module._thad_coop_set_room_title_preview(0);
  startGame();
  return;
 }
 if(room)return;
 if(!configured||!contentHash)throw Error('Import THAD 1.10a before starting a room');
 room=await startRoom({
  game:Module,config:roomConfig,options,contentHash,input:roomInput,prediction,
  sampleGamepad:()=>sampleGamepad(roomConfig.seat),
  onStart:startGame,onFinish:()=>{roomFinished=true;window.__eaglerNetplayLanActive=false;},
  onDisconnect:stopRoom,onError:fail,
  onStatus:state=>{
   diagnostics.online=state;
   window.__eaglerNetplayLanActive=true;
   window.__eaglerNetplayLanFrame=state.frame;
   window.__eaglerNetplayLanConfirmed=state.confirmed-1;
   window.__eaglerNetplayLanRollback=state.prediction?.corrections??0;
   window.__eaglerNetplayInputDelayFrames=roomConfig.delay;
  },
  onPlayback:value=>{diagnostics.spectator=value;emit('runtime-info',{spectatorPlayback:value});},
 });
}
"""



ROOM_KEYBOARD = """for(const type of ['keydown','keyup'])window.addEventListener(type,event=>{
 if(!roomTitle&&(!roomConfig||roomFinished)||event.defaultPrevented)return;
 const down=type==='keydown',code=runtimeKeyboardCode(event);
 if(!roomInput.accepts(code)||down&&(event.altKey||event.metaKey||event.isComposing))return;
 event.preventDefault();
 if(!roomTitle&&!roomConfig.spectator)roomInput.key(code,down);
},{capture:true});"""
