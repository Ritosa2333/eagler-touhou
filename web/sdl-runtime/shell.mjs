import {installStartupBranding, finishStartupAnimation} from './startup-branding.mjs';
import createModule from './th13-sdl.mjs';
import {createBrowserKeyboard} from './directory-keyboard.mjs';
import {bindWebGLPresentation} from './webgl-presentation.mjs';
import {installContextAttributes} from './context-attributes.mjs';
import {installLanguagePack} from './language-pack.mjs';
import {practiceSections} from './practice-catalog.mjs';
import {scanCodes} from './keyboard.mjs';
import {assembleInstalledMusic, isManagedMusicShard, runtimeAssets, writeManagedMusic} from './runtime-assets.mjs';

const runtimeBuild = {version: 'development-incomplete', completeGame: false};
const game = 'th13', protocol = 'eagler-touhou/1', query = new URLSearchParams(location.search), canvas = document.querySelector('canvas'), $ = s => document.querySelector(s);
const epoch = Number(query.get('runtimeEpoch'));
const validEpoch = Number.isSafeInteger(epoch) && epoch > 0;
let core, launched = false, first = false, stopping = false, options = {}, practiceLanguage = 'lang_zh-hans', music = true, queue = Promise.resolve();
const emit = (event, fields = {}) => parent.postMessage({protocol, game, epoch, event, ...fields}, location.origin);
let canvasBox = null;
const invalidateCanvasBox = () => { canvasBox = null; };
addEventListener('resize', invalidateCanvasBox);
visualViewport?.addEventListener?.('resize', invalidateCanvasBox);
const canvasRect = () => canvasBox ??= canvas.getBoundingClientRect();
const canvasPointers = new Set();
const validTouchId = id => Number.isInteger(id) && (id | 0) === id;
function cancelTouch(id) {
  if (id === undefined) {
    canvasPointers.clear();
    core?._th13_touch_cancel();
  } else if (validTouchId(id)) {
    canvasPointers.delete(id);
    core?._th13_touch(3, id, 0, 0);
  }
}
installContextAttributes(canvas);
const keyboard = createBrowserKeyboard({
  hostContext: {
    protocol,
    game,
    epoch,
    origin: location.origin,
    ready: () => launched && !document.hidden && !stopping && !document.getElementById('th13-practice')?.open,
    reset: clearKeyboard,
  },
  accept: code => !!scanCodes[code],
  send: (code, down) => {
    core?._th13_key(scanCodes[code], +down);
  },
});
function clearKeyboard() {
  keyboard.clear();
  core?._th13_keys_clear();
}
const err = () => {
  const p = core._th13_error();
  const end = core.HEAPU8.indexOf(0, p);
  return new TextDecoder().decode(core.HEAPU8.subarray(p, end < 0 ? p + 256 : end));
};
const displayError = '图形环境失效，请退出后重新开始。';
let displayErrorReported = false;
const fatal = e => {
  let message = e?.message || String(e);
  // The SDL swap and the browser event can report the same lost context in either order.
  if ((message === displayError || message === 'WebGL context lost') && !display.confirmed()) {
    if (displayErrorReported) return;
    displayErrorReported = true;
    message = displayError;
  }
  $('#error').textContent = message;
  core?._th13_loop_pause(1);
  emit('error', {error: message});
};

