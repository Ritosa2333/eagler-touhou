import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../../../'+path,import.meta.url),'utf8');

const purple=path=>read('common/third_party/thprac/thprac/src/thprac/'+path).replaceAll('\r','');
const frame=purple('thprac_games.cpp').split('void GameGuiBegin(')[1].split('#else')[0];
const components=purple('thprac_gui_components.cpp');

test('each native renderer queues numeric editing exactly once before NewFrame',()=>{
  assert.match(frame,/Gui::ImplWin32NewFrame\(\);\s*::ImGui::NewFrame\(\);/);
  assert.match(purple('thprac_gui_impl_win32.cpp'),/void ImplWin32NewFrame\([^)]*\)[\s\S]*ImplWin32UpdateMousePos\(mouseMapping\);/);
  for(const title of ['th06','th07','th08','th08-mp','th10','th11','th13','th14','th15','th16','th17']){
    const cmake=read(`ports/${title}/CMakeLists.txt`);
    assert.match(cmake,/portable\/(?:th15\/)?thprac\.cmake/,title);
    const custom=title==='th06'||title==='th07';
    const source=custom?read(`ports/${title}/src/ThpracImGui.cpp`):purple('portable/sdl.cpp');
    const update=source.slice(source.indexOf('void ImplWin32UpdateMousePos('));
    assert.ok(update.length>1,title);
    if(custom)assert.ok(update.includes('ThpracImGui::SampleInput();'),title);
    const sample=custom?source.slice(source.indexOf('void SampleInput()')):update;
    assert.equal(sample.match(/eagler::thprac::sdl_keyboard_frame\(/g)?.length,1,title);
    assert.ok(!source.includes('io.AddInputCharacter('),`${title}: no duplicate queue`);
  }
});

