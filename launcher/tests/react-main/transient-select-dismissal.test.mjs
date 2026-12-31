/** Main app.mts3065–3076,3200–3215,3358–3364,3396–3406,9653–9659.
 * Actual React views/models and custom-select owner in synthetic DOM only;
 * no browser/native top-layer/layout, file-picker or network claim. */
import {test, beforeAll as before, afterAll as after, afterEach} from 'vitest';
import assert from 'node:assert/strict';
import {mkdir, mkdtemp, rm} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {installMountedDom} from './mounted-dom-environment.mjs';
import {authoredSourcesPlugin} from './authored-sources.mjs';
import {installNativeTimeline} from './native-animation-environment.mjs';
const project = fileURLToPath(new URL('../../', import.meta.url));
let env, work, api, React, createRoot, root, fixture;
before(async () => {
  env = installMountedDom(); React = await import('react'); ({createRoot} = await import('react-dom/client'));
  await mkdir(resolve(project, '.cache'), {recursive: true}); work = await mkdtemp(resolve(project, '.cache/transient-select-dismissal-'));
  const outfile = resolve(work, 'components.mjs');
  await build({absWorkingDir: project, stdin: {resolveDir: project, loader: 'ts', contents: `
    export {MainSelect} from './app/components/launcher/MainSelect.tsx';
    export {Feedback} from './app/components/feedback/Feedback.tsx';
    export {StartupError} from './app/components/feedback/StartupError.tsx';
    export {createFeedbackModel} from './app/models/feedback.ts';
    export {createStartupErrorModel} from './app/models/startup-error.ts';
    export {LocaleProvider, translate} from './app/i18n.tsx';
  `}, outfile, bundle: true, platform: 'node', format: 'esm', jsx: 'automatic', packages: 'external', logLevel: 'silent', plugins: [authoredSourcesPlugin(project)]});
  api = await import(pathToFileURL(outfile).href);
});
afterEach(async () => {
  if (root) {await React.act(async () => root.unmount()); root = null;}
  if (fixture) {fixture.feedback.dispose(); fixture.error.dispose(); fixture = null;}
  assert.equal(env.document.querySelectorAll('.ui-select-content').length, 0);
  assert.deepEqual(env.errors.splice(0), []); env.document.body.replaceChildren();
});
after(async () => {env?.close(); if (work) await rm(work, {recursive: true, force: true});});
const el = (...args) => React.createElement(...args);
function n(selector) {const node = env.document.querySelector(selector); assert.ok(node, selector); return node;}
const act = fn => React.act(async () => {await fn();});
async function mount() {
  let serial = 0; const timers = {setTimeout: () => ++serial, clearTimeout() {}}, t = (key, values) => api.translate('en', key, values);
  const context = {product: 'th06', roomCode: null, replayViewer: false, runtimeEpoch: null, runtimeReady: false, launched: false, playerOpen: false, importServer: false, fallback: {url: 'https://example.invalid/package.zip'}};
  const feedback = api.createFeedbackModel(timers), error = api.createStartupErrorModel({translate: t, launched: () => context.launched, copyText: async () => true, toast: feedback.toast});
  const container = env.document.createElement('div'); env.document.body.append(container); root = createRoot(container);
  const render = () => root.render(el(React.StrictMode, null, el(api.LocaleProvider, {locale: 'en'},
    el(api.MainSelect, {id: 'settingsSelect', className: 'option-select', defaultValue: 'a'}, el('option', {value: 'a'}, 'A'), el('option', {value: 'b'}, 'B')),
    el(api.Feedback, {model: feedback}), el(api.StartupError, {model: error}))));
  await act(() => render());
  fixture = {context,feedback,error}; return fixture;
}
async function openMenu() {
  await act(() => n('.mizuki-select-trigger').click());
  return n('.ui-select-content[data-open]');
}
function menuIsOpen(menu) {
  return menu.isConnected && menu.hasAttribute('data-open') && !menu.closest('[hidden],[inert]');
}