function readSaveBytes() {
  try {
    const text = localStorage.getItem('th13.scoredat') ?? localStorage.getItem('th13.save');
    if (!text) return null;
    const binary = atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; ++i) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

function writeSaveBytes(bytes) {
  try {
    let binary = '';
    for (let i = 0; i < bytes.length; ++i) binary += String.fromCharCode(bytes[i]);
    localStorage.setItem('th13.scoredat', btoa(binary));
    return true;
  } catch {
    return false;
  }
}

const replayIndexKey = 'th13.replays', replayBlobPrefix = 'th13.replay.';
const replayNamePattern = /^th13_(?:\d{2}|ud[a-z0-9]{4})\.rpyx?$/;
const replaySingleMax = 1024 * 1024, replayTotalMax = 5 * 1024 * 1024;
function replayIndex() {
  try {
    const list = JSON.parse(localStorage.getItem(replayIndexKey) || '[]');
    return Array.isArray(list)
      ? list.filter(entry => entry && typeof entry.name === 'string' && replayNamePattern.test(entry.name)) : [];
  } catch {
    return [];
  }
}
function replayWriteIndex(list) {
  localStorage.setItem(replayIndexKey, JSON.stringify(list));
}
function replayToBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; ++i) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}
function replayFromBase64(text) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; ++i) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
function readReplayFile(name) {
  try {
    const text = localStorage.getItem(replayBlobPrefix + name);
    return text === null ? null : replayFromBase64(text);
  } catch {
    return null;
  }
}
function writeReplayFile(name, bytes) {
  try {
    if (!replayNamePattern.test(name) || !bytes || !bytes.length || bytes.length > replaySingleMax) return false;
    const list = replayIndex().filter(entry => entry.name !== name);
    list.push({name, size: bytes.length, ts: Date.now()});
    const weight = entry => Math.ceil((entry.size || 0) * 4 / 3);
    const dropOldest = () => {
      let oldest = 0;
      for (let i = 1; i < list.length; ++i) if ((list[i].ts ?? 0) < (list[oldest].ts ?? 0)) oldest = i;
      const [gone] = list.splice(oldest, 1);
      localStorage.removeItem(replayBlobPrefix + gone.name);
      return gone.name;
    };
    const save = () => {
      localStorage.setItem(replayBlobPrefix + name, replayToBase64(bytes));
      replayWriteIndex(list);
    };
    try {
      while (list.reduce((sum, entry) => sum + weight(entry), 0) > replayTotalMax && list.length > 1)
        dropOldest();
      save();
      return true;
    } catch (quota) {
      while (list.length > 1) {
        try {
          dropOldest();
          save();
          return true;
        } catch {}
      }
      return false;
    }
  } catch {
    return false;
  }
}
function removeReplayFile(name) {
  if (localStorage.getItem(replayBlobPrefix + name) === null &&
      !replayIndex().some(entry => entry.name === name)) return false;
  localStorage.removeItem(replayBlobPrefix + name);
  replayWriteIndex(replayIndex().filter(entry => entry.name !== name));
  return true;
}
function restoreReplaysToCatalog() {
  for (const entry of replayIndex()) {
    const bytes = readReplayFile(entry.name);
    if (!bytes) continue;
    const dataPtr = core._malloc(bytes.length);
    const namePtr = core.allocateUTF8(entry.name);
    try {
      core.HEAPU8.set(bytes, dataPtr);
      if (!core._th13_replay_import(dataPtr, bytes.length, namePtr))
        console.warn('[th13] replay restore failed:', entry.name,
          core._th13_replay_import_error ? core.UTF8ToString(core._th13_replay_import_error()) : err());
    } finally {
      core._free(dataPtr);
      core._free(namePtr);
    }
  }
}

function closeAudio() {
  const s = core.SDL3, context = s?.audioContext, borrowed = parent !== window && context === parent.__touhouAudioContext;
  if (borrowed) s.audioContext = undefined;
  try {
    core._th13_loop_stop();
  } finally {
    if (borrowed) s.audioContext = context;
  }
}
async function stop() {
  if (stopping) return;
  stopping = true;
  try {
    document.getElementById('th13-practice')?.close();
    core._th13_loop_stop();
    closeAudio();
    launched = false;
    emit('exit', {code: 0, status: 'success'});
  } finally {
    stopping = false;
  }
}

