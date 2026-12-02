import { Renderer } from './renderer.mjs';
import { PresentationStats } from './presentation-stats.mjs';
import { TextRenderer, defaultFont, fontStyle } from './text.mjs';
import { wavDurationFrames } from './wav-duration.mjs';

const normalized = name => name.replaceAll('\\', '/').replace(/^\.\//, '').replace(/^assets\//, '').toLowerCase();
const bits = new DataView(new ArrayBuffer(8));
const f = value => { bits.setUint32(0, value, true); return bits.getFloat32(0, true); };
const signed = value => value | 0;

export class Platform {
  constructor(canvas, input, emit) {
    this.renderer = new Renderer(canvas);
    this.input = input;
    this.emit = emit;
    this.assets = new Map();
    this.graphs = new Map();
    this.videoGraphs = new Set();
    this.sounds = new Map();
    this.fonts = new Map([
      [0, defaultFont()],
      [-1, { size: 12, weight: 400, edge: 1, antialias: true, italic: false }],
      [-2, { size: 14, weight: 400, edge: 0, antialias: false, italic: false }],
      [-3, { size: 18, weight: 400, edge: 0, antialias: false, italic: false }],
    ]);
    this.textRenderer = new TextRenderer();
    this.presentationStats = new PresentationStats();
    this.fpsLabel = document.querySelector('#fps');
    this.fitFPS = () => {
      const rect = canvas.getBoundingClientRect();
      if (this.fpsLabel) this.fpsLabel.style.transform = `translate(${rect.left + 572 * rect.width / 640}px,${rect.top + 465 * rect.height / 480}px) scale(${rect.width / 640},${rect.height / 480})`;
    };
    this.fitFPS();
    addEventListener('resize', this.fitFPS);

    this.core = null;
    this.renderHeaderPtr = 0;

    this.renderer.onPresent = time => {
      this.presentationStats.presented(time);
      let showFPS = false;
      if (this.core && this.renderHeaderPtr) {
        const H32 = this.core.HEAPU32;
        const hBase = this.renderHeaderPtr >>> 2;
        if (H32[hBase + 11] > 0) this.presented++;
        showFPS = H32[hBase + 10] !== 0;
      }
      if (this.fpsLabel) {
        this.fpsLabel.hidden = !showFPS;
        if (showFPS && (!this.fpsTime || time - this.fpsTime >= 100)) {
          this.fpsLabel.textContent = this.presentationStats.fps.toFixed(1) + 'FPS';
          this.fpsTime = time;
        }
      }
    };

    this.next = 1;
    this.defaultSize = 16;
    this.divHandles = [];
    this.music = true;
    this.bgmObjects = new Set();
    this.context = new AudioContext();
    this.bgmGain = this.context.createGain();
    this.sfxGain = this.context.createGain();
    this.bgmGain.connect(this.context.destination);
    this.sfxGain.connect(this.context.destination);
    this.bgmGain.__eaglerAudioRole = 'bgm';
    this.sfxGain.__eaglerAudioRole = 'sfx';
    this.urls = [];
    this.presented = 0;
    this.seed = 0x6d2b79f5;
    this.viewport = null;
  }

  bindWasm(core) {
    this.core = core;
    this.renderHeaderPtr = core._thkkd_render_header();
    this.renderer.bindWasm(core, this.renderHeaderPtr, this.textRenderer, (handle, defaultSize) => {
      const signedHandle = handle | 0;
      const style = (signedHandle !== 0 ? this.fonts.get(signedHandle) : null) || this.fonts.get(0);
      const size = (signedHandle !== 0 && this.fonts.has(signedHandle)) ? style.size : (defaultSize || this.defaultSize);
      return { style, size };
    });
    this.syncMpAssets();
  }

  registerGraphMeta(handle, graph) {
    if (!this.core || !graph) return;
    if (graph.video) {
      this.core._thkkd_set_graph_meta(handle, graph.hasUploaded ? graph.texId : 0, graph.width || 0, graph.height || 0, 0, 0, 1, 1, 0, 1);
      return;
    }
    const w = graph.w ?? graph.width;
    const h = graph.h ?? graph.height;
    const u0 = (graph.x ?? 0) / graph.width;
    const v0 = (graph.y ?? 0) / graph.height;
    const du = w / graph.width;
    const dv = h / graph.height;
    this.core._thkkd_set_graph_meta(handle, graph.texId, w, h, u0, v0, du, dv, graph.alpha ? 1 : 0, 0);
  }

  syncMpAssets() {
    if (!this.core) return;
    let bgHandle = 0, frame03TexId = 0, lifeHandle = 0, bombHandle = 0;
    if (this.hudBackground) {
      bgHandle = 2045;
      this.core._thkkd_set_graph_meta(bgHandle, this.hudBackground.texId, this.hudBackground.width, this.hudBackground.height, 0, 0, 1, 1, 0, 0);
    }
    const f03 = this.assets.get('dat/img/board/frame03.png')?.graph;
    if (f03) frame03TexId = f03.texId;
    const life = this.assets.get('dat/img/board/starlife.png')?.graph;
    if (life) {
      lifeHandle = 2046;
      this.core._thkkd_set_graph_meta(lifeHandle, life.texId, life.width, life.height, 0, 0, 1, 1, 1, 0);
    }
    const bomb = this.assets.get('dat/img/board/starbomb.png')?.graph;
    if (bomb) {
      bombHandle = 2047;
      this.core._thkkd_set_graph_meta(bombHandle, bomb.texId, bomb.width, bomb.height, 0, 0, 1, 1, 1, 0);
    }
    this.core._thkkd_set_mp_assets?.(bgHandle, frame03TexId, lifeHandle, bombHandle);
  }

  syncGraphMetaToWasm() {
    if (!this.core) return;
    this.core._thkkd_clear_graphs?.();
    for (const [handle, graph] of this.graphs) this.registerGraphMeta(handle, graph);
    this.syncMpAssets();
  }

  syncVideoGraph(graph) {
    const v = graph?.video;
    if (!v || v.readyState < 2 || v.videoWidth <= 0 || v.videoHeight <= 0) return;
    if (graph.width !== v.videoWidth || graph.height !== v.videoHeight || !graph.hasDimensions) {
      graph.width = v.videoWidth;
      graph.height = v.videoHeight;
      graph.hasDimensions = true;
      this.core?._thkkd_set_graph_meta(graph.handle, graph.texId, graph.width, graph.height, 0, 0, 1, 1, 0, 1);
    }
    if (v.currentTime !== graph.uploadedTime) {
      if (!graph.hasUploaded) {
        graph.hasUploaded = true;
        this.core?._thkkd_set_graph_meta(graph.handle, graph.texId, graph.width, graph.height, 0, 0, 1, 1, 0, 1);
      }
      const gl = this.renderer.gl;
      gl.bindTexture(gl.TEXTURE_2D, graph.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, v);
      graph.uploadedTime = v.currentTime;
    }
  }

  syncVideos() {
    if (!this.videoGraphs.size) return;
    for (const graph of this.videoGraphs) this.syncVideoGraph(graph);
  }

  async load(buffer, progress = () => {}) {
    if (!this.hudBackground) {
      const response = await fetch(new URL('./hud-background.png', import.meta.url));
      if (!response.ok) throw Error('多人 HUD 背景加载失败');
      const image = await createImageBitmap(await response.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      this.hudBackground = this.renderer.texture(image);
      image.close();
    }
    const bytes = new Uint8Array(buffer), view = new DataView(buffer);
    if (new TextDecoder().decode(bytes.subarray(0, 6)) !== 'THKKD1') throw Error('海惠堂 DATA 格式无效');
    const size = view.getUint32(8, true), header = JSON.parse(new TextDecoder().decode(bytes.subarray(12, 12 + size))), base = 12 + size;
    if (header.schema !== 'thkkd/web-assets/1') throw Error('海惠堂资源版本无效');
    let done = 0;
    for (const row of header.files) {
      if (row.offset < 0 || row.bytes <= 0 || base + row.offset + row.bytes > bytes.length) throw Error('海惠堂资源范围无效');
      const slice = bytes.subarray(base + row.offset, base + row.offset + row.bytes);
      const ext = row.file.split('.').pop(), mime = { png: 'image/png', ogg: 'audio/ogg', mp3: 'audio/mpeg', wav: 'audio/wav', webm: 'video/webm' }[ext];
      const blob = new Blob([slice], { type: mime }), url = URL.createObjectURL(blob);
      this.urls.push(url);
      const item = { ...row, url };
      if (ext === 'png') {
        let image;
        try { image = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); }
        catch (error) { throw Error(`图像解码失败：${row.source} (${row.bytes} bytes)：${error.message}`); }
        item.graph = { ...this.renderer.texture(image), alpha: row.intrinsicAlpha };
        image.close();
      } else if (ext === 'wav') {
        item.durationFrames = wavDurationFrames(slice);
        item.buffer = await this.context.decodeAudioData(slice.slice().buffer);
      }
      this.assets.set(normalized(row.source), item);
      progress(++done / header.files.length);
    }
    this.syncMpAssets();
  }

  asset(name) {
    const a = this.assets.get(normalized(name));
    if (!a) throw Error('缺少资源：' + name);
    return a;
  }

  graph(handle) {
    const graph = this.graphs.get(handle);
    if (graph?.video) this.syncVideoGraph(graph);
    return graph;
  }

  stopSound(sound) {
    sound.playSerial = (sound.playSerial || 0) + 1;
    if (sound.node) {
      const elapsed = Math.max(0, this.context.currentTime - (sound.started || 0));
      sound.offset = (sound.offset || 0) + elapsed;
      if (sound.node.loop) sound.offset %= sound.buffer.duration;
      try { sound.node.stop(); } catch {}
      sound.node.disconnect();
      sound.node = null;
    }
    if (sound.audio) sound.audio.pause();
    sound.playing = false;
  }

  stopAllMusic() { for (const sound of this.bgmObjects) this.stopSound(sound); }

  settleMusic(track, handle) {
    const current = track >>> 0, keep = current !== 0 && current !== 0xffffffff ? (handle >>> 0) : 0;
    for (const sound of this.bgmObjects) if (!keep || sound.handle !== keep) this.stopSound(sound);
  }

  soloMusic(keep) {
    for (const sound of [...this.bgmObjects]) {
      if (sound === keep) continue;
      const attached = !!sound.audio && !!sound.audio.getAttribute('src');
      if (!attached && !sound.playing) { this.bgmObjects.delete(sound); continue; }
      this.stopSound(sound);
    }
  }

  musicState() {
    return [...this.sounds].map(([handle, sound]) => ({
      handle, source: sound.source || '', playing: !!sound.playing,
      audible: !!sound.bgm && !!sound.playing && (!sound.audio || (!sound.audio.paused && !sound.audio.ended && sound.audio.readyState > 0)),
    })).filter(row => this.sounds.get(row.handle)?.bgm);
  }

  playSound(sound, mode, restart) {
    if (!sound) return -1;
    if (sound.bgm) {
      if (!this.music) return 0;
      this.soloMusic(sound);
      sound.audio.loop = !!(mode & 2);
      if (restart) sound.audio.currentTime = 0;
      sound.playing = true;
      if (this.silent) { if (restart) sound.seekTime = 0; sound.playing = true; return 0; }
      this.playMedia(sound);
      return 0;
    }
    if (this.silent) return 0;
    if (sound.node) this.stopSound(sound);
    if (restart) sound.offset = 0;
    const node = this.context.createBufferSource();
    node.buffer = sound.buffer;
    node.loop = !!(mode & 2);
    node.connect(sound.gain);
    sound.offset = (sound.offset || 0) % sound.buffer.duration;
    sound.started = this.context.currentTime;
    node.start(0, sound.offset);
    sound.node = node;
    sound.playing = true;
    node.onended = () => {
      if (sound.node === node) { sound.node = null; sound.playing = false; sound.offset = 0; }
      node.disconnect();
    };
    return 0;
  }

  playMedia(media) {
    if (this.silent || this.suspended || this.playbackPaused) return;
    const serial = media.playSerial = (media.playSerial || 0) + 1, element = media.audio || media.video;
    element.play().then(() => {
      if (media.audio && media.playSerial === serial && media.failure) {
        delete media.failure;
        this.emit('audio-health', this.audioHealth());
      }
    }).catch(error => {
      if (media.playSerial !== serial || !media.playing || this.silent || this.suspended || this.playbackPaused) return;
      if (media.audio) {
        media.failure = { state: error.name === 'NotAllowedError' ? 'blocked' : 'error', error: String(error) };
        this.emit('audio-health', this.audioHealth());
      } else if (error?.name !== 'AbortError' && error?.name !== 'NotAllowedError' && media.video?.getAttribute('src')) {
        this.emit('error', { error: '视频播放失败：' + error.message });
      }
    });
  }

  audioHealth() {
    const failure = this.music && ([...this.sounds.values()].find(sound => sound.bgm && sound.failure)?.failure || this.missingMusic?.values().next().value);
    return failure || { state: this.context.state };
  }

  call(api, a, t, bytes) {
    const g = h => this.graph(h), n = i => signed(a[i]);
    switch (api) {
    case 0x43da40: return this.input.padState();
    case 0x43c090: {
      const asset = this.asset(t[0]), handle = this.next++;
      if (asset.graph) {
        const graph = { ...asset.graph };
        this.graphs.set(handle, graph);
        this.registerGraphMeta(handle, graph);
      } else if (asset.file.endsWith('.webm')) {
        const video = document.createElement('video');
        video.src = asset.url;
        video.muted = true;
        video.playsInline = true;
        video.preload = 'auto';
        video.load();
        const texGraph = this.renderer.texture({ width: 1, height: 1, data: new Uint8Array([0, 0, 0, 255]) });
        const graph = { ...texGraph, handle, video, width: 0, height: 0, alpha: false, playing: false, seekTime: 0, uploadedTime: -1, hasDimensions: false, hasUploaded: false };
        this.graphs.set(handle, graph);
        this.videoGraphs.add(graph);
        this.registerGraphMeta(handle, graph);
        video.addEventListener('loadeddata', () => { if (this.graphs.has(handle)) this.syncVideoGraph(graph); });
        video.addEventListener('seeked', () => { if (this.graphs.has(handle)) this.syncVideoGraph(graph); });
        video.addEventListener('error', () => { if (video.getAttribute('src')) this.emit('error', { error: '视频资源解码失败：' + t[0] }); });
      } else {
        throw Error('图像格式无效：' + t[0]);
      }
      return handle;
    }
    case 0x43c2c0: {
      const asset = this.asset(t[0]);
      this.divHandles = [];
      for (let i = 0; i < a[0]; i++) {
        const h = this.next++;
        const x = (i % a[1]) * a[3], y = Math.floor(i / a[1]) * a[4], w = a[3], hpx = a[4];
        const graph = { ...asset.graph, x, y, w, h: hpx };
        this.graphs.set(h, graph);
        this.divHandles.push(h);
        this.registerGraphMeta(h, graph);
      }
      return 0;
    }
    case 0x403e20: {
      const graph = this.graphs.get(a[0]);
      if (graph) {
        this.videoGraphs.delete(graph);
        this.releaseGraph(graph);
        this.graphs.delete(a[0]);
      }
      this.core?._thkkd_remove_graph_meta(a[0]);
      return 0;
    }
    case 0x40a9a0: this.viewport = a.map(f); return 0;
    case 0x432800: { const h = this.next++; this.fonts.set(h, fontStyle(a)); return h; }
    case 0x432c20: return 0;
    case 0x4331b0: this.defaultSize = n(0); return 0;
    case 0x437bd0: case 0x437c20: {
      const font = (api === 0x437c20 && a[0] !== 0 ? this.fonts.get(a[0] | 0) : null) || this.fonts.get(0);
      const size = api === 0x437c20 && a[0] !== 0 ? font.size : this.defaultSize;
      return this.textRenderer.width(t[0], font, size);
    }
    case 0x4434d0: {
      const name = normalized(t[0]), bgm = name.startsWith('bgm/'), asset = this.assets.get(name);
      if (!asset) {
        if (!bgm) throw Error('缺少资源：' + t[0]);
        if (this.music) {
          this.missingMusic ??= new Map();
          this.missingMusic.set(name, { state: 'error', error: '缺少音乐资源：' + t[0] });
          this.emit('audio-health', this.audioHealth());
        }
        return -1;
      }
      this.missingMusic?.delete(name);
      const h = this.next++, sound = { buffer: asset.buffer, durationFrames: asset.durationFrames, bgm, playing: false, source: name, handle: h };
      sound.gain = this.context.createGain();
      sound.gain.connect(bgm ? this.bgmGain : this.sfxGain);
      if (bgm) this.bgmObjects.add(sound);
      if (bgm && this.music) {
        sound.audio = new Audio(asset.url);
        sound.audio.preload = 'auto';
        sound.audio.addEventListener('error', () => {
          if (sound.audio.getAttribute('src')) {
            sound.failure = { state: 'error', error: '音乐资源解码失败：' + t[0] };
            this.emit('audio-health', this.audioHealth());
          }
        });
        sound.media = this.context.createMediaElementSource(sound.audio);
        sound.media.connect(sound.gain);
      }
      this.sounds.set(h, sound);
      return h;
    }
    case 0x43e0d0: return 0;
    case 0x43e010: {
      const s = this.sounds.get(a[0]);
      if (s) {
        this.stopSound(s);
        s.media?.disconnect();
        s.gain.disconnect();
        if (s.audio) { s.audio.removeAttribute('src'); s.audio.load(); }
        this.sounds.delete(a[0]);
      }
      return 0;
    }
    case 0x43fd40: { const s = this.sounds.get(a[1]); if (s) s.gain.gain.value = Math.min(255, a[0]) / 255; return 0; }
    case 0x440240: { const s = this.sounds.get(a[0]); if (s) this.stopSound(s); return 0; }
    case 0x441b20: { const s = this.sounds.get(a[0]); return s?.audio ? +(this.silent ? s.playing : !s.audio.paused && !s.audio.ended) : +!!s?.playing; }
    case 0x4425f0: return this.playSound(this.sounds.get(a[0]), a[1], a[2]);
    case 0x406770: { const graph = g(a[0]); if (graph?.video) { graph.seekTime = a[1] / 1000; if (!this.silent) graph.video.currentTime = graph.seekTime; } return 0; }
    case 0x406690: { const graph = g(a[0]), v = graph?.video; if (v) { v.loop = !!(a[1] & 2); graph.playing = true; this.playMedia(graph); } return 0; }
    case 0x406700: { const graph = g(a[0]); if (graph?.video) { graph.playSerial = (graph.playSerial || 0) + 1; graph.playing = false; graph.video.pause(); } return 0; }
    case 0x4067e0: { const graph = g(a[0]), v = graph?.video; return +(!!v && (this.silent ? graph.playing : !v.paused && !v.ended)); }
    case 0x466760: this.seed ^= this.seed << 13; this.seed ^= this.seed >>> 17; this.seed ^= this.seed << 5; return (this.seed >>> 0) % (a[0] + 1);
    case 0x443d80: case 0x40db50: case 0x41f450: case 0x42e940: case 0x4463a0: case 0x446510: case 0x4494c0: case 0x444500: case 0x444530: case 0x444540: return 0;
    default: throw Error('未实现的浏览器平台调用：0x' + api.toString(16));
    }
  }

  async suspend() {
    this.suspended = true;
    this.mediaEpoch = (this.mediaEpoch || 0) + 1;
    this.pausedAudio = [];
    for (const sound of this.sounds.values()) if (sound.audio) { sound.playSerial = (sound.playSerial || 0) + 1; sound.audio.pause(); }
    for (const graph of this.graphs.values()) if (graph.video) { graph.playSerial = (graph.playSerial || 0) + 1; graph.video.pause(); }
    if (this.context.state !== 'closed') await this.context.suspend();
  }

  async resume() {
    this.suspended = false;
    const epoch = this.mediaEpoch = (this.mediaEpoch || 0) + 1;
    if (this.context.state === 'closed') return;
    await this.context.resume();
    if (epoch !== this.mediaEpoch || this.suspended) return;
    for (const sound of this.sounds.values()) if (sound.audio && sound.playing) this.playMedia(sound);
    for (const graph of this.graphs.values()) if (graph.video && graph.playing) this.playMedia(graph);
    this.pausedAudio = [];
  }

  setSeeking(value) {
    if (this.silent === value) return;
    this.silent = value;
    for (const sound of this.sounds.values()) {
      if (sound.bgm && sound.audio) {
        if (value) { sound.playSerial = (sound.playSerial || 0) + 1; sound.seekTime = sound.audio.currentTime; if (!sound.audio.paused) { sound.playing = true; sound.audio.pause(); } }
        else if (sound.playing) { const seek = () => { sound.audio.currentTime = sound.seekTime || 0; this.playMedia(sound); }; if (sound.audio.readyState) seek(); else sound.audio.addEventListener('loadedmetadata', seek, { once: true }); }
      } else if (sound.node && !sound.node.loop) this.stopSound(sound);
    }
    for (const graph of this.graphs.values()) if (graph.video) {
      if (value) { graph.playSerial = (graph.playSerial || 0) + 1; graph.seekTime = graph.video.currentTime; if (!graph.video.paused) { graph.playing = true; graph.video.pause(); } }
      else { const seek = () => { graph.video.currentTime = graph.seekTime || 0; if (graph.playing) this.playMedia(graph); }; if (graph.video.readyState) seek(); else graph.video.addEventListener('loadedmetadata', seek, { once: true }); }
    }
  }

  seekAudioTick() {
    if (!this.silent) return;
    for (const sound of this.sounds.values()) if (sound.bgm && sound.playing && sound.audio) { sound.seekTime = (sound.seekTime || 0) + 1 / 60; if (Number.isFinite(sound.audio.duration) && sound.seekTime >= sound.audio.duration) { if (sound.audio.loop) sound.seekTime %= sound.audio.duration; else sound.playing = false; } }
    for (const graph of this.graphs.values()) if (graph.video && graph.playing) { graph.seekTime = (graph.seekTime || 0) + 1 / 60; if (Number.isFinite(graph.video.duration) && graph.seekTime >= graph.video.duration) { if (graph.video.loop) graph.seekTime %= graph.video.duration; else graph.playing = false; } }
  }

  releaseGraph(graph) {
    if (!graph?.video) return;
    graph.playSerial = (graph.playSerial || 0) + 1;
    graph.playing = false;
    graph.video.pause();
    graph.video.removeAttribute('src');
    graph.video.load();
    this.renderer.releaseTexture(graph);
  }

  resetGame() {
    for (const s of this.bgmObjects) this.stopSound(s);
    this.bgmObjects.clear();
    for (const s of this.sounds.values()) {
      this.stopSound(s);
      s.media?.disconnect();
      s.gain.disconnect();
      if (s.audio) { s.audio.removeAttribute('src'); s.audio.load(); }
    }
    this.sounds.clear();
    this.missingMusic?.clear();
    for (const graph of this.graphs.values()) this.releaseGraph(graph);
    this.graphs.clear();
    this.videoGraphs.clear();
    this.core?._thkkd_clear_graphs?.();
    this.syncMpAssets();
    this.renderer.clear();
    this.viewport = null;
    this.fonts = new Map([
      [0, defaultFont()],
      [-1, { size: 12, weight: 400, edge: 1, antialias: true, italic: false }],
      [-2, { size: 14, weight: 400, edge: 0, antialias: false, italic: false }],
      [-3, { size: 18, weight: 400, edge: 0, antialias: false, italic: false }],
    ]);
    this.defaultSize = 16;
    this.pausedAudio = [];
    if (this.fpsLabel) this.fpsLabel.hidden = true;
  }

  async destroy() {
    this.resetGame();
    removeEventListener('resize', this.fitFPS);
    if (this.fpsLabel) this.fpsLabel.hidden = true;
    await this.context.close();
    this.textRenderer.destroy();
    this.renderer.destroy();
    for (const url of this.urls) URL.revokeObjectURL(url);
    this.urls = [];
  }
}