test('Default toast timers retain the native browser receiver through replacement and dismissal', () => {
  const originalSet = globalThis.setTimeout, originalClear = globalThis.clearTimeout;
  const callbacks = new Map(); let serial = 0, feedback;
  globalThis.setTimeout = function(callback, delay) {assert.equal(this, globalThis); assert.equal(delay, 2000); callbacks.set(++serial, callback); return serial;};
  globalThis.clearTimeout = function(id) {assert.equal(this, globalThis); callbacks.delete(id);};
  try {
    feedback = api.createFeedbackModel(); feedback.toast('First'); feedback.toast('Replacement');
    assert.equal(callbacks.size, 1); assert.equal(feedback.getSnapshot().toast, 'Replacement');
    [...callbacks.values()][0](); assert.equal(feedback.getSnapshot().toastOpen, false); assert.equal(callbacks.size, 0);
    feedback.toast('Dispose'); feedback.dispose(); assert.equal(callbacks.size, 0);
  } finally {feedback?.dispose(); globalThis.setTimeout = originalSet; globalThis.clearTimeout = originalClear;}
});

test('Toast show and replacement dismiss the menu; status updates and dismissal do not', async () => {
  const f = await mount(); let menu = await openMenu();
  await act(() => f.feedback.toast('First toast')); assert.equal(menuIsOpen(menu), false);
  menu = await openMenu(); await act(() => f.feedback.toast('Second toast')); assert.equal(menuIsOpen(menu), false);
  menu = await openMenu(); await act(() => {f.feedback.status('Status only'); f.feedback.playerStatus('Runtime status');}); assert.equal(menuIsOpen(menu), true);
  await act(() => f.feedback.dismiss()); assert.equal(menuIsOpen(menu), true);
});

test('Toast exit and quick replacement share one animation owner and clean up on unmount', async () => {
  const prototype = env.window.HTMLElement.prototype, animate = prototype.animate, getAnimations = prototype.getAnimations, media = env.window.matchMedia;
  const native = [];
  installNativeTimeline(env.window, native);
  env.window.matchMedia = () => ({matches: false, addEventListener() {}, removeEventListener() {}});
  try {
    const f = await mount(), toast = n('#toast');
    await act(() => f.feedback.toast('First toast'));
    const entrance = native.filter(item => item.node === toast && item.playState === 'running');
    assert.equal(entrance.length, 2);
    await act(() => {entrance.forEach(item => item.finish());});
    await act(() => f.feedback.dismiss());
    const exit = native.filter(item => item.node === toast && item.playState === 'running');
    assert.equal(exit.length, 2); assert.equal(toast.hasAttribute('inert'), true);
    await act(() => f.feedback.toast('Replacement'));
    assert.ok(exit.every(item => item.cancelled)); assert.equal(toast.hasAttribute('inert'), false);
    const count = native.length;
    await act(() => f.feedback.status('Status only'));
    assert.equal(native.length, count);
    await act(() => root.unmount()); root = null;
    assert.ok(native.every(item => item.cancelled));
    assert.equal(toast.style.opacity, ''); assert.equal(toast.style.translate, '');
  } finally {
    if (animate) prototype.animate = animate; else delete prototype.animate;
    if (getAnimations) prototype.getAnimations = getAnimations; else delete prototype.getAnimations;
    env.window.matchMedia = media;
  }
});

test('Startup error show/replacement dismiss menus; close and suppressed post-launch errors do not', async () => {
  const f = await mount(); let menu = await openMenu();
  await act(() => f.error.show(new Error('First error'))); assert.equal(menuIsOpen(menu), false);
  menu = await openMenu(); await act(() => f.error.show(new Error('Replacement error'))); assert.equal(menuIsOpen(menu), false);
  menu = await openMenu(); await act(() => f.error.close()); assert.equal(menuIsOpen(menu), true);
  f.context.launched = true; await act(() => f.error.show(new Error('Suppressed error'))); assert.equal(menuIsOpen(menu), true);
  await act(() => f.error.show(new Error('Allowed late error'), 'Runtime', true)); assert.equal(menuIsOpen(menu), false);
});