function sanitizePath(value) {
  const name = String(value).replaceAll('\\', '/').toLowerCase().replace(/^\/savesth13\//, '').replace(/^\//, '');
  if (!/^(?:scoreth13\.dat|th13\.cfg|replay\/th13_(?:\d{2}|ud[a-z0-9]{4})\.rpyx?)$/.test(name)) throw Error('存档路径无效');
  return name;
}

function practiceKey(event, down) {
  if (!options.thpracEnabled || (event.code !== 'KeyP' && !/^[pP]$/.test(event.key))) return false;
  const dialog = document.getElementById('th13-practice');
  if (down && !event.repeat && dialog && !dialog.open) {
    clearKeyboard();
    cancelTouch();
    core._th13_loop_pause(1);
    document.documentElement.dataset.browserPracticeOpen = 'true';
    dialog.showModal();
  }
  return true;
}

function syncPracticePanel() {
  let dialog = document.getElementById('th13-practice');
  if (!options.thpracEnabled || dialog?.lang !== practiceLanguage) {
    dialog?.close();
    dialog?.remove();
    dialog = null;
  }
  if (!options.thpracEnabled) {
    core?._th13_practice_set?.(0, 0, -1, -1, -1, -1);
    return;
  }
  if (dialog) return;
  const language = practiceLanguage === 'lang_zh-hans' ? 'zh' : practiceLanguage === 'ja' ? 'ja' : 'en';
  const labels = {
    zh: ['起始关卡', '按所选模式', '第 {n} 关', '残机', '灵击', '灵力', '灵界槽', '应用到下一局', '关闭',
      '练习点', '关卡开头', '阶段', '显示对话'],
    ja: ['開始ステージ', '選択したモードに従う', 'ステージ {n}', '残機', 'ボム', 'パワー', '霊界ゲージ',
      '次のプレイに適用', '閉じる', '練習地点', 'ステージ開始', 'フェーズ', '会話を表示'],
    en: ['Starting stage', 'Follow selected mode', 'Stage {n}', 'Lives', 'Bombs', 'Power', 'Trance', 'Apply to next run',
      'Close', 'Practice checkpoint', 'Stage start', 'Phase', 'Show dialogue'],
  }[language];
  dialog = document.createElement('dialog');
  dialog.id = 'th13-practice';
  dialog.lang = practiceLanguage;
  dialog.setAttribute('aria-label', 'thprac');
  const form = document.createElement('form');
  form.method = 'dialog';
  const title = document.createElement('p');
  title.textContent = 'thprac';
  const stageLabel = document.createElement('label');
  stageLabel.textContent = labels[0];
  const section = document.createElement('select');
  section.id = 'th13-practice-stage';
  section.append(new Option(labels[1], '0'));
  for (let stage = 1; stage <= 7; stage++) {
    const item = practiceSections.find(section => section.stage === stage);
    section.append(new Option(stage === 7 ? 'Extra' : labels[2].replace('{n}', stage), String(item.id)));
  }
  stageLabel.append(section);
  form.append(title, stageLabel);
  const targetLabel = document.createElement('label');
  targetLabel.textContent = labels[9];
  const target = document.createElement('select');
  target.id = 'th13-practice-target';
  targetLabel.append(target);
  const phaseLabel = document.createElement('label');
  phaseLabel.textContent = labels[11];
  const phase = document.createElement('select');
  phase.id = 'th13-practice-phase';
  phaseLabel.append(phase);
  const dialogueLabel = document.createElement('label');
  dialogueLabel.textContent = labels[12];
  const dialogue = document.createElement('input');
  dialogue.id = 'th13-practice-dialogue';
  dialogue.type = 'checkbox';
  dialogueLabel.append(dialogue);
  form.append(targetLabel, phaseLabel, dialogueLabel);

  const syncTarget = () => {
    const checkpoint = practiceSections.find(item => item.id === Number(target.value));
    phase.replaceChildren();
    for (let n = 0; n <= (checkpoint?.phases ?? 0); n++) {
      phase.append(new Option(String(n + 1), String(n)));
    }
    phaseLabel.hidden = !checkpoint?.phases;
    dialogue.checked = false;
    dialogueLabel.hidden = !checkpoint?.dialogue;
  };
  const syncStage = () => {
    const stage = practiceSections.find(item => item.id === Number(section.value))?.stage;
    target.replaceChildren(new Option(labels[10], '0'));
    for (const item of practiceSections.filter(item => item.stage === stage)) {
      target.append(new Option(item[language], String(item.id)));
    }
    targetLabel.hidden = !stage;
    syncTarget();
  };
  section.addEventListener('change', syncStage);
  target.addEventListener('change', syncTarget);
  syncStage();
  const field = (id, label, max, value) => {
    const input = document.createElement('input');
    input.id = id;
    input.type = 'number';
    input.min = '0';
    input.max = String(max);
    input.value = String(value);
    input.required = true;
    const caption = document.createElement('label');
    caption.textContent = label;
    caption.append(input);
    form.append(caption);
    return input;
  };
  const life = field('th13-practice-life', labels[3], 8, 8);
  const bomb = field('th13-practice-bomb', labels[4], 8, 8);
  const power = field('th13-practice-power', labels[5], 400, 400);
  const trance = field('th13-practice-trance', labels[6], 600, 200);
  const applyButton = document.createElement('button');
  applyButton.type = 'submit';
  applyButton.textContent = labels[7];
  form.addEventListener('submit', () => {
    const checkpoint = Number(target.value);
    core._th13_practice_set(1, checkpoint || Number(section.value), life.valueAsNumber, bomb.valueAsNumber,
      power.valueAsNumber, trance.valueAsNumber, checkpoint, Number(phase.value), Number(dialogue.checked));
  });
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = labels[8];
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    delete document.documentElement.dataset.browserPracticeOpen;
    clearKeyboard();
    if (launched && !stopping && display.confirmed()) core._th13_loop_pause(+document.hidden);
  });
  form.append(applyButton, close);
  dialog.append(form);
  document.body.append(dialog);
}

