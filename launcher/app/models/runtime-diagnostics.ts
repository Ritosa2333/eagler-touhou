import {compactDiagnosticText, compactRendererLabel, runtimeDiagnosticsVisibleByDefault} from '../../src/launcher/runtime-diagnostics-model.mts';
import type {RuntimeDiagnosticState} from '../../src/launcher/app-types.mts';
import type {RuntimeService} from '../services/runtime';

export const RUNTIME_DIAGNOSTICS_STORAGE_KEY = 'eagler-touhou-runtime-diagnostics-v1';
const preferenceKey = RUNTIME_DIAGNOSTICS_STORAGE_KEY;
export interface RuntimeDiagnosticsSnapshot {
  enabled: boolean; visible: boolean; severity: '' | 'warn' | 'bad';
  browser: string; audio: string; renderer: string; frame: string;
}
export interface RuntimeDiagnosticsOptions {
  runtime: Pick<RuntimeService, 'getSnapshot' | 'subscribe' | 'subscribeEvents' | 'getMidiEventContext'>;
  browser: () => string;
  testBuild: () => boolean;
  frameLimit60: () => boolean;
  storage: Pick<Storage, 'getItem' | 'setItem'> | null;
  translate(key: string, params?: Record<string, string | number>): string;
  window: Pick<Window, 'requestAnimationFrame' | 'cancelAnimationFrame' | 'setInterval' | 'clearInterval' | 'addEventListener' | 'removeEventListener'>;
  frame: Pick<HTMLIFrameElement, 'contentWindow'>;
  now?: () => number;
}
/** Main app2244–2312/2399–2420/2720–2749. Native messages arrive only through
 * the authenticated Runtime owner; this model never reads filesystem state. */
