// Loaded before the game module so initialization failures and Emscripten's
// stderr survive even when the WebAssembly instance cannot finish starting.
(() => {
  'use strict';
  if (globalThis.__eaglerCrashReporterV1) return;
  const scriptUrl = document.currentScript?.src || location.href;
  const game = /\bth(?:075|12|14|15)\b/.exec(location.pathname)?.[0] || '';
  const onDemand = game === 'th075';
  const multiplayer = location.pathname.includes('/multiplayer/') ||
    new URLSearchParams(location.search).get('runtimeVariant') === 'multiplayer';
  const generation = /\/([a-f0-9]{64})\//.exec(location.pathname)?.[1] || '';
  const logs = [], events = [], samples = [];
  let core, context, report, build, stopped = false, autoSample = true;
  const append = (list, value, limit) => { list.push(value); if (list.length > limit) list.shift(); };
  const trim = value => String(value).slice(0, 12000).replace(/(?:https?|wss?):\/\/[^\s"<>]+/gi, url => {
    try { const parsed = new URL(url); parsed.search = ''; parsed.hash = ''; return parsed.href; } catch { return url; }
  });
  function plain(value, depth = 0, seen = new Set()) {
    if (value == null || typeof value === 'boolean' || typeof value === 'number') return value;
    if (typeof value !== 'object') return trim(value);
    if (seen.has(value)) return '[circular]';
    if (depth > 5) return '[depth limit]';
    seen.add(value);
    if (value instanceof Error || Object.prototype.toString.call(value).endsWith('Error]'))
      return {name:trim(value.name), message:trim(value.message), stack:trim(value.stack || ''), cause:plain(value.cause, depth + 1, seen)};
    if (ArrayBuffer.isView(value)) return {type:value.constructor.name, bytes:value.byteLength};
    if (Array.isArray(value)) return value.slice(0, 80).map(v => plain(v, depth + 1, seen));
    const out = {};
    for (const key of Object.keys(value).slice(0, 60)) {
      if (/token|password|secret|credential|member|netplayUrl|replayBytes|^bytes$/i.test(key)) continue;
      try { out[key] = plain(value[key], depth + 1, seen); } catch { out[key] = '[unavailable]'; }
    }
    return out;
  }
  function errorValue(value) {
    return plain(value instanceof Error ? value : new Error(typeof value === 'string' ? value : String(value)));
  }
  for (const level of ['warn', 'error']) {
    const original = console[level];
    console[level] = function(...args) {
      try { append(logs, {time:new Date().toISOString(), level, values:args.slice(0, 8).map(v => plain(v))}, 100); } catch {}
      return original.apply(this, args);
    };
  }
  function sample() {
    if (stopped || !core) return;
    const value = {time:new Date().toISOString()};
    try {
      const heap = core.HEAPU8;
      if (heap) value.wasmMemoryBytes = heap.byteLength;
      const scalar = name => typeof core[name] === 'function' ? core[name]() : undefined;
      const words = (name, count, signed = false) => {
        if (!heap || typeof core[name] !== 'function') return undefined;
        const pointer = core[name]() >>> 0;
        if (!pointer || pointer % 4 || pointer + count * 4 > heap.length) return undefined;
        return Array.from((signed ? new Int32Array(heap.buffer) : new Uint32Array(heap.buffer)).subarray(pointer / 4, pointer / 4 + count));
      };
      const prefix = game || (core._th15_frame ? 'th15' : 'th12');
      const nativePrefix = prefix === 'th14' ? 'th11' : prefix;
      value.frame = scalar('_' + nativePrefix + '_frame');
      value.phase = scalar('_' + nativePrefix + '_phase');
      if (onDemand) {
        value.scene = scalar('_th075_scene');
        const status = words('_th075_mp_status', 56);
        if (status) {
          const [,state,frame,confirmedFrame,spectator,player,inputDelay,digest,restarts] = status;
          value.netplayStatus = {state,frame,confirmedFrame,spectator:!!spectator,player,inputDelay,digest,restarts};
          value.rollback = {frame,confirmedFrame,corrections:status[48],replayedFrames:status[49],predictionLimit:status[51],mode:status[52]};
        }
        const playback = status?.[4] ? words('_th075_mp_playback_state', 9) : undefined;
        if (playback) {
          const [min,position,received,target,paused,seeking] = playback;
          value.spectatorPlayback = {min,position,received,target,paused:!!paused,seeking:!!seeking};
        }
      } else if (prefix === 'th14') {
        value.stage = scalar('_th11_stage');
        value.wasmAllocatedBytes = scalar('_th11_dynamic_allocs');
        value.checkpointArenaBytes = scalar('_th14_checkpoint_bytes');
        const battle = words('_th14_battle_diagnostics', 5);
        if (battle) {
          const [spellFlags, spellId, spellElapsed, bullets, items] = battle;
          value.battle = {spellFlags, spellId: spellId | 0, spellElapsed: spellElapsed | 0, bullets, items};
        }
        const rollback = words('_th14_room_rollback', 6);
        if (rollback) {
          const [frame, confirmedFrame, corrections, replayedFrames, combatCorrections, predictionLimit] = rollback;
          value.rollback = {frame, confirmedFrame, corrections, replayedFrames, combatCorrections, predictionLimit};
        }
      } else {
        value.netplayStatus = words('_' + prefix + '_mp_status', 24);
        const rollback = words('_' + prefix + '_mp_rollback_status', prefix === 'th12' ? 8 : 9);
        if (rollback) value.rollback = prefix === 'th12'
          ? {version:rollback[0], corrections:rollback[1], replayedFrames:rollback[2], committedFrames:rollback[3], correcting:!!rollback[4], requestedFrame:rollback[5], frontier:rollback[6], worldReady:!!rollback[7]}
          : {version:rollback[0], enabled:!!rollback[1], corrections:rollback[2], replayedFrames:rollback[3], lastDepth:rollback[4], peakDepth:rollback[5], replayRemaining:rollback[6], fenceFrame:rollback[7], presentationFps:rollback[8]/100};
      }
      if (context && !onDemand) value.gameState = plain(context());
      if (prefix === 'th12' && value.gameState?.session) {
        if (typeof core._th12_stage_flow === 'function' && typeof core._th12_stage_flow_size === 'function') {
          const pointer = core._th12_stage_flow() >>> 0, length = core._th12_stage_flow_size() >>> 0;
          if (length && length <= 65536 && pointer + length <= heap?.length)
            value.stageFlow = plain(JSON.parse(new TextDecoder().decode(heap.subarray(pointer, pointer + length))));
        }
        const pointer = scalar('_th12_hud') >>> 0, length = Math.min(scalar('_th12_hud_size') >>> 0, 64);
        if (pointer && length && pointer + length * 4 <= heap?.length)
          value.hud = Array.from(new Float32Array(heap.buffer, pointer, length));
      }
    } catch (e) { value.sampleError = errorValue(e); }
    append(samples, value, 30);
  }
  function feedbackReport(value) {
    const draft = {...value, logs:value.logs.slice(), events:value.events.slice(), samples:value.samples.slice()};
    const encoder = new TextEncoder();
    const limit = 256 * 1024;
    for (const key of ['logs', 'events', 'samples']) {
      while (encoder.encode(JSON.stringify(draft)).length > limit && draft[key].length) {
        draft[key].splice(0, Math.ceil(draft[key].length / 2));
        draft.feedbackReportTruncated = true;
      }
    }
    const data = JSON.stringify(draft);
    if (encoder.encode(data).length > limit) throw new Error('反馈附件超过 256 KiB，请下载完整报告后联系维护者。');
    return data;
  }
  const displayedReports = new WeakMap();
  function hostUI(target) {
    if (target.__eaglerCrashReportHostV1) return target.__eaglerCrashReportHostV1;
    // Standalone games already own their native error surface.
    return {show(value) {
      const element = document.querySelector('#error,#notice');
      if (element) {
        const text = value.errors.map(e => e.error.stack || e.error.message).join('\n\n');
        displayedReports.set(element, text);
        element.textContent = text;
        element.hidden = false;
      }
    }};
  }
  function reportActions(target, value) {
    const doc = target.document;
    const href = doc.querySelector?.('a.book-top-feedback[href]')?.href;
    return {
      download() {
        const url = target.URL.createObjectURL(new Blob([JSON.stringify(value,null,2)+'\n'],{type:'application/json;charset=utf-8'}));
        const link = doc.createElement('a'); link.href=url; link.download=`eagler-${value.game||'game'}-crash-${value.id}.json`;
        doc.body.append(link); link.click(); link.remove(); target.setTimeout(()=>target.URL.revokeObjectURL(url),60000);
      },
      feedback: href ? () => {
        const endpoint = new URL('api/touhou/feedback-report',href);
        if (!['https:','http:'].includes(endpoint.protocol)) return;
        const form = doc.createElement('form');
        form.method='post'; form.action=endpoint.href; form.target='_blank'; form.rel='noopener'; form.enctype='multipart/form-data'; form.hidden=true;
        const input=doc.createElement('input'); input.type='hidden'; input.name='report'; input.value=feedbackReport(value); form.append(input);
        doc.body.append(form); try { form.submit(); } finally { form.remove(); }
      } : undefined,
    };
  }
  // Existing native hosts still forward transport termination through their
  // fatal callback. Filter only known interruption messages here; the caller
  // remains responsible for pausing, saving and returning to the room.
  function expectedInterruption(error, fields) {
    if (fields.source === 'wasm-abort' || error?.name === 'RuntimeError') return false;
    const message = String(error?.message ?? error).trim().replace(/^运行中断[：:]\s*/, '');
    if (error?.name === 'AbortError' && [
      'EAGLER_RUNTIME_SESSION_SUPERSEDED',
      'Managed TH128 multiplayer resources were retired',
      '标题已关闭',
    ].includes(message)) return true;
    // SessionChannel appends per-seat diagnostic frontiers in some titles.
    if (/^(?:Confirmed peer input stopped advancing|Peer session handshake timed out|Peer transport disconnected)(?: \(seat \d+, [^\r\n]*\))?$/.test(message)) return true;
    return /^(?:RTC peer P\d+ (?:disconnected|ICE restart exhausted|standby path unavailable)|WebRTC transport replacement (?:timed out|failed)|WebRTC connection unavailable(?:; WebSocket gameplay fallback is disabled)?|WebRTC signaling unavailable|WebSocket relay (?:error|session ended)|Spectator relay (?:error|closed)|Spectator fell too far behind)$/.test(message);
  }
  function fatal(error, fields={}) {
    try {
      if (expectedInterruption(error, fields)) {
        stopped = true;
        append(logs, {time:new Date().toISOString(), level:'warn', values:[errorValue(error)]}, 100);
        return;
      }
      if (onDemand && !stopped && fields.source !== 'wasm-abort' && error?.name !== 'RuntimeError') sample();
      stopped=true;
      if (!report) {
        const when=new Date();
        report={schema:'eagler-touhou/crash-report/1',reporterVersion:1,id:when.toISOString().replace(/[^0-9TZ]/g,'')+'-'+Math.random().toString(16).slice(2,8),createdAt:when.toISOString(),game,multiplayer,generation,
          runtime:{url:location.origin+location.pathname,build:plain(build)},
          environment:{userAgent:navigator.userAgent,language:navigator.language,languages:navigator.languages,platform:navigator.platform,hardwareConcurrency:navigator.hardwareConcurrency,deviceMemoryGiB:navigator.deviceMemory,online:navigator.onLine,crossOriginIsolated:globalThis.crossOriginIsolated,sharedArrayBuffer:typeof SharedArrayBuffer==='function',visibility:document.visibilityState,viewport:{width:innerWidth,height:innerHeight,pixelRatio:devicePixelRatio},timezone:Intl.DateTimeFormat().resolvedOptions().timeZone},
          errors:[],logs:[],events:[],samples:[]};
        if (onDemand) {
          try { if (context) report.gameState=plain(context()); } catch {}
          loadBuildMetadata();
        }
      }
      const entry={time:new Date().toISOString(),source:fields.source||'runtime-fatal',error:errorValue(error)};
      if (!report.errors.some(e=>e.source===entry.source&&e.error.message===entry.error.message)) append(report.errors,entry,12);
      report.logs=logs.slice();report.events=events.slice();report.samples=samples.slice();
      report.runtime.build=plain(build);
      if (game === 'th14' && globalThis.__eaglerNetplayLanActive) {
        report.lastFrame = {frame:globalThis.__eaglerNetplayLanFrame, confirmedFrame:globalThis.__eaglerNetplayLanConfirmed};
      }
      if (core?.HEAPU8) report.wasmMemoryBytes=core.HEAPU8.byteLength;
      const memory=performance.memory; if(memory)report.browserMemory={usedBytes:memory.usedJSHeapSize,totalBytes:memory.totalJSHeapSize,limitBytes:memory.jsHeapSizeLimit};
      const transport=globalThis.__eaglerPeerTransport;
      if(transport)report.transport=plain({route:transport.route,connectionState:transport.connectionState,
        receivedQueued:transport.received?.length-(transport.receivedHead||0),channelEvents:transport.channelEvents,
        peers:transport.peers&&Array.from(transport.peers).slice(0,2).map(([peer,p])=>({peer,
          connectionState:p.pc?.connectionState,iceConnectionState:p.pc?.iceConnectionState,sctpState:p.pc?.sctp?.state,
          input:{readyState:p.inputDc?.readyState,bufferedAmount:p.inputDc?.bufferedAmount},
          control:{readyState:p.controlDc?.readyState,bufferedAmount:p.controlDc?.bufferedAmount},route:p.adaptive?.snapshot?.()}))});
      let host=window;try{if(parent!==window&&parent.location.origin===location.origin)host=parent;}catch{}
      try{hostUI(host).show(report,reportActions(host,report));}catch{hostUI(window).show(report,reportActions(window,report));}
    } catch {}
  }
  function bindCore(module, details={}) {
    core=module;context=details.context;autoSample=details.autoSample!==false; if(details.build)build={...build,...details.build};
    if (details.hookAbort!==false) {
      try { const before=module.onAbort; module.onAbort=reason=>{fatal(new Error(String(reason)),{source:'wasm-abort'});if(typeof before==='function')before(reason);}; } catch {}
    }
    if (!onDemand) sample();
  }
  globalThis.__eaglerCrashReporterV1={fatal,bindCore,sample,identify:details=>{build={...build,...details};if(report)report.runtime.build=plain(build);},report:()=>report};
  addEventListener('error',event=>{
    if(event.error||event.message)fatal(event.error||new Error(event.message),{source:'uncaught-error'});
    else if(event.target?.tagName==='SCRIPT')fatal(new Error('游戏脚本加载失败：'+(event.target.src||'')),{source:'script-load'});
  },true);
  addEventListener('unhandledrejection',event=>fatal(event.reason,{source:'unhandled-rejection'}));
  function loadBuildMetadata() {
    fetch(new URL('./manifest.json',scriptUrl)).then(r=>r.ok?r.json():null).then(value=>{if(value){build={...value,...build};if(report)report.runtime.build=plain(build);}}).catch(()=>{});
    fetch(new URL('./crash-code-identities.json',scriptUrl)).then(r=>r.ok?r.json():null).then(value=>{
      if(Array.isArray(value?.files)){build={...build,codeIdentities:value.files.filter(f=>/\.wasm$|^(?:core|th14-sdl(?:-single)?|th075|th15|shell|multiplayer)\.mjs$/.test(f.path))};if(report)report.runtime.build=plain(build);}
    }).catch(()=>{});
  }
  // The TH075 shell forwards its caught failures directly. It has no periodic
  // sampling, Runtime message observer or metadata fetch during play.
  if (onDemand) return;
  function observe() {
    for(const element of document.querySelectorAll('#error,#notice')) {
      const check=()=>{
        // A script failure can render here even before DOMContentLoaded.
        // Ignore our own output without silencing later native errors.
        const text = element.textContent;
        if (text === displayedReports.get(element)) return;
        displayedReports.delete(element);
        const message = text.trim();
        if (message && !element.hasAttribute('data-crash-reported') && (element.id === 'error' || /^运行中断[：:]/.test(message)))
          fatal(new Error(message), {source:'native-fatal'});
      };
      new MutationObserver(check).observe(element,{childList:true,subtree:true,characterData:true});check();
    }
    document.querySelector('canvas')?.addEventListener('webglcontextlost',()=>fatal(new Error('WebGL 图形上下文丢失'),{source:'webgl-context-lost'}));
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',observe,{once:true});else observe();
  addEventListener('message',event=>{
    if(event.origin!==location.origin||event.source!==window&&event.source!==parent)return;
    const data=event.data;
    if(data?.protocol!=='eagler-touhou/1')return;
    if(data.command==='configure'){
      const options = game === 'th14'
        ? Object.fromEntries(['netplayMode','netplayPlayer','netplayPlayerCount','netplayInputDelay','netplayAdonisMode',
          'netplayPredictionLimit','netplayDifficulty','netplaySeed','netplaySpectator','netplayLoadouts','replayViewer',
          'touchEnabled','touchMovementMode'].filter(key=>Object.hasOwn(data.options??{},key)).map(key=>[key,data.options[key]]))
        : data.options;
      append(events,{time:new Date().toISOString(),type:'configure',options:plain(options),language:data.language},60);
    }
  });
  // postMessage to the parent does not dispatch in the child; retain emitted
  // health events at the parent without collecting other Runtime instances.
  try { if(parent!==window&&parent.location.origin===location.origin) {
    const source=window, receive=event=>{if(event.source!==source||event.origin!==location.origin)return;const d=event.data;if(d?.protocol==='eagler-touhou/1'&&['frame-health','audio-health','runtime-info','error','peer-connection'].includes(d.event))append(events,{time:new Date().toISOString(),...plain(d)},60);};
    parent.addEventListener('message',receive); addEventListener('pagehide',()=>parent.removeEventListener('message',receive),{once:true});
  }} catch {}
  setInterval(()=>{if(!stopped&&!core&&globalThis.Module)bindCore(globalThis.Module);else if(autoSample)sample();},1000);
  loadBuildMetadata();
})();