function apply() {
  core.eaglerOptions = options;
  syncPracticePanel();
  core._th13_music_enabled(+music);
  core._th13_always_hitbox(+(options.alwaysHitbox === true));
  core._th13_touch_options(+!!options.touchEnabled,
    Math.max(0, ['touch', 'touch-unlimited', 'joystick', 'joystick-free'].indexOf(options.touchMovementMode)),
    Math.max(100,Math.min(300,Number(options.touchSensitivity) || 100)) / 100,
    +(options.touchFocusMode === 'two-finger'), +!!options.doubleTapBombEnabled);
}

async function resource(r) {
  if (!r || typeof r.path !== 'string' ||
      (!['/msgothic.ttc', '/unifont.otf', '/fonts/cp932.bin'].includes(r.path) && !isManagedMusicShard(r.path) &&
       !/^\/assets\/[a-zA-Z0-9_-]+\.(?:anm|ecl|std|sht|msg|wav|fmt|txt|ver|ogg|png)$/.test(r.path))) {
    throw Error('资源路径无效');
  }
  const u = new URL(r.url, location.href);
  if (u.origin !== location.origin || !['http:', 'https:', 'blob:'].includes(u.protocol)) throw Error('资源来源无效');
  const response = await fetch(u);
  if (!response.ok) throw Error('资源读取失败');
  const bytes = new Uint8Array(await response.arrayBuffer());
  const expected = r.bytes ?? r.size;
  if (bytes.length > 64 * 1024 * 1024 || (expected != null && bytes.length !== expected)) throw Error('资源大小错误');
  core.FS.mkdirTree(r.path.slice(0, r.path.lastIndexOf('/')) || '/');
  core.FS.writeFile(r.path, bytes, {canOwn: true});
  emit('transfer', {mode: 'runtime', loaded: bytes.length, total: bytes.length, path: r.path});
}

