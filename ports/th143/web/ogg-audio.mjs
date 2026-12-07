// Decode off the JS simulation clock, schedule playback on Web Audio's own
// clock, and retain the exact native PCM loop positions after Ogg conversion.
import {OggStream} from './ogg-stream.mjs';
export class OriginalAudio {
  constructor(onError) {
    Object.assign(this, {onError, context: null, source: null, current: -1, requested: -1, serial: -1, generation: 0, ownerStopped: false, music: [], mode: 'none', volume: 1, decodeMode: 'stream'});
    this.urls = new Map(); this.cache = new Map(); this.inFlight = new Map();
  }
  prepare() {
    if (!this.context) {this.context = new AudioContext({latencyHint: 'playback'}); this.gain = this.context.createGain(); this.gain.connect(this.context.destination);}
    return this.context;
  }
  async unlock() {try {this.prepare(); await this.context.resume(); if (this.mode !== 'none' && !this.ownerStopped && this.requested < 0 && this.music.length) void this.play(0);} catch (e) {this.onError(e);}}
  configure({music = this.mode, options = {}} = {}) {this.mode = music; this.decodeMode = options.oggDecodeMode || this.decodeMode; if (music === 'none') this.stop();}
  install(path, url) {this.urls.set(path.split('/').at(-1), url); const index = this.music.findIndex(t => t.file.replace(/\.(?:wav|ogg)$/i, '') + '.ogg' === path.split('/').at(-1)); if (index >= 0 && index === this.requested && (!this.source || this.current !== index)) void this.play(index);}
  async buffer(index) {
    if (this.cache.has(index)) return this.cache.get(index);
    if (this.inFlight.has(index)) return this.inFlight.get(index);
    const name = this.music[index]?.file?.replace(/\.(?:wav|ogg)$/i, '') + '.ogg', url = this.urls.get(name);
    if (!url) return null;
    const pending = (async () => {
      const response = await fetch(url); if (!response.ok) throw Error(`Music HTTP ${response.status}: ${name}`);
      const buffer = await this.prepare().decodeAudioData(await response.arrayBuffer()); this.cache.set(index, buffer);
      return buffer;
    })();
    this.inFlight.set(index, pending); try {return await pending;} finally {this.inFlight.delete(index);}
  }
  async play(index, {restart = true} = {}) {
    if (this.mode === 'none') return;
    // Stage retries and next scenes share the current song, including a
    // pending decode. Music Room selections can still explicitly restart it.
    if (!restart && index === this.requested) return;
    const track = this.music[index]?.audio; if (!track) return;
    this.prepare(); const generation = ++this.generation; this.requested = index;
    try {
      if(this.decodeMode!=='full'){
        const name=this.music[index].file.replace(/\.(?:wav|ogg)$/i,'')+'.ogg',url=this.urls.get(name);if(!url)return;
        const stream=new OggStream(this.context,this.gain,this.onError);
        try{await stream.start(url,track);}catch(e){stream.stop();throw e;}
        if(generation!==this.generation){stream.stop();return;}
        const old=this.source;this.source=stream;this.current=index;old?.stop(stream.startTime);return;
      }
      const buffer = await this.buffer(index); if (!buffer || generation !== this.generation) return;
      const source = this.context.createBufferSource(); source.buffer = buffer; source.loop = true;
      source.loopStart = track.loopStart / track.sampleRate; source.loopEnd = track.loopEnd / track.sampleRate; source.connect(this.gain);
      const when = this.context.currentTime + .025; source.start(when);
      if (this.source) {const old = this.source; old.stop(when); old.onended = () => old.disconnect();}
      this.source = source; this.current = index;
    } catch (e) {if (generation === this.generation) {this.requested = -1; this.onError(e);}}
  }
  health(){return this.source?.health?.()||{queuedMs:0,minQueuedMs:0,underruns:0};}
  update(state) {
    const changed = state[14] !== this.serial;
    if (changed) this.ownerStopped = state[13] < 0;
    const gain=state[8]/100*this.volume;
    if(this.context&&gain!==this.appliedGain){this.gain.gain.setTargetAtTime(gain,this.context.currentTime,.01);this.appliedGain=gain;}
    if (changed) {this.serial = state[14]; if (this.serial > 0) {if (this.ownerStopped) this.stop(); else void this.play(state[13], {restart: state[0] !== 11});}}
    if (state[0] === 10) {this.ownerStopped = true; this.stop();}
  }
  stop() {++this.generation; this.source?.stop(); this.source?.disconnect(); this.source = null; this.current = this.requested = -1;}
}
