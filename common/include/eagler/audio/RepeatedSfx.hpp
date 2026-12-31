#pragma once
#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>

// Opt in after uploading effects. Reuse a sample source for rapid one-shots,
// leaving mixing, pan, suspension and the playback cursor with WebSfx.
EM_JS(void, eagler_prepare_repeated_sfx, (), {
    // BEGIN_REPEATED_SFX_JS
    const pool = Module['eaglerSfxOutput'];
    if (!pool || pool.preparing || !pool.context.audioWorklet || typeof AudioWorkletNode === 'undefined') return;
    pool.preparing = true;
    const ctx = pool.context;
    function register() {
        class Sample extends AudioWorkletProcessor {
            constructor({processorOptions}) {
                super();
                const {left,right,rate} = processorOptions;
                this.left = left;this.right = right;this.step = rate / sampleRate;
                this.id = 0;this.position = 0;
                this.port.onmessage = ({data}) => { this.id = data;this.position = 0; };
            }
            process(_,outputs) {
                // A positive id restarts the clip, 0 stops, -1 disposes the voice.
                if (this.id <= 0) return this.id === 0;
                const left = outputs[0][0], right = outputs[0][1], a = this.left, b = this.right;
                let p = this.position;
                for (let i = 0; i < left.length && p < a.length; ++i, p += this.step) {
                    // At the very end, extrapolate from the last two samples like the native source.
                    const j = Math.min(p | 0, a.length - 2), k = j + 1, t = p - j;
                    left[i] = a[j] + (a[k] - a[j]) * t;
                    right[i] = b[j] + (b[k] - b[j]) * t;
                }
                this.position = p;
                if (p >= a.length) { this.port.postMessage(this.id);this.id = 0; }
                return true;
            }
        }
        // The launcher's AudioContext can survive a game reload.
        try { registerProcessor('eagler-repeated-sfx-v1',Sample); }
        catch (e) { if (e.name !== 'NotSupportedError') throw e; }
    }
    // Only short sounds retriggered at least eight times in a burst warrant a persistent source.
    function repeatSource(v) {
        if (v.repeated) return v.repeated;
        if (v.failed || v.buffer.length < 2 || v.buffer.duration > 2) return null;
        const now = ctx.currentTime;
        v.burst = now - v.lastStart < 0.25 ? v.burst + 1 : 1;
        v.lastStart = now;
        if (v.burst < 8) return null;
        const buffer = v.buffer;
        try {
            const node = new AudioWorkletNode(ctx,'eagler-repeated-sfx-v1',{
                numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2],
                processorOptions:{left:buffer.getChannelData(0),right:buffer.getChannelData(1),rate:buffer.sampleRate}
            });
            v.sequence = 0;
            node.port.onmessage = ({data}) => { if (v.sequence === data) pool.ended(v,node); };
            node.onprocessorerror = () => {
                if (v.repeated !== node) return;
                v.failed = true;
                const active = v.node === node;
                if (active) pool.stop(v);
                node.port.close();v.repeated = null;
                if (active) pool.start(v);
            };
            return v.repeated = node;
        } catch (_) { v.failed = true;return null; }
    }
    // Secure contexts with a restrictive CSP may disallow worklet modules.
    // The regular AudioBufferSource path stays active until registration succeeds.
    async function prepare() {
        let url;
        try {
            const code = '(' + register.toString() + ')()';
            url = URL.createObjectURL(new Blob([code], {type:'text/javascript'}));
            await ctx.audioWorklet.addModule(url);
            pool.repeatSource = repeatSource;
        } catch (_) {
            // Use the regular source if registration fails.
        } finally { if (url) URL.revokeObjectURL(url); }
    }
    prepare();
    // END_REPEATED_SFX_JS
});
#endif

namespace eagler::audio::web_sfx {
inline void prepare_repeats() {
#ifdef __EMSCRIPTEN__
    eagler_prepare_repeated_sfx();
#endif
}
}