async function command(m) {
  switch (m.command) {
    case 'configure':
      if (launched) throw Error('不能配置正在运行的游戏');
      if (!['ogg', 'none'].includes(m.music)) throw Error('不支持的音乐模式');
      options = m.options || {};
      practiceLanguage = m.language || 'lang_zh-hans';
      music = m.music === 'ogg';
      for (const r of [...(m.sharedResources || []), ...(m.runtimeResources || []), ...(m.resources || [])]) await resource(r);
      await installLanguagePack(core, m.runtimePack, game);
      apply();
      return {};
    case 'resources':
      for (const r of m.resources || []) await resource(r);
      return {};
    case 'keyboard':
      if (launched && !document.hidden && !stopping && !practiceKey(m, !!m.down) &&
          !document.getElementById('th13-practice')?.open) keyboard.event(m, !!m.down, 'hosted');
      return {};
    case 'keyboard-clear':
      clearKeyboard();
      return {};
    case 'touch-cancel':
      cancelTouch(m.id);
      return {};
    case 'direct-touch': {
      if (m.type === 'cancel') { cancelTouch(m.id); return {}; }
      if (!launched || document.hidden || stopping || !options.touchEnabled || document.getElementById('th13-practice')?.open ||
          !['down', 'move', 'up'].includes(m.type) || !validTouchId(m.id) || ![m.x, m.y].every(Number.isFinite)) return {};
      const b = canvas.getBoundingClientRect();
      if (b.width && b.height) core._th13_touch(({down: 0, move: 1, up: 2})[m.type], m.id,
        (m.x * innerWidth - b.left) / b.width, (m.y * innerHeight - b.top) / b.height);
      return {};
    }
    case 'touch-controls': {
      const t = m.controls || m;
      core.eaglerControls = t;
      if (Number.isFinite(t.touchSensitivity) && t.touchSensitivity>=100&&t.touchSensitivity<=300 &&
          t.touchSensitivity !== options.touchSensitivity) {
        options.touchSensitivity = t.touchSensitivity;
        apply();
      }
      core._th13_touch_controls(+!!options.touchEnabled, +!!t.fireEnabled, +!!t.focusEnabled,
        t.bombSerial >>> 0, t.escapeSerial >>> 0, Number(t.joystickX) || 0, Number(t.joystickY) || 0);
      return {};
    }
    case 'launch':
      if (display.lost || launched) display.requireCurrent();
      if (!launched) {
        assembleInstalledMusic(core.FS);
        let builtAt = new Date().toISOString();
        try {
          const resp = await fetch('./manifest.json');
          if (resp.ok) builtAt = (await resp.json()).builtAt || builtAt;
        } catch {}
        await installStartupBranding(core, {game, builtAt});
        let scaleOption = query.get('renderScale');
        if (!scaleOption) {
          try { scaleOption = new URLSearchParams(parent.location.search).get('renderScale'); } catch {}
        }
        const requested = Number(scaleOption);
        const mobileDefault = matchMedia('(pointer: coarse)').matches ||
            Math.min(screen.width || 9999, screen.height || 9999) < 640 ? 1 : 2;
        core._th13_render_scale(options.renderScale === 1 ? 1 : options.renderScale === 2 ? 2
          : requested === 1 ? 1 : requested === 2 ? 2 : mobileDefault);
        if (!core._th13_prepare_loading()) throw Error(err());
        $('#loading').textContent = '';
        const startupImageAt = performance.now();
        performance.mark('eagler-startup-image');
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        display.requireCurrent();
        if (!core._th13_initialize()) throw Error(err());
        apply();
        await finishStartupAnimation(startupImageAt, frames => {
          display.requireCurrent();
          const ok = core._th13_draw_startup(frames);
          if (!ok) {
            const reason = err();
            if (reason) throw Error(reason);
          }
          return ok;
        });
        display.requireCurrent();
        performance.mark('eagler-startup-menu-ready');
        launched = true;
        apply();
        first = false;
        $('#loading').textContent = '';
        core._th13_loop_start();
        restoreReplaysToCatalog();
        emit('runtime-info', {renderer: 'SDL3 / WebGL2 / C++', architecture: protocol, ...runtimeBuild});
      }
      return {};
    case 'sync':
      return {};
    case 'list': {
      const files = [];
      const saveBytes = readSaveBytes();
      if (saveBytes && saveBytes.length > 0) {
        files.push({path: 'scoreth13.dat', size: saveBytes.length});
      }
      for (const entry of replayIndex()) files.push({path: 'replay/' + entry.name, size: entry.size || 0});
      return {files};
    }
    case 'read': {
      const target = sanitizePath(m.path);
      if (target === 'scoreth13.dat') {
        const bytes = readSaveBytes();
        if (!bytes) throw Error('存档不存在');
        return {bytes: Array.from(bytes)};
      }
      if (target.startsWith('replay/')) {
        const bytes = readReplayFile(target.slice(7));
        if (!bytes) throw Error('文件不存在');
        return {bytes: Array.from(bytes)};
      }
      throw Error('文件不存在');
    }
    case 'write': {
      if (launched) throw Error('请先退出游戏');
      const target = sanitizePath(m.path);
      const bytes = new Uint8Array(m.bytes || []);
      if (!bytes.length || bytes.length > 64 * 1024 * 1024) throw Error('文件大小无效');
      if (target === 'scoreth13.dat') {
        if (!writeSaveBytes(bytes)) throw Error('保存 localStorage 失败');
        return {};
      }
      if (target.startsWith('replay/')) {
        if (bytes.length > replaySingleMax) throw Error('录像文件过大');
        if (!writeReplayFile(target.slice(7), bytes)) throw Error('保存 localStorage 失败');
        return {};
      }
      throw Error('不支持写入此文件');
    }
    case 'remove': {
      if (launched) throw Error('请先退出游戏');
      const target = sanitizePath(m.path);
      if (target === 'scoreth13.dat') {
        localStorage.removeItem('th13.scoredat');
        localStorage.removeItem('th13.save');
        return {};
      }
      if (target.startsWith('replay/')) {
        if (!removeReplayFile(target.slice(7))) throw Error('文件不存在');
        return {};
      }
      throw Error('不支持删除此文件');
    }
    default:
      throw Error('不支持的操作');
  }
}