export function createRuntimeDiagnostics(options: RuntimeDiagnosticsOptions) {
  const {runtime, window: win} = options, now = options.now ?? (() => performance.now());
  const listeners = new Set<() => void>();
  let preference: boolean | null = null;
  try {const saved = options.storage?.getItem(preferenceKey); if (saved === '1' || saved === '0') preference = saved === '1';} catch {}
  let epoch = runtime.getSnapshot().epoch, serial = 0, disposed = false;
  let timer: number | null = null, hostFrame: number | null = null, childFrame: number | null = null;
  let child: Window | null = null, activeEpoch: number | null = null;
  const initial = (): RuntimeDiagnosticState => ({fps: null, maxGapMs: null, hostRafHz: null, childRafHz: null, minQueuedMs: null, backend: '', underruns: 0, robust: false, renderer: ''});
  let data = initial(), snapshot: Readonly<RuntimeDiagnosticsSnapshot>;
  function render() {
    if (disposed) return;
    const state = runtime.getSnapshot(), t = options.translate;
    const hz = (value: number | null) => value !== null && Number.isFinite(value) ? Math.round(value) : '--';
    const finite = (value: number | null): value is number => value !== null && Number.isFinite(value);
    const software = /SwiftShader|llvmpipe|software raster/i.test(data.renderer);
    const bad = software || data.underruns > 0 || (finite(data.minQueuedMs) && data.minQueuedMs < 5) || (finite(data.maxGapMs) && data.maxGapMs >= 80);
    const warn = !bad && ((finite(data.minQueuedMs) && data.minQueuedMs < 20) || (finite(data.maxGapMs) && data.maxGapMs >= 35));
    const outputLatency = data.outputLatencyMs ?? null;
    const sampleP95 = data.p95Ms ?? null;
    const audio = [finite(data.minQueuedMs) ? `${Math.max(0, Math.round(data.minQueuedMs))}ms` : finite(outputLatency) ? `out ${Math.round(outputLatency)}ms` : '--', data.backend === 'worklet' ? 'AW' : data.backend === 'script' ? 'SP' : data.backend === 'web-audio' ? 'WebAudio' : '', data.robust ? t('diagnostics.audioRobust') : '', data.underruns > 0 ? t('diagnostics.audioUnderruns', {count: data.underruns}) : ''].filter(Boolean).join(' ');
    const frame = [t('diagnostics.frameShort', {hz: hz(data.hostRafHz), age: ''}), `C${hz(data.childRafHz)}`, `P${hz(data.fps)}`, `gap ${finite(data.maxGapMs) ? `${Math.round(data.maxGapMs)}ms` : '--'}`, `lock ${options.frameLimit60() ? '60' : 'off'}`, finite(sampleP95) ? `p95 ${sampleP95.toFixed(1)}ms` : ''].filter(Boolean).join(' - ');
    const next: RuntimeDiagnosticsSnapshot = {
      enabled: preference ?? options.testBuild(),
      visible: runtimeDiagnosticsVisibleByDefault(options.testBuild(), state.launched, preference),
      severity: bad ? 'bad' : warn ? 'warn' : '',
      browser: compactDiagnosticText(t('diagnostics.browser', {value: options.browser()})),
      audio: compactDiagnosticText(t('diagnostics.audio', {value: audio})),
      renderer: compactDiagnosticText(t('diagnostics.graphics', {value: compactRendererLabel(data.renderer)})),
      frame: compactDiagnosticText(frame),
    };
    if (snapshot && snapshot.enabled === next.enabled && snapshot.visible === next.visible
      && snapshot.severity === next.severity && snapshot.browser === next.browser
      && snapshot.audio === next.audio && snapshot.renderer === next.renderer && snapshot.frame === next.frame) return;
    snapshot = Object.freeze(next);
    for (const listener of listeners) listener();
  }
  function stopProbe() {
    serial++; activeEpoch = null;
    if (timer !== null) win.clearInterval(timer);
    if (hostFrame !== null) win.cancelAnimationFrame(hostFrame);
    if (childFrame !== null) {try {child?.cancelAnimationFrame(childFrame);} catch { /* A retired document may no longer be same-origin. */ }}
    timer = hostFrame = childFrame = null; child = null;
  }
  function startProbe() {
    const state = runtime.getSnapshot();
    if (!state.launched || !state.firstFrame || activeEpoch === state.epoch) return;
    stopProbe(); const context = runtime.getMidiEventContext(); const target = options.frame.contentWindow;
    if (!context || !target?.requestAnimationFrame) return;
    const id = serial; activeEpoch = state.epoch; child = target;
    let hostStart = now(), childStart = hostStart, hosts = 0, children = 0;
    const currentDocument = () => {
      if (disposed || id !== serial || options.frame.contentWindow !== target) return false;
      const live = runtime.getSnapshot();
      if (!live.launched || live.epoch !== context.epoch) return false;
      try {return target.document === context.document && target.location.href === live.source;}
      catch {return false;}
    };
    const host = () => {if (!currentDocument()) return; const time = now(); hosts++; if (time - hostStart >= 500) {data.hostRafHz = hosts * 1000 / (time - hostStart); hosts = 0; hostStart = time;} hostFrame = win.requestAnimationFrame(host);};
    const nested = () => {if (!currentDocument()) return; const time = now(); children++; if (time - childStart >= 500) {data.childRafHz = children * 1000 / (time - childStart); children = 0; childStart = time;} childFrame = target.requestAnimationFrame(nested);};
    hostFrame = win.requestAnimationFrame(host); childFrame = target.requestAnimationFrame(nested);
    // The callbacks only count frames. Check the full Runtime identity at publication.
    timer = win.setInterval(() => {
      if (currentDocument() && runtime.getMidiEventContext()?.document === context.document) render();
      else stopProbe();
    }, 500);
  }
  const unsubscribe = runtime.subscribe(() => {
    const state = runtime.getSnapshot();
    if (state.epoch !== epoch) {epoch = state.epoch; stopProbe(); data = initial();}
    if (!state.launched) stopProbe(); else startProbe();
    render();
  });
  const unsubscribeEvents = runtime.subscribeEvents(message => {
    if (message.event === 'runtime-info' && typeof message.renderer === 'string') data.renderer = message.renderer;
    if (message.event === 'frame-health') {data.fps = Number.isFinite(Number(message.fps)) ? Number(message.fps) : null; data.maxGapMs = Number.isFinite(Number(message.maxGapMs)) ? Number(message.maxGapMs) : null; data.p95Ms = typeof message.p95Ms === 'number' && Number.isFinite(message.p95Ms) && message.p95Ms >= 0 ? message.p95Ms : null;}
    if (message.event === 'audio-health') {data.minQueuedMs = Number.isFinite(Number(message.minQueuedMs)) ? Number(message.minQueuedMs) : null; data.backend = message.backend === 'worklet' ? 'worklet' : message.backend === 'script' ? 'script' : message.backend === 'web-audio' ? 'web-audio' : ''; data.outputLatencyMs = typeof message.outputLatencyMs === 'number' && Number.isFinite(message.outputLatencyMs) && message.outputLatencyMs >= 0 ? message.outputLatencyMs : null; data.underruns = Math.max(0, Number(message.underruns) || 0); data.robust = !!message.robust;}
    if (message.event === 'first-frame') startProbe();
    render();
  });
  const storageChanged = (event: Event) => {const change = event as StorageEvent; if (change.key !== preferenceKey) return; preference = change.newValue === '1' ? true : change.newValue === '0' ? false : null; render();};
  win.addEventListener('storage', storageChanged); render(); startProbe();
  return {
    getSnapshot: () => snapshot, subscribe(listener: () => void) {listeners.add(listener); return () => {listeners.delete(listener);};},
    refresh: render,
    toggle() {preference = !(preference ?? options.testBuild()); try {options.storage?.setItem(preferenceKey, preference ? '1' : '0');} catch {} render();},
    dispose() {disposed = true; stopProbe(); unsubscribe(); unsubscribeEvents(); win.removeEventListener('storage', storageChanged); listeners.clear();},
  };
}
