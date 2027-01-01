/** Main8980–9480 touch behavior. Synthetic DOM/geometry/native-message ports;
 * not device pointer, mobile Safari, visual, playable game or latency acceptance. */
import {test, beforeAll as before, afterAll as after, afterEach} from 'vitest';
import assert from 'node:assert/strict';
import {mkdir, mkdtemp, rm} from 'node:fs/promises';
import {existsSync, writeFileSync} from 'node:fs';
import {resolve, dirname} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {installMountedDom} from './mounted-dom-environment.mjs';
const root = fileURLToPath(new URL('../../', import.meta.url));
let work, env, createPlayerTouch, active = [];
before(async () => {
  env = installMountedDom(); await mkdir(resolve(root, '.cache'), {recursive: true});
  work = await mkdtemp(resolve(root, '.cache/touch-main-')); const outfile = resolve(work, 'touch.mjs');
  await build({entryPoints: [resolve(root, 'app/services/player-touch.ts')], outfile, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent',
    plugins: [{name: 'authored-main', setup(ctx) {ctx.onResolve({filter: /^\.\.?\/.*\.mjs$/}, args => {
      const path = resolve(dirname(args.importer), args.path), authored = path.slice(0, -4) + '.mts';
      if (path.startsWith(resolve(root, 'src') + '/') && existsSync(authored)) return {path: authored};
    });}}]}); ({createPlayerTouch} = await import(pathToFileURL(outfile).href));
});
afterEach(() => {for (const f of active) f.touch.dispose(); active = []; env.document.body.replaceChildren(); assert.deepEqual(env.errors, []);});
after(async () => {env?.close(); if (work) await rm(work, {recursive: true, force: true});});
function fixture({game = 'th06', ios = false, movement = 'touch', focus = 'hold-button', spectator = false, fireState, zoomPort} = {}) {
  const elements = Object.fromEntries(['frame', 'directSurface', 'fire', 'focus', 'functionKey', 'escape', 'bomb', 'restart', 'joystick', 'joystickKnob', 'thpracBackspace'].map(name => [name, env.document.createElement('div')]));
  const u = env.document.createElement('button'); u.dataset.thpracKey = 'U'; elements.thpracKeys = [u];
  for (const element of [...Object.values(elements).filter(x => !Array.isArray(x)), u]) env.document.body.append(element);
  let measures = 0, editing = false, refocused = 0, zoomActive = false;
  elements.frame.getBoundingClientRect = () => {measures++; return {left: 10, top: 20, width: 400, height: 600};};
  elements.joystick.getBoundingClientRect = () => ({left: 0, top: 0, width: 100, height: 100});
  const sent = [], listeners = new Set(), zoomCalls = [];
  let context = {target: {postMessage(message) {sent.push(message);}}, targetOrigin: 'https://launcher.invalid', protocol: 'eagler-touhou/1', game, epoch: 1, ready: true, launched: true, spectator};
  const native = {target: new env.window.EventTarget(), epoch: 1, document: {}, game, music: 'none'};
  const settings = {gameId: game, options: {touchEnabled: true, touchMovementMode: movement, touchFocusMode: focus, touchSensitivity: 1, thpracTouchControlsEnabled: true}};
  let fireEnabled = true;
  fireState ??= {getEnabled: () => fireEnabled, setEnabled(value) {fireEnabled = value;}};
  const touch = createPlayerTouch({runtime: {getInputContext: () => context, getSnapshot: () => context,
    getMidiEventContext: () => native, subscribe(fn) {listeners.add(fn); return () => listeners.delete(fn);}},
    getSettings: () => settings, fireState, editing: () => editing, playerOpen: () => true, iosWebKitTouch: ios,
    refocus() {refocused++;}, elements, zoom: zoomPort ?? {isActive: () => zoomActive, beginPointer(e) {zoomCalls.push(['down', e.pointerId]);}, movePointer(e) {zoomCalls.push(['move', e.pointerId]);}, endPointer(e) {zoomCalls.push(['up', e.pointerId]);}, cancelGesture() {}},
    document: env.document, window: env.window});
  const f = {touch, elements, sent, settings, native, zoomCalls, measures: () => measures, refocused: () => refocused,
    edit(value) {editing = value; touch.sync();}, zoom(value) {zoomActive = value;},
    epoch(value) {context = {...context, epoch: value}; native.epoch = value; for (const fn of listeners) fn();},
    pointer(name, type, values = {}) {const event = new env.window.PointerEvent(type, {bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch', clientX: 210, clientY: 320, ...values}); elements[name].dispatchEvent(event); return event;},
    click(name, detail = 0) {elements[name].dispatchEvent(new env.window.MouseEvent('click', {bubbles: true, cancelable: true, detail}));},
    iosEvent(name, type, touches) {const event = new env.window.Event(type, {bubbles: true, cancelable: true}); Object.defineProperty(event, 'changedTouches', {value: touches}); elements[name].dispatchEvent(event); return event;},
  }; active.push(f); return f;
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
test('TH128 Z owns charge while author auto-fire remains on', async () => {
  const f=fixture({game:'th128'}), keys=()=>f.sent.filter(message=>message.command==='keyboard').map(message=>[message.code,message.down]);
  f.touch.syncControls(); assert.equal(f.sent.at(-1).fireEnabled,true);
  f.pointer('functionKey','pointerdown');
  await wait(75);
  assert.deepEqual(keys(),[['KeyZ',true]]);
  f.pointer('functionKey','pointerup'); await wait(75);
  assert.deepEqual(keys(),[['KeyZ',true],['KeyZ',false]]);
  f.pointer('functionKey','pointerdown',{pointerId:2});
  f.pointer('functionKey','pointercancel',{pointerId:2});
  assert.deepEqual(keys().slice(2),[['KeyZ',true],['KeyZ',false]]);
  assert.equal(f.touch.getSnapshot().fireEnabled,true);
});
test('th128 receives panel state and can close it from the runtime', () => {
  const f = fixture({game: 'th128'});
  f.settings.options.thpracEnabled = true;
  f.pointer('thpracBackspace', 'pointerdown');
  assert.equal(f.sent.at(-1).thpracMobilePanelsVisible, true);
  assert.equal(f.touch.getSnapshot().thpracMenuOpen, true);
  f.native.target.dispatchEvent(new env.window.CustomEvent('eagler-thprac-menu', {
    detail: {open: false, practice: false, mobile: false},
  }));
  assert.equal(f.touch.getSnapshot().thpracMenuOpen, false);
  assert.equal(f.sent.at(-1).thpracMobilePanelsVisible, false);
  assert.equal(f.sent.some(message => message.command === 'keyboard'), false);
});
test('TH01 slide holds and releases even with an old focus preference', () => {
  for (const focus of ['two-finger', 'toggle-button']) {
    const f = fixture({game: 'th01', focus});
    f.pointer('focus', 'pointerdown'); assert.equal(f.sent.at(-1).focusEnabled, true);
    f.pointer('focus', 'pointerup'); assert.equal(f.sent.at(-1).focusEnabled, false);
    f.pointer('focus', 'pointerdown'); f.pointer('focus', 'pointercancel'); assert.equal(f.sent.at(-1).focusEnabled, false);
  }
  const f = fixture({game: 'th01', focus: 'two-finger', ios: true});
  f.iosEvent('focus', 'touchstart', [{identifier: 1}]); assert.equal(f.sent.at(-1).focusEnabled, true);
  f.iosEvent('focus', 'touchcancel', [{identifier: 1}]); assert.equal(f.sent.at(-1).focusEnabled, false);
});
test('TH03 fire is a persistent toggle like TH02 and TH04', () => {
  const f=fixture({game:'th03'});
  f.touch.syncControls(); assert.equal(f.sent.at(-1).fireEnabled,true);
  f.pointer('fire','pointerdown'); f.pointer('fire','pointerup');
  assert.equal(f.touch.getSnapshot().fireEnabled,false);
  f.pointer('fire','pointerdown'); f.pointer('fire','pointerup');
  assert.equal(f.touch.getSnapshot().fireEnabled,true);
  assert.equal(f.sent.at(-1).fireEnabled,true);
});
test('TH16 desktop startup does not send the saved touch auto-fire as held Z', () => {
  const f = fixture({game: 'th16'});
  f.settings.options.touchEnabled = false;
  f.touch.syncControls();
  assert.equal(f.sent.at(-1).fireEnabled, false);
  assert.equal(f.touch.getSnapshot().fireEnabled, true);
  f.settings.options.touchEnabled = true;
  f.touch.syncControls();
  assert.equal(f.sent.at(-1).fireEnabled, true);
});
test('declared native actions hold A/B/C/D together without keyboard or auto-fire ownership', () => {
  const f=fixture({game:'th075'});
  for(const [index,name] of ['fire','bomb','focus','functionKey'].entries())f.pointer(name,'pointerdown',{pointerId:index+1});
  assert.equal(f.sent.at(-1).actionButtons,15);
  assert.equal(f.sent.at(-1).fireEnabled,false);
  assert.equal(f.sent.filter(m=>m.command==='keyboard').length,0);
  f.pointer('bomb','pointercancel',{pointerId:2});
  assert.equal(f.sent.at(-1).actionButtons,11);
  f.touch.cancelPointers();assert.equal(f.sent.at(-1).actionButtons,0);
});
test('iOS native actions retain the other finger and cancel on epoch replacement', () => {
  const f=fixture({game:'th075',ios:true});
  f.iosEvent('fire','touchstart',[{identifier:1},{identifier:2}]);
  f.iosEvent('fire','touchend',[{identifier:1}]);assert.equal(f.sent.at(-1).actionButtons,1);
  f.iosEvent('focus','touchstart',[{identifier:3}]);assert.equal(f.sent.at(-1).actionButtons,3);
  f.epoch(2);f.touch.syncControls();assert.equal(f.sent.at(-1).actionButtons,0);
});
test('direct contacts preserve independent IDs and normalized iframe coordinates with gesture-cached rect', () => {
  const f = fixture(); f.pointer('directSurface', 'pointerdown'); f.pointer('directSurface', 'pointermove', {clientX: 410, clientY: 620});
  f.pointer('directSurface', 'pointerdown', {pointerId: 2, clientX: 110, clientY: 170});
  f.pointer('directSurface', 'pointerup', {pointerId: 1}); f.pointer('directSurface', 'pointercancel', {pointerId: 2});
  assert.deepEqual(f.sent.map(x => [x.type, x.id]), [['down', -1000000], ['move', -1000000], ['down', -1000001], ['up', -1000000], ['up', -1000001]]);
  assert.equal(f.sent[0].x, .5); assert.equal(f.sent[1].x, 1); assert.equal(f.sent[1].y, 1); assert.equal(f.measures(), 1);
});
test('direct lost capture releases once and hidden surface creates no movement', () => {
  const f = fixture(); f.pointer('directSurface', 'pointerdown'); f.pointer('directSurface', 'lostpointercapture'); f.pointer('directSurface', 'pointerup');
  assert.equal(f.sent.filter(x => x.type === 'up').length, 1); f.sent.length = 0;
  f.elements.directSurface.hidden = true; f.pointer('directSurface', 'pointerdown'); assert.deepEqual(f.sent, []);
});
test('TH02 iOS ignores a cancellation from a retired gesture while a new contact is held', () => {
  const f = fixture({game: 'th02', ios: true});
  const old = {identifier: 7, clientX: 210, clientY: 320};
  const current = {...old, identifier: 8};
  const send = (type, ...contacts) => f.iosEvent('directSurface', type, contacts);
  send('touchstart', old);
  f.touch.cancelPointers();
  f.sent.length = 0;
  send('touchstart', current);
  send('touchcancel', old);
  send('touchmove', {...current, clientX: 220});
  send('touchcancel', current);
  send('touchend', current);
  assert.deepEqual(f.sent.map(x => x.type ?? x.command), ['down', 'move', 'touch-cancel']);
});
test('TH02 cancelled contacts do not complete a menu tap', () => {
  const f = fixture({game: 'th02'});
  f.pointer('directSurface', 'pointerdown'); f.pointer('directSurface', 'pointercancel');
  f.pointer('directSurface', 'lostpointercapture');
  assert.deepEqual(f.sent.map(x => x.type ?? x.command), ['down', 'touch-cancel']);
  const ios = fixture({game: 'th02', ios: true}), contact = {identifier: 7, clientX: 210, clientY: 320};
  ios.iosEvent('directSurface', 'touchstart', [contact]);
  ios.iosEvent('directSurface', 'touchcancel', [contact]);
  assert.deepEqual(ios.sent.map(x => x.type ?? x.command), ['down', 'touch-cancel']);
});
const contactGames = ['th01', 'th02', 'th03', 'th04', 'th13', 'th143', 'th15', 'th17'];
const cancellations = ['pointercancel', 'lostpointercapture', 'touchcancel'];
test.each(contactGames.flatMap(game => cancellations.map(reason => [game, reason])))('%s %s retires just the matching finger', (game, reason) => {
  const ios = reason === 'touchcancel', f = fixture({game, ios});
  const send = (type, id) => {
    if (ios) f.iosEvent('directSurface', type, [{identifier: id, clientX: 210, clientY: 320}]);
    else f.pointer('directSurface', type, {pointerId: id});
  };
  const down = ios ? 'touchstart' : 'pointerdown', up = ios ? 'touchend' : 'pointerup';
  send(down, 1); send(down, 2);
  send(reason, 3); send(reason, 2); send(up, 2);
  send(ios ? 'touchmove' : 'pointermove', 1);
  send(down, 2); send(up, 2); send(up, 1);
  assert.deepEqual(f.sent.map(m => [m.type ?? m.command, m.id]), [
    ['down', -1000000], ['down', -1000001], ['touch-cancel', -1000001],
    ['move', -1000000], ['down', -1000002], ['up', -1000002], ['up', -1000000],
  ]);
});
test.each(['th02', 'th03', 'th04'])('%s retires an old drag on resize without dropping a held button', game => {
  const f = fixture({game});
  f.pointer('focus', 'pointerdown', {pointerId: 2});
  f.click('bomb');
  f.click('escape');
  const held = f.sent.at(-1);
  f.pointer('directSurface', 'pointerdown');
  f.sent.length = 0;
  env.window.dispatchEvent(new env.window.Event('resize')); // same frame
  f.pointer('directSurface', 'pointermove');
  f.elements.frame.getBoundingClientRect = () => ({left: 10, top: 20, width: 800, height: 600});
  env.window.dispatchEvent(new env.window.Event('resize'));
  f.pointer('directSurface', 'pointermove', {clientX: 211});
  f.pointer('directSurface', 'pointerup');
  assert.deepEqual(f.sent.map(m => m.type ?? m.command), ['move', 'touch-cancel', 'touch-controls']);
  assert.deepEqual(f.sent.at(-1), held);
  f.pointer('focus', 'pointerup', {pointerId: 2});
  assert.equal(f.sent.at(-1).focusEnabled, false);
  f.pointer('directSurface', 'pointerdown');
  assert.equal(f.sent.at(-1).x, 1 / 4);
});
test('iOS resize keeps automatic fire and ignores the previous touch identifier', () => {
  const f = fixture({game: 'th03', ios: true});
  const finger = [{identifier: 3, clientX: 210, clientY: 320}];
  f.touch.syncControls();
  f.iosEvent('directSurface', 'touchstart', finger);
  f.sent.length = 0;
  f.elements.frame.getBoundingClientRect = () => ({left: 30, top: 20, width: 400, height: 600});
  env.document.dispatchEvent(new env.window.Event('fullscreenchange'));
  f.iosEvent('directSurface', 'touchmove', finger);
  f.iosEvent('directSurface', 'touchend', finger);
  assert.deepEqual(f.sent.map(m => m.type ?? m.command), ['touch-cancel', 'touch-controls']);
  assert.equal(f.sent.at(-1).fireEnabled, true);
  f.iosEvent('directSurface', 'touchstart', finger);
  assert.equal(f.sent.at(-1).x, 180 / 400);
});
test.each(contactGames)('%s resize retires the whole old gesture before the next frame-relative press', game => {
  const f = fixture({game});
  f.touch.syncControls();
  const controls = f.sent.pop();
  f.pointer('directSurface', 'pointerdown');
  env.window.dispatchEvent(new env.window.Event('resize')); // unchanged frame
  f.pointer('directSurface', 'pointermove');
  f.elements.frame.getBoundingClientRect = () => ({left: 10, top: 20, width: 600, height: 400});
  env.window.dispatchEvent(new env.window.Event('resize'));
  f.pointer('directSurface', 'pointermove'); f.pointer('directSurface', 'pointerup');
  f.pointer('directSurface', 'pointerdown');
  assert.deepEqual(f.sent.map(m => [m.type ?? m.command, m.id]), [
    ['down', -1000000], ['move', -1000000], ['touch-cancel', undefined], ['touch-controls', undefined], ['down', -1000001],
  ]);
  assert.equal(f.sent.at(-1).x, 1 / 3);
  f.pointer('directSurface', 'pointerup');
  // A released first tap is still armed in older packages.
  f.elements.frame.getBoundingClientRect = () => ({left: 10, top: 20, width: 400, height: 600});
  env.window.dispatchEvent(new env.window.Event('resize'));
  assert.equal(f.sent.at(-2).command, 'touch-cancel');
  assert.equal('id' in f.sent.at(-2), false);
  assert.equal(f.sent.at(-1).command, 'touch-controls');
  assert.deepEqual(f.sent.at(-1), controls);
});
test.each(['pointercancel', 'lostpointercapture', 'touchcancel'])('TH20 %s ends only the interrupted zoom and gameplay contact', reason => {
  const ios = reason === 'touchcancel', f = fixture({game: 'th20', ios});
  const send = (type, id) => {
    if (ios) f.iosEvent('directSurface', type, [{identifier: id, clientX: 210, clientY: 320}]);
    else f.pointer('directSurface', type, {pointerId: id});
  };
  const down = ios ? 'touchstart' : 'pointerdown', up = ios ? 'touchend' : 'pointerup';
  f.zoom(true);
  send(down, 1);
  send(reason, 90); // Unrelated controls cannot cancel a movement contact.
  send(down, 2);
  send(reason, 2);
  send(up, 2);
  send(ios ? 'touchmove' : 'pointermove', 1);
  send(up, 1);
  send(down, 2);
  send(up, 2);
  assert.deepEqual(f.zoomCalls, [['down', 1], ['down', 2], ['up', 2], ['move', 1], ['up', 1], ['down', 2], ['up', 2]]);
  assert.deepEqual(f.sent.map(x => [x.type ?? x.command, x.id]), [
    ['down', -1000000], ['down', -1000001], ['touch-cancel', -1000001],
    ['move', -1000000], ['up', -1000000],
    ['down', -1000002], ['up', -1000002],
  ]);
});
test.each(['pen', 'mouse'])('drawing tablet %s pointer moves through the direct stream', pointerType => {
  const f = fixture(); f.pointer('directSurface', 'pointerdown', {pointerType}); f.pointer('directSurface', 'pointermove', {pointerType, clientX: 300}); f.pointer('directSurface', 'pointerup', {pointerType});
  assert.deepEqual(f.sent.filter(x=>x.command==='direct-touch').map(x=>x.type), ['down','move','up']);
});
test('iOS owns native touch sequence and HUD does not refocus an active movement contact', () => {
  const f = fixture({ios: true}); const contact = {identifier: 7, clientX: 210, clientY: 320};
  f.pointer('directSurface', 'pointerdown'); assert.deepEqual(f.sent, []);
  f.iosEvent('directSurface', 'touchstart', [contact]); f.pointer('bomb', 'pointerdown'); assert.equal(f.refocused(), 0);
  f.iosEvent('directSurface', 'touchend', [contact]); f.pointer('bomb', 'pointerdown'); assert.equal(f.refocused(), 1);
  assert.deepEqual(f.sent.filter(x => x.command === 'direct-touch').map(x => x.type), ['down', 'up']);
});
test('iOS compatibility pointer IDs cannot move or release a different native touch', () => {
  const f = fixture({ios: true});
  const a = {identifier: 1, clientX: 110, clientY: 320};
  const b = {identifier: 2, clientX: 310, clientY: 320};
  f.iosEvent('directSurface', 'touchstart', [a, b]);
  const [first, second] = f.sent;
  // The PointerEvent for a can have the same numeric ID as Touch b.
  for (const type of ['pointermove', 'pointerup', 'pointercancel', 'lostpointercapture']) {
    f.pointer('directSurface', type, {pointerId: 2, clientX: 145});
  }
  f.iosEvent('directSurface', 'touchmove', [{...a, clientX: 145}]);
  f.iosEvent('directSurface', 'touchend', [a, b]);
  assert.deepEqual(f.sent.map(m => [m.type, m.id]), [
    ['down', first.id], ['down', second.id], ['move', first.id], ['up', first.id], ['up', second.id],
  ]);
});
test('zoom path remeasures moving frame and uses same direct stream', () => {
  const f = fixture(); f.zoom(true); f.pointer('directSurface', 'pointerdown'); f.pointer('directSurface', 'pointermove'); f.pointer('directSurface', 'pointerup');
  assert.equal(f.measures(), 3); assert.deepEqual(f.zoomCalls, [['down', 1], ['move', 1], ['up', 1]]);
});
test.each([false, true])('direct moves use the final zoom geometry of the event (iOS %s)', ios => {
  let left = 0;
  const f = fixture({ios, zoomPort: {
    isActive: () => true, beginPointer() {}, endPointer() {}, cancelGesture() {},
    movePointer() {left -= 50;},
  }});
  f.elements.frame.getBoundingClientRect = () => ({left, top: 0, width: 400, height: 600});
  const points = [{identifier: 1, clientX: 100, clientY: 100}, {identifier: 2, clientX: 200, clientY: 200}];
  if (ios) {
    f.iosEvent('directSurface', 'touchstart', points);
    f.iosEvent('directSurface', 'touchmove', points);
  } else {
    for (const p of points) f.pointer('directSurface', 'pointerdown', {...p, pointerId: p.identifier});
    f.pointer('directSurface', 'pointermove', points[0]);
  }
  const moves = f.sent.filter(m => m.type === 'move');
  assert.deepEqual(moves.map(m => left + m.x * 400), ios ? [100, 200] : [100]);
});
test('cancelling direct touch retires the pinch before the next fingers arrive', () => {
  const active = new Set();
  const f = fixture({zoomPort: {
    isActive: () => true, beginPointer(e) {active.add(e.pointerId);}, movePointer() {},
    endPointer(e) {active.delete(e.pointerId);}, cancelGesture() {active.clear();},
  }});
  const down = pointerId => f.pointer('directSurface', 'pointerdown', {pointerId});
  down(1); down(2);
  assert.deepEqual([...active], [1, 2]);
  f.touch.cancelPointers();
  assert.equal(active.size, 0);
  down(3); down(4);
  assert.deepEqual([...active], [3, 4]);
});
test('TH09 held fire never also enables automatic pulse stream and releases on lost capture', () => {
  const f = fixture({game: 'th09'}); f.pointer('fire', 'pointerdown'); f.touch.syncControls(); f.pointer('fire', 'lostpointercapture');
  assert.deepEqual(f.sent.filter(x => x.command === 'keyboard').map(x => [x.code, x.down]), [['KeyZ', true], ['KeyZ', false]]);
  assert.equal(f.sent.find(x => x.command === 'touch-controls').fireEnabled, false);
});
for (const ios of [false, true]) {
  const path = ios ? 'iOS touch' : 'pointer';
  for (const button of ['focus', 'fire']) {
    test(`${path} ${button} follows the last held contact and ignores stale releases`, () => {
      const f = fixture({game: 'th09', ios});
      const contact = (id, down) => ios
        ? f.iosEvent(button, down ? 'touchstart' : 'touchend', [{identifier: id}])
        : f.pointer(button, down ? 'pointerdown' : 'pointerup', {pointerId: id});
      const held = () => button === 'fire' ? f.touch.getSnapshot().heldFire : f.touch.getSnapshot().focusEnabled;
      contact(1, true); contact(2, true);
      assert.equal(held(), true);
      contact(1, false);
      assert.equal(held(), true);
      f.touch.cancelPointers();
      assert.equal(held(), false);
      contact(3, true); contact(2, false);
      assert.equal(held(), true);
      contact(3, false);
      assert.equal(held(), false);
      if (button === 'fire') {
        assert.deepEqual(f.sent.filter(m => m.command === 'keyboard').map(m => m.down), [true, false, true, false]);
      }
    });
  }
  test(`${path} cancelling gameplay ownership releases held fire without a subsequent up`, () => {
    const f = fixture({game: 'th09', ios});
    if (ios) f.iosEvent('fire', 'touchstart', [{identifier: 8}]);
    else f.pointer('fire', 'pointerdown', {pointerId: 8});
    f.touch.cancelPointers();
    assert.equal(f.touch.getSnapshot().heldFire, false);
    assert.deepEqual(f.sent.filter(m => m.command === 'keyboard').map(m => m.down), [true, false]);
  });
}
test('single mobile practice entry changes native panel visibility without a Backspace pulse', () => {
  const f = fixture({game: 'th11'});
  f.pointer('thpracBackspace', 'pointerdown');
  assert.equal(f.touch.getSnapshot().thpracMenuOpen, true);
  assert.equal(f.sent.at(-1).command, 'touch-controls');
  assert.equal(f.sent.at(-1).thpracMobilePanelsEnabled, true);
  assert.equal(f.sent.at(-1).thpracMobilePanelsVisible, true);
  f.click('thpracBackspace', 1);
  assert.equal(f.touch.getSnapshot().thpracMenuOpen, true);
  f.native.target.dispatchEvent(new env.window.CustomEvent('eagler-thprac-menu', {detail: {open: false}}));
  assert.equal(f.touch.getSnapshot().thpracMenuOpen, true);
  f.edit(true); f.touch.syncControls();
  assert.equal(f.sent.at(-1).thpracMobilePanelsVisible, false);
  f.edit(false); f.click('thpracBackspace');
  assert.equal(f.touch.getSnapshot().thpracMenuOpen, false);
  assert.equal(f.sent.filter(message => message.command === 'keyboard').length, 0);
});

test('TH16 practice panel cancels the previous touch, owns Escape, and releases the launcher UI on close', () => {
  const f = fixture({game: 'th16'});
  f.pointer('directSurface', 'pointerdown');
  const emit = (open, practice) => f.native.target.dispatchEvent(new env.window.CustomEvent(
    'eagler-thprac-menu', {detail: {open, practice, mobile: false}},
  ));
  emit(true, true);
  assert.equal(f.sent.at(-1).command, 'touch-cancel');
  assert.equal(f.touch.getSnapshot().thpracPracticeOpen, true);
  f.pointer('escape', 'pointerdown');
  assert.deepEqual([f.sent.at(-1).code, f.sent.at(-1).down], ['Escape', true]);
  emit(false, false);
  assert.equal(f.touch.getSnapshot().thpracPanelOpen, false);
  f.pointer('directSurface', 'pointerdown', {pointerId: 2});
  f.pointer('directSurface', 'pointercancel', {pointerId: 2});
  assert.equal(f.sent.at(-1).command, 'touch-cancel');
});

test('toggle fire ignores compatibility click; intentional detail-zero keyboard activation works', () => {
  const f = fixture(); f.pointer('fire', 'pointerdown'); f.click('fire', 1); assert.equal(f.touch.getSnapshot().fireEnabled, false);
  f.click('fire'); assert.equal(f.touch.getSnapshot().fireEnabled, true);
});
test('a hidden challenge Bomb cannot send input, while Fire still toggles in both directions', () => {
  const f = fixture({game: 'th06'});
  f.elements.bomb.hidden = true;
  f.pointer('bomb', 'pointerdown');
  f.click('bomb');
  assert.deepEqual(f.sent, []);
  f.pointer('fire', 'pointerdown');
  f.pointer('fire', 'pointerdown');
  assert.deepEqual(f.sent.map(message => [message.command, message.fireEnabled, message.bombSerial]),
    [['touch-controls', false, 0], ['touch-controls', true, 0]]);
});

test('hold focus releases on lost capture and toggle focus persists until next explicit activation', () => {
  const f = fixture(); f.pointer('focus', 'pointerdown'); assert.equal(f.touch.getSnapshot().focusEnabled, true);
  f.pointer('focus', 'lostpointercapture'); assert.equal(f.touch.getSnapshot().focusEnabled, false);
  f.settings.options.touchFocusMode = 'toggle-button'; f.pointer('focus', 'pointerdown'); f.pointer('focus', 'pointerup'); assert.equal(f.touch.getSnapshot().focusEnabled, true);
  f.click('focus'); assert.equal(f.touch.getSnapshot().focusEnabled, false);
});
test('ordinary C pulse survives pointerup followed by lost-capture and releases after sampled interval', async () => {
  const f = fixture({game: 'th11'}); f.pointer('functionKey', 'pointerdown'); f.pointer('functionKey', 'pointerup'); f.pointer('functionKey', 'lostpointercapture');
  assert.deepEqual(f.sent.filter(x => x.command === 'keyboard').map(x => x.down), [true]);
  await wait(60); assert.deepEqual(f.sent.filter(x => x.command === 'keyboard').map(x => [x.code, x.down]), [['KeyC', true], ['KeyC', false]]);
});
test('joystick sends changed axes immediately and releases without a queued frame', async () => {
  const f = fixture({movement: 'joystick'});
  f.pointer('joystick', 'pointerdown', {clientX: 52, clientY: 50});
  assert.equal(f.sent.at(-1).joystickX, 0);
  f.pointer('joystick', 'pointermove', {clientX: 84, clientY: 50});
  assert.equal(f.sent.at(-1).joystickX, 32767);
  const sent = f.sent.length;
  f.pointer('joystick', 'pointermove', {clientX: 90, clientY: 50});
  assert.equal(f.sent.length, sent);
  f.touch.cancelPointers();
  assert.equal(f.sent.at(-1).joystickX, 0);
  await wait(25);
  assert.equal(f.sent.at(-1).joystickX, 0); assert.equal(f.sent.at(-1).joystickY, 0);
  assert.equal(f.elements.joystickKnob.style.transform, 'translate(-50%,-50%)');
});
test('a scaled joystick draws the knob under the pointer without changing its axes', () => {
  for (const scale of [.75, 1, 1.5]) {
    const f = fixture({movement: 'joystick-free'});
    const {joystick, joystickKnob} = f.elements;
    Object.defineProperties(joystick, {offsetWidth: {value: 100}, offsetHeight: {value: 100}});
    joystick.getBoundingClientRect = () => ({left: 10, top: 40, width: 100 * scale, height: 100 * scale});
    f.pointer('joystick', 'pointerdown', {clientX: 10 + 75 * scale, clientY: 40 + 50 * scale});
    assert.equal(f.sent.at(-1).joystickX, 22441);
    assert.equal(f.sent.at(-1).joystickY, 0);
    assert.equal(joystickKnob.style.transform, 'translate(calc(-50% + 25px),calc(-50% + 0px))');
    f.pointer('joystick', 'pointercancel');
    assert.equal(f.sent.at(-1).joystickX, 0);
  }
});
test('fighter stick releases outside the joystick when pointer capture fails', async () => {
  const f = fixture({game: 'th075', movement: 'joystick'});
  f.elements.joystick.setPointerCapture = () => {throw new Error('capture unavailable');};
  f.pointer('joystick', 'pointerdown', {clientX: 16, clientY: 16});
  await wait(25);
  assert.ok(f.sent.at(-1).joystickX < 0 && f.sent.at(-1).joystickY < 0);
  f.pointer('fire', 'pointerdown', {pointerId: 2});
  f.pointer('frame', 'pointerup', {pointerId: 3});
  assert.ok(f.sent.at(-1).joystickX < 0);
  f.pointer('frame', 'pointerup');
  assert.deepEqual([f.sent.at(-1).joystickX, f.sent.at(-1).joystickY, f.sent.at(-1).actionButtons], [0, 0, 1]);
  f.pointer('joystick', 'pointerdown', {pointerId: 4, clientX: 84, clientY: 50});
  await wait(25);
  assert.equal(f.sent.at(-1).joystickX, 32767);
  f.edit(true);
  assert.equal(f.sent.at(-1).joystickX, 0);
});
test('TH15 U pulse keeps original key identity and stale epoch timer cannot release into replacement', async () => {
  const f = fixture({game: 'th15'}); f.touch.pulseThprac('U'); f.epoch(2); await wait(80);
  assert.deepEqual(f.sent.filter(x => x.command === 'keyboard').map(x => [x.code, x.down, x.epoch]), [['KeyU', true, 1]]);
});
test('spectator and layout editor cannot create gameplay input', () => {
  const f = fixture({spectator: true}); f.pointer('bomb', 'pointerdown'); f.pointer('directSurface', 'pointerdown'); f.touch.pulseThprac('U'); assert.deepEqual(f.sent, []);
  const g = fixture(); g.edit(true); g.sent.length = 0; g.pointer('fire', 'pointerdown'); g.pointer('functionKey', 'pointerdown'); g.pointer('directSurface', 'pointerdown'); assert.deepEqual(g.sent, []);
});
test('epoch reset clears transient owners but retains deliberate fire toggle', () => {
  const f = fixture(); f.pointer('fire', 'pointerdown'); f.pointer('focus', 'pointerdown'); f.epoch(2);
  assert.equal(f.touch.getSnapshot().fireEnabled, false); assert.equal(f.touch.getSnapshot().focusEnabled, false);
  assert.equal(f.touch.getSnapshot().bombSerial, 0);
});

test('main1874/8983: recreated Player bindings retain document fire choice across games without retaining transient input', () => {
  let enabled = true; const writes = [];
  const fireState = {getEnabled: () => enabled, setEnabled(value) {enabled = value; writes.push(value);}};
  const first = fixture({fireState});
  first.pointer('fire', 'pointerdown'); first.pointer('focus', 'pointerdown');
  first.pointer('bomb', 'pointerdown'); first.pointer('escape', 'pointerdown'); first.touch.dispose();
  assert.equal(enabled, false); assert.deepEqual(writes, [false]);

  const held = fixture({game: 'th09', fireState});
  assert.equal(held.touch.getSnapshot().fireEnabled, false);
  assert.equal(held.touch.getSnapshot().focusEnabled, false);
  assert.equal(held.touch.getSnapshot().bombSerial, 0); assert.equal(held.touch.getSnapshot().escapeSerial, 0);
  held.pointer('fire', 'pointerdown'); held.pointer('fire', 'pointerup'); held.touch.dispose();
  assert.deepEqual(writes, [false], 'TH09 held-key fire does not overwrite the document auto-fire choice');

  const next = fixture({game: 'th07', fireState}); next.touch.syncControls();
  assert.equal(next.sent.at(-1).fireEnabled, false);
  next.click('fire'); assert.equal(enabled, true); assert.deepEqual(writes, [false, true]); next.touch.dispose();
  assert.deepEqual(writes, [false, true], 'dispose resets transient input only');
  assert.equal(fixture().touch.getSnapshot().fireEnabled, true, 'a fresh document starts with main\'s true default');
});

test('rapid native taps preserve every edge, drop duplicate capture releases and bound HUD updates', async () => {
 const f=fixture({game:'th075'});let updates=0;f.touch.subscribe(()=>updates++);
 for(let i=0;i<100;i++){f.pointer('fire','pointerdown',{pointerId:i+1});f.pointer('fire','pointerup',{pointerId:i+1});f.pointer('fire','lostpointercapture',{pointerId:i+1});}
 const packets=f.sent.filter(m=>m.command==='touch-controls');assert.equal(packets.length,200);
 assert.deepEqual(packets.map(m=>m.actionButtons),Array.from({length:200},(_,i)=>i%2===0?1:0));
 assert.equal(updates,0,'HUD renders are not synchronous with each input edge');
 assert.equal(f.touch.getSnapshot().actionButtons,0);await wait(40);assert.equal(updates,1);
});

for(const ios of [false,true])test('TH19 '+(ios?'iOS touch':'pointer')+' charge holds X until release without emitting a C tap',async()=>{
 const f=fixture({game:'th19',ios});const events=()=>f.sent.filter(m=>m.command==='keyboard').map(m=>[m.code,m.down]);
 if(ios)f.iosEvent('functionKey','touchstart',[{identifier:10}]);else f.pointer('functionKey','pointerdown',{pointerId:10});
 await wait(90);assert.deepEqual(events(),[['KeyX',true]]);assert.equal(f.touch.getSnapshot().functionDown,true);
 if(ios)f.iosEvent('functionKey','touchend',[{identifier:11}]);else f.pointer('functionKey','pointerup',{pointerId:11});
 assert.equal(f.touch.getSnapshot().functionDown,true);
 if(ios)f.iosEvent('functionKey','touchend',[{identifier:10}]);else f.pointer('functionKey','pointerup',{pointerId:10});
 await wait(70);assert.deepEqual(events(),[['KeyX',true],['KeyX',false]]);assert.equal(f.touch.getSnapshot().functionDown,false);
});
for(const reason of ['pointercancel','lostpointercapture','editing','cancel'])test('TH19 charge releases on '+reason,()=>{
 const f=fixture({game:'th19'});f.pointer('functionKey','pointerdown');
 if(reason==='editing')f.edit(true);else if(reason==='cancel')f.touch.cancelPointers();else f.pointer('functionKey',reason);
 assert.equal(f.touch.getSnapshot().functionDown,false);assert.deepEqual(f.sent.filter(m=>m.command==='keyboard').map(m=>[m.code,m.down]),[['KeyX',true],['KeyX',false]]);
});

const th14CancelCases=[];
function keepTh14CancelCase(name,f){
 const messages=f.sent.filter(m=>m.command==='direct-touch'||m.command==='touch-cancel');
 th14CancelCases.push({name,messages});return messages;
}
after(()=>{if(process.env.TH14_TOUCH_CASES_OUTPUT)writeFileSync(process.env.TH14_TOUCH_CASES_OUTPUT,JSON.stringify(th14CancelCases,null,2)+'\n');});
for(const reason of ['pointercancel','lostpointercapture'])test('TH14 cancelled dialogue contact emits cancellation: '+reason,()=>{
 const f=fixture({game:'th14'});f.pointer('directSurface','pointerdown');f.pointer('directSurface',reason);f.pointer('directSurface','pointerup');
 const messages=keepTh14CancelCase(reason,f);
 assert.deepEqual(messages.map(m=>[m.command,m.type]),[['direct-touch','down'],['touch-cancel',undefined]]);
});
test('TH14 iOS cancelled dialogue contact emits cancellation, not tap release',()=>{
 const f=fixture({game:'th14',ios:true}),p={identifier:7,clientX:210,clientY:320};
 f.iosEvent('directSurface','touchstart',[p]);f.iosEvent('directSurface','touchcancel',[p]);f.iosEvent('directSurface','touchend',[p]);
 const messages=keepTh14CancelCase('ios-touchcancel',f);
 assert.deepEqual(messages.map(m=>[m.command,m.type]),[['direct-touch','down'],['touch-cancel',undefined]]);
});
for(const ios of [false,true])test('TH14 intentional dialogue tap retains normal release: '+ios,()=>{
 const f=fixture({game:'th14',ios}),p={identifier:7,clientX:210,clientY:320};
 if(ios){f.iosEvent('directSurface','touchstart',[p]);f.iosEvent('directSurface','touchend',[p]);}
 else{f.pointer('directSurface','pointerdown');f.pointer('directSurface','pointerup');}
 const messages=keepTh14CancelCase(ios?'ios-tap':'pointer-tap',f);
 assert.deepEqual(messages.map(m=>[m.command,m.type]),[['direct-touch','down'],['direct-touch','up']]);
});
test('TH14 interrupted drag retires without a final confirmation release',()=>{
 const f=fixture({game:'th14'});f.pointer('directSurface','pointerdown');f.pointer('directSurface','pointermove',{clientX:250});f.pointer('directSurface','pointercancel');
 const messages=keepTh14CancelCase('drag-cancel',f);
 assert.deepEqual(messages.map(m=>[m.command,m.type]),[['direct-touch','down'],['direct-touch','move'],['touch-cancel',undefined]]);
});

for (const game of ['th11', 'th12'])
test.each(['pointercancel','lostpointercapture','touchcancel'])(game + ' %s cannot arm a second tap or release the drag', reason => {
  const ios = reason === 'touchcancel', f = fixture({game, ios});
  const send = (type, id) => {
    if (ios) f.iosEvent('directSurface', type, [{identifier: id, clientX: 130, clientY: 200}]);
    else f.pointer('directSurface', type, {pointerId: id});
  };
  const down = ios ? 'touchstart' : 'pointerdown', up = ios ? 'touchend' : 'pointerup';
  send(down, 1); send(down, 2); send(reason, 2); send(up, 2);
  send(ios ? 'touchmove' : 'pointermove', 1);
  send(down, 2); send(up, 2);
  f.elements.frame.getBoundingClientRect = () => ({left: 30, top: 60, width: 550, height: 300});
  env.window.dispatchEvent(new env.window.Event('resize'));
  send(up, 1);
  assert.deepEqual(f.sent.map(m => [m.type ?? m.command, m.id]), [
    ['down', -1000000], ['down', -1000001], ['touch-cancel', -1000001],
    ['move', -1000000], ['down', -1000002], ['up', -1000002], ['touch-cancel', undefined], ['touch-controls', undefined],
  ]);
});
