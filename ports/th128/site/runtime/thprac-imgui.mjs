import {ImGuiRenderer} from './thprac-imgui-renderer.mjs';
import {getInstalledResourceFetchProvider} from '../resource-fetch.mjs';

const keyCodes = {
  Backspace: 8, Tab: 9, Enter: 13, ShiftLeft: 16, ShiftRight: 16, ControlLeft: 17, Escape: 27,
  Space: 32, PageUp: 33, PageDown: 34, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38,
  ArrowRight: 39, ArrowDown: 40, Insert: 45, Delete: 46, KeyA: 65, KeyC: 67,
  KeyV: 86, KeyX: 88, KeyY: 89, KeyZ: 90,
};
const pointerTypes = {down: 0, move: 1, up: 2, cancel: 3};
const encode = new TextEncoder();
const decode = new TextDecoder();
const scratchSize = 128 * 1024;

async function readPracticeFont(signal) {
  const target = '/unifont.otf', provider = getInstalledResourceFetchProvider();
  const response = provider?.targets?.includes(target)
    ? await provider.fetch(target, {signal})
    : await fetch('/shared' + target, {signal, redirect: 'error'});
  if (!response.ok) throw new Error('TH128 practice font could not be loaded');
  return response.arrayBuffer();
}

export async function createThpracImGui(canvas, core, locale, {signal} = {}) {
  const bytes = await readPracticeFont(signal);
  signal?.throwIfAborted();
  const font = core._malloc(bytes.byteLength);
  if (!font) throw Error('TH128 font allocation failed');
  try {
    core.HEAPU8.set(new Uint8Array(bytes), font);
    if (!core._th128_ui_init(font, bytes.byteLength, locale())) throw Error('TH128 ImGui font initialization failed');
  } finally { core._free(font); }
  const renderer = new ImGuiRenderer(core, canvas);
  const scratch = core._malloc(scratchSize);
  let cursor = scratch;
  const reserve = size => {
    const address = cursor;
    cursor += (size + 3) & ~3;
    if (cursor > scratch + scratchSize) throw new Error('TH128 ImGui input exceeded its per-frame capacity');
    return address;
  };
  const string = (value, capacity) => {
    const bytes = encode.encode(value);
    const length = capacity ?? bytes.length + 1;
    const address = reserve(length);
    const buffer = core.HEAPU8.subarray(address, address + length);
    buffer.fill(0);
    buffer.set(bytes.subarray(0, length - 1));
    return address;
  };
  return {
    core,
    frame({mobile, mobileVisible, practice}, render) {
      cursor = scratch;
      core._th128_ui_begin(+mobile, +mobileVisible, +practice, locale());
      try { render(this); } finally { core._th128_ui_end(); }
      const visible = renderer.render();
      canvas.hidden = !visible;
    },
    window(title, panel, locale, bounds, render) {
      const body = core._th128_ui_window(string(title), panel, locale, ...bounds);
      try { if (body) render(); } finally { core._th128_ui_end_window(); }
    },
    enabled(enabled, render) {
      core._th128_ui_enabled(+enabled);
      try { return render(); } finally { core._th128_ui_end_enabled(+enabled); }
    },
    focus: label => core._th128_ui_focus(string(label)),
    heading: (label, open = false) => !!core._th128_ui_heading(string(label), +open),
    text: label => core._th128_ui_text(string(label)),
    speed(value, reset) {
      const address = reserve(16);
      new Int32Array(core.HEAPU8.buffer, address, 4).set([value.fps, value.slow, value.fast, Number(value.free)]);
      if (!core._th128_ui_speed(address, Number(reset))) return null;
      const [fps, slow, fast, free] = new Int32Array(core.HEAPU8.buffer, address, 4);
      return {fps, slow, fast, free: Boolean(free)};
    },
    keys: (frame, held, aps) => core._th128_ui_keys(frame, held, Number(aps)),
    tools: mask => core._th128_ui_tools(mask),
    info: (misses, bombs) => core._th128_ui_info(misses, bombs),
    practice(start, rank, mode, focus, route) {
      const ptr = reserve(12 * 4);
      core._th128_ui_practice(start, rank, mode, +focus, +route, ptr);
      const [origin, difficulty, play, stage, section, phase, dlg, rawScore, motivation, perfect_freeze,
        ice_power, ice_area] = new Int32Array(core.HEAPU8.buffer, ptr, 12);
      return {origin, difficulty, params: {mode: play, stage, section, phase, dlg: !!dlg,
        score: rawScore * 10, motivation, perfect_freeze, ice_power, ice_area}};
    },
    scrollText: text => core._th128_ui_scroll_text(string(text)),
    informationExpanded: () => Boolean(core._th128_ui_information_expanded()),
    separator: () => core._th128_ui_separator(),
    sameLine: () => core._th128_ui_same_line(),
    button: label => !!core._th128_ui_button(string(label)),
    checkbox: (label, value) => !!core._th128_ui_checkbox(string(label), +value),
    combo(label, value, rows) {
      if (!rows.length) return value;
      const index = Math.max(0, rows.findIndex(row => row.value === value));
      const pointers = rows.map(row => string(row.label));
      const array = reserve(rows.length * 4);
      new Uint32Array(core.HEAPU8.buffer, array, rows.length).set(pointers);
      return rows[core._th128_ui_combo(string(label), index, array, rows.length)].value;
    },
    input(label, value, capacity) {
      const buffer = string(value, capacity);
      if (!core._th128_ui_input(string(label), buffer, capacity)) return value;
      const bytes = core.HEAPU8.subarray(buffer, buffer + capacity);
      return decode.decode(bytes.subarray(0, bytes.indexOf(0)));
    },
    hit: (x, y) => !!core._th128_ui_hit(x, y),
    pointer: (type, x, y) => core._th128_ui_pointer(pointerTypes[type], x, y),
    wheel: (x, y, delta) => core._th128_ui_wheel(x, y, delta),
    busy: () => !!core._th128_ui_busy(),
    editing: () => !!core._th128_ui_editing(),
    advancedExpanded: () => !!core._th128_ui_advanced_expanded(),
    expand: (panel, expanded) => core._th128_ui_expand(panel, +expanded),
    key(event, down) {
      if (keyCodes[event.code]) core._th128_ui_key(keyCodes[event.code], +down);
      if (down && !event.ctrlKey && !event.metaKey && /^[\x20-\x7e]$/.test(event.key ?? ''))
        core._th128_ui_char(event.key.charCodeAt(0));
    },
    clearKeys: () => core._th128_ui_clear_keys(),
    dispose() { canvas.hidden = true; renderer.destroy(); core._free(scratch); },
  };
}