window.addEventListener('message', e => {
  const m = e.data;
  if (e.source !== parent || e.origin !== location.origin || m?.protocol !== protocol || m.game !== game || !validEpoch || m.epoch !== epoch || typeof m.command !== 'string') return;
  queue = queue.then(async () => {
    if (await initialized === false) return;
    try {
      const result = await command(m);
      if (typeof m.request === 'string') parent.postMessage({protocol, game, epoch, request: m.request, ok: true, ...result}, location.origin);
    } catch (e) {
      if (typeof m.request === 'string') parent.postMessage({protocol, game, epoch, request: m.request, ok: false, error: String(e), errno: e?.errno}, location.origin);
      else fatal(e);
    }
  }).catch(fatal);
});

document.addEventListener('visibilitychange', () => {
  if (launched && display.confirmed()) {
    clearKeyboard();
    cancelTouch();
    core?._th13_loop_pause(+(document.hidden || !!document.getElementById('th13-practice')?.open));
  }
});
window.addEventListener('blur', () => {
  clearKeyboard();
  cancelTouch();
});

for (const [event, type] of [['pointerdown', 0], ['pointermove', 1], ['pointerup', 2],
                            ['pointercancel', 3], ['lostpointercapture', 3]]) {
  canvas.addEventListener(event, e => {
    if (type !== 0 && !canvasPointers.has(e.pointerId)) return;
    if (type === 3) return cancelTouch(e.pointerId);
    if (!launched || !options.touchEnabled || document.getElementById('th13-practice')?.open || e.pointerType === 'mouse') return;
    e.preventDefault();
    if (type === 0) {
      canvasPointers.add(e.pointerId);
      try { canvas.setPointerCapture(e.pointerId); } catch (error) { if (error.name !== 'NotFoundError') throw error; }
    } else if (type === 2) canvasPointers.delete(e.pointerId);
    const b = canvas.getBoundingClientRect();
    if (b.width && b.height) core._th13_touch(type, e.pointerId,
      (e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height);
  }, {passive: false});
}

for (const event of ['keydown', 'keyup']) window.addEventListener(event, e => {
  if (!launched || e.altKey || e.metaKey) return;
  if (practiceKey(e, event === 'keydown')) {
    e.preventDefault();
    return;
  }
  if (document.getElementById('th13-practice')?.open) return;
  if (keyboard.mapNative(e, event === 'keydown')) {
    e.preventDefault();
    e.stopImmediatePropagation();
    return;
  }
  if (keyboard.event(e, event === 'keydown')) {
    e.preventDefault();
    e.stopPropagation();
  }
}, {capture: true});

for (const event of ['pointerdown', 'keydown']) window.addEventListener(event, () => core?.SDL3?.audioContext?.resume().catch(() => {}), {capture: true});
const display = bindWebGLPresentation(canvas, displayError, message => fatal(Error(message)));
canvas.addEventListener('webglcontextrestored', () => console.warn('[th13] 图形上下文已恢复，请重新启动游戏。'));
window.addEventListener('pagehide', () => {
  clearKeyboard();
  if (launched) {
    core._th13_loop_stop();
    closeAudio();
  }
});

const initialized = (async () => {
  let last = performance.now(), ticks = 0, presents = 0, maxFrameMs = 0;
  core = await createModule({
    canvas,
    printErr: console.error,
    onGameFrame(ok, ms, count) {
      if (!ok) { fatal(Error(err())); return; }
      if (!display.confirmed()) return;
      ticks += count;
      presents++;
      maxFrameMs = Math.max(maxFrameMs, ms);
      if (!first) {
        first = true;
        last = performance.now();
        ticks = 0;
        presents = 0;
        maxFrameMs = 0;
        emit('first-frame');
      }
      const now = performance.now();
      if (now - last >= 1000) {
        const audio = core.th13Audio;
        if (audio) emit('audio-health', {
          ready: audio.device && !audio.failed, renderedFrames: audio.mixedFrames,
          queuedFrames: audio.queuedFrames, queuedMs: audio.queuedFrames * 1000 / audio.sampleRate,
          errorCode: +audio.failed, backend: 'SDL3', track: audio.track,
          cursor: audio.musicCursor, musicEnabled: music, suspended: audio.suspended,
        });
        emit('frame-health', {
          fps: presents * 1000 / (now - last),
          simulationFps: ticks * 1000 / (now - last),
          maxGapMs: maxFrameMs,
        });
        last = now;
        ticks = 0;
        presents = 0;
        maxFrameMs = 0;
      }
      if (core._th13_phase() === 4) void stop().catch(fatal);
    }
  });

  core.SDL3 = core.SDL3 || {};
  if (query.get('glDebug') === '1') core._th13_debug_gl_checks?.(1);
  if (parent !== window && parent.__touhouAudioContext) core.SDL3.audioContext = parent.__touhouAudioContext;
  window.Module = core;
  window.FS = core.FS;
  core.resetBrowserKeyboard = () => keyboard.clear();
  core.clearsInputOnBlur = true;
  core.onReplaySaved = (name, bytes) => {
    try {
      return writeReplayFile(String(name).toLowerCase(), bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
    } catch (error) {
      console.warn('[th13] replay persist failed:', error);
      return false;
    }
  };

  if (query.get('managedData') === '1') {
    if (!validEpoch || parent === window || typeof parent.__eaglerPrepareManagedRuntimeDataV1 !== 'function') {
      throw Error('请从 eagler-touhou 启动此运行时');
    }
    const {buffer} = await parent.__eaglerPrepareManagedRuntimeDataV1({game, generation: query.get('gameGeneration'), epoch});
    let byteLength = 0;
    try { byteLength = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength').get.call(buffer); }
    catch {}
    if (byteLength < 16 || byteLength > 256 * 1024 * 1024)
      throw Error('游戏资源包无效');
    const view = new DataView(buffer);
    const magic = new TextDecoder().decode(new Uint8Array(buffer, 0, 8));
    if (magic !== 'TH13PK01') throw Error('非法神灵庙资源包 magic: ' + magic);
    const manifestLength = view.getUint32(8, true);
    if (!manifestLength || manifestLength > 1024 * 1024 || manifestLength > buffer.byteLength - 12)
      throw Error('资源清单长度无效');
    const manifest = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(new Uint8Array(buffer, 12, manifestLength)));
    const baseOffset = 12 + manifestLength;
    if (manifest.schema !== 'th13-prepared-content/1' || manifest.game !== game || !Array.isArray(manifest.files))
      throw Error('资源清单格式无效');
    const names = new Set();
    let offset = 0;
    const verified = [];
    for (const f of manifest.files) {
      if (!f || typeof f.path !== 'string' || (!isManagedMusicShard('/' + f.path) &&
          !/^assets\/[a-zA-Z0-9_-]+\.(?:png|anm|ecl|std|sht|msg|wav|rpy|fmt|txt|ver|ogg)$/.test(f.path)) ||
          names.has(f.path) || !Number.isSafeInteger(f.offset) || f.offset !== offset ||
          !Number.isSafeInteger(f.bytes) || f.bytes <= 0 || f.bytes > buffer.byteLength - baseOffset - offset ||
          typeof f.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(f.sha256)) throw Error('资源条目无效');
      const fileBytes = new Uint8Array(buffer, baseOffset + offset, f.bytes);
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', fileBytes));
      const sha256 = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
      if (sha256 !== f.sha256) throw Error('资源校验失败：' + f.path);
      verified.push([f.path, fileBytes]);
      names.add(f.path);
      offset += f.bytes;
    }
    if (baseOffset + offset !== buffer.byteLength) throw Error('资源包尾部长度无效');
    for (const name of [...runtimeAssets, 'thbgm.fmt'])
      if (!names.has('assets/' + name)) throw Error('资源包缺少：' + name);
    const musicParts = [];
    core.FS.mkdirTree('/assets');
    for (const [path, bytes] of verified) {
      if (isManagedMusicShard('/' + path)) musicParts.push(['/' + path, bytes]);
      else core.FS.writeFile('/' + path, bytes, {canOwn: true});
    }
    if (musicParts.length) {
      if (names.has('assets/thbgm.ogg')) throw Error('资源包含两份音乐');
      writeManagedMusic(core.FS, musicParts);
    }

    const response = await fetch('./resources.json').catch(() => null);
    if (response && response.ok) {
      const resManifest = await response.json();
      if (resManifest.schema === 'eagler-sdl-resources/1' && resManifest.game === game && Array.isArray(resManifest.resources)) {
        for (const r of resManifest.resources) await resource(r);
      }
    }
  } else {
    core.FS.mkdirTree('/assets');
    for (const name of runtimeAssets) {
      const r = await fetch('assets/' + name).catch(() => null);
      if (r && r.ok) {
        core.FS.writeFile('/assets/' + name, new Uint8Array(await r.arrayBuffer()));
      }
    }
    const font = await fetch('assets/msgothic.ttc').catch(() => null);
    if (font && font.ok) core.FS.writeFile('/msgothic.ttc', new Uint8Array(await font.arrayBuffer()));
  }

  if (query.get('probe') === '1') window.__th13Core = core;
  emit('ready');
  if (query.get('standalone') === '1' || (!validEpoch && parent === window)) {
    await command({command: 'launch'});
  }
})().catch(e => {
  if (e?.name === 'AbortError' && e?.message === 'EAGLER_RUNTIME_SESSION_SUPERSEDED') return false;
  fatal(e);
  throw e;
});