test('TH06 pause buttons retain all three translations and focus through glossary IDs',()=>{
  const source=purple('thprac_th06.cpp');
  const ids=purple('thprac_locale_def.h').split('enum th_glossary_t {')[1].split('}')[0].split(',').map(k=>k.trim());
  const tables=purple('thprac_locale_def.cpp').split('th_glossary_str[3]')[1].split('\n    {\n').slice(1,4);
  assert.equal(tables.length,3);
  for(const [name,id] of Object.entries({Resume:'TH_RESUME',Exit:'TH_EXIT',Restart:'TH_RESTART',Settings:'TH_TWEAK'})){
    assert.ok(source.includes(`Gui::GuiButton m${name} { ${id},`),name);
    assert.ok(source.includes(`if (m${name}())`),name);
    const index=ids.indexOf(id);
    assert.ok(index>=0,name);
    const labels=tables.map(t=>t.split('\n')[index].trim());
    assert.equal(labels[1],`"${name}",`);
    for(const label of [labels[0],labels[2]])assert.match(label,/^"[^\x00-\x7f]/);
  }
  assert.ok(source.includes('mNavFocus.ForceFocus(TH_RESUME);'));
  assert.ok(components.includes('ImGui::SetItemFocusAlt(LocaleGetStr('));
  assert.ok(components.includes('mLocale != LocaleGet()'));
});
test('older TH08 and TH10 multiplayer shells also bind the canonical native and hosted keyboard paths',()=>{
  for(const title of ['th08','th10-mp']){
    const source=read(`ports/${title}/web/sdl-runtime/shell.mjs`);
    assert.ok(source.includes('createBrowserKeyboard({hostContext:{protocol,game,epoch,'),title);
    assert.ok(source.includes("keyboard.mapNative(event,name==='keydown')"),title);
    assert.ok(source.includes("keyboard.event(message,!!message.down,'hosted')"),title);
  }
});

test('optional keyboard dependencies stay out of core-only and unbound MP builds',()=>{
  assert.match(read('ports/th15/CMakeLists.txt'),/if\(TH15_THPRAC_SOURCE\)\s*include\([^)]*portable\/th15\/thprac.cmake\)\s*endif/);
  for(const title of ['th10-mp','th11-mp','th15-mp']){
    assert.doesNotMatch(read(`ports/${title}/CMakeLists.txt`),/eagler_practice\(|portable\/(?:th15\/)?thprac\.cmake/);
  }
  for(const title of ['th15','th15-mp']){
    assert.doesNotMatch(read(`ports/${title}/web/cpp/sdl/BrowserRuntime.cpp`),/PracticeSdlKeyboard\.hpp/);
  }
});

test('TH07 retains logical reaction keys independently of physical keyboard sampling',()=>{
  const source=read('ports/th07/src/ThpracImGui.cpp'),plugin=purple('thprac_th07.cpp');
  assert.ok(source.includes('BuildGameInputPulse(buttons, g_LastFrameRawInput'));
  assert.ok(source.includes('sdl_keyboard_frame(ImGui::GetIO())'));
  for(const key of ['pressedKeys','previousKeys','repeatedKeys'])assert.ok(plugin.includes(`reinterpret_cast<intptr_t>(&${key})`));
  assert.match(plugin,/pressedKeys = buttons;\s*previousKeys = previous;\s*repeatedKeys = repeat & TH_BUTTON_DIRECTION;\s*GameGuiBegin\([^;]+;\s*THGuiPrac::singleton\(\).Update\(\);/);
});

test('TH10, TH11 and TH15 navigate focused rows through the purple GUI controls',()=>{
  for(const title of ['th10','th11','th15']){
    const source=purple(`thprac_${title}.cpp`);
    for(const part of ['Gui::GuiNavFocus','Gui::GuiCombo','Gui::GuiSlider','THGuiPrac::singleton().Update()'])assert.ok(source.includes(part),title+' '+part);
  }
  const slider=purple('thprac_gui_components.h').split('ImGui::SliderScalar(')[1];
  const combo=components.split('void ComboSelect(')[1];
  for(const direction of ['LEFT','RIGHT']){
    assert.ok(frame.includes(`Gui::InGameInputGet(VK_${direction})`));
    for(const control of [slider,combo])assert.match(control,new RegExp(`ImGui::IsItemFocused\\(\\)[\\s\\S]*?InGameInputGet\\(VK_${direction}\\)`));
  }
  assert.match(components,/ImGui::IsPopupOpen[\s\S]*?if \(!has_active_popup\)\s*ImGui::SetWindowFocus/);
});

test('the shared SDL backend filters window IDs before dispatch and cancels pending input',()=>{
  const source=purple('portable/sdl.cpp');
  const event=source.split('void pointer_event(')[1];
  assert.ok(event.indexOf('!eagler::input::IsGameWindowEvent(event)') >= 0);
  assert.ok(event.indexOf('!eagler::input::IsGameWindowEvent(event)') < event.indexOf('switch (event.type)'));
  assert.match(event,/SDL_EVENT_WINDOW_FOCUS_LOST:[\s\S]*?SDL_EVENT_WILL_ENTER_BACKGROUND:\s*reset_input\(\);/);
  assert.match(event,/SDL_EVENT_FINGER_CANCELED\)[\s\S]*?p.touch==t.touchID && p.finger==t.fingerID\) cancel_pointer\(\);/);
  const reset=source.split('void reset_input()')[1].split('void cancel_pointer()')[0];
  for (const operation of ['touches.reset()', 'cancel_pointer()', 'g_input_opt.reset()', 'io.KeysDown', 'io.InputQueueCharacters.clear()'])
    assert.ok(reset.includes(operation),operation);
  assert.match(source,/ActiveIdSource == ImGuiInputSource_Mouse\)\s*ImGui::ClearActiveID\(\);/);
});

test('gesture hosts dispatch a contact only once and retain SDL window cancellation',()=>{
  const source=purple('portable/sdl.cpp');
  assert.match(source,/case SDL_EVENT_FINGER_CANCELED:\s*\{\s*if \(source == FingerSource::Gestures\) return;/);
  for(const title of ['th08','th08-mp','th10','th11']){
    const host=read('ports/'+title+'/web/cpp/sdl/'+(title==='th11'?'Application':'GameHost')+'.cpp');
    assert.match(host,/Sdl::pointer_event\(event,\s*THPrac::Sdl::FingerSource::Gestures\)/,title);
    assert.match(host,/Sdl::route_touch\(/,title);
    assert.match(host,/IsGameWindowEvent\(event\)/,title);
  }
  const poll=read('ports/th08-mp/web/cpp/sdl/GameHost.cpp').split('void poll()')[1];
  const guard=poll.indexOf('!eagler::input::IsGameWindowEvent(event)');
  assert.ok(guard>=0&&guard<poll.indexOf('HandleRoomChatEvent(event)'));
  assert.match(poll,/CancelsPointerInput\(event\)\)cancel_touch\(\)/);
  assert.match(purple('portable/th15/overlay.cpp'),/Sdl::pointer_event\(event, Sdl::FingerSource::Gestures\);\s*#else\s*Sdl::pointer_event\(event\);/);
});

test('TH08 filters only a new offline sample between pause handling and recording',()=>{
  const source=purple('thprac_th08.cpp');
  const hook=source.split('void th08_unpause_prevent_desync(')[1].split('MOD_HOOK(')[0];
  assert.match(source,/MOD_HOOK\(th08::GameplayScene::update_ascii, BEFORE_CALL, &th08::GameplayScene::synchronize\)/);
  assert.match(source,/bool mutableGame\(\) \{ return playing\(\) && !replay && !online\(\);/);
  for(const condition of ['!mutableGame()', 'self.playing_replay', 'menu.replay()', '!self.paused',
                         'menu.pause_state', 'menu.supervisor_state != 2', '!self.dialogue.present()'])
    assert.ok(hook.includes(condition),condition);
  assert.match(hook,/if \(self.recording_game\) \{\s*self.recording.input.physical &= ~th08::Shoot;\s*\} else \{/);
  assert.doesNotMatch(hook,/recording\.input\.(current|previous)/);
  for(const title of ['th08','th08-mp']){
    const root='ports/'+title+'/web/cpp/game/';
    const scene=read(root+'GameplayScene.cpp');
    assert.match(scene,/GameplayScene::update_ascii\(\)\{[^]*?menus\.update_pause\(\);[^]*?synchronize\(\);/);
    assert.match(scene,/bind\(ascii_calc,1,false/);
    assert.match(scene,/bind\(record_calc,17,false/);
    assert.match(read(root+'Dialogue.hpp'),/state\.message>=0\|\|state\.message==-2/);
    assert.match(read(root+'ReplayStream.cpp'),/state\.current=state\.physical/);
  }
});

test('TH12 and TH128 keep the first demo available after a long practice session',async()=>{
  const {TitleScenes}=await import('../../../ports/th12/src/title-scenes.mjs');
  const {OriginalTitleDemoClock}=await import('../../../ports/th128/site/runtime/original-title-scenes.mjs');
  const title=new TitleScenes({practiceEnabled:true});
  const source=read('ports/th128/site/play.mjs');
  const begin=source.indexOf('const canDemo=');
  const end=source.indexOf('\n}',begin);
  assert.ok(begin>=0&&end>begin);
  // Run the actual title dispatch with a ready, visible, advancing title.
  // Use the original clock and collect requests instead of opening files.
  const {runInNewContext}=await import('node:vm');
  const module={_th128_frame:()=>1};
  const state={module,active:true,pressed:new Set(),thpracUIEnabled:true};
  const demos=[];
  const tick=runInNewContext('(async()=>{'+source.slice(begin,end)+'\n})',{
    state,owner:{module,prepared:true},frame:0,snapshot:{page:0,ready:1,transitioning:0},
    menu:{},document:{hidden:false},practiceMenu:null,thpracToolsPanel:null,
    isImportedResourceMode:()=>true,titleDemoClock:new OriginalTitleDemoClock(),
    startTitleDemo:demo=>demos.push(demo.name),
  });
  const advance=async count=>{for(let i=0;i<count;i++){title.tick(0);await tick();}};
  await advance(1801);
  assert.equal(title.state.scene,'title');
  assert.equal(demos.length,0);
  state.thpracUIEnabled=title.practiceEnabled=false;
  await advance(1799);
  assert.equal(title.state.scene,'title');
  assert.equal(demos.length,0);
  await advance(1);
  assert.equal(title.state.scene,'demo');
  assert.deepEqual(demos,['demo0.rpy']);
});
