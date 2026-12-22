class OpnaProcessor extends AudioWorkletProcessor {
    constructor({ processorOptions }) {
        super();
        const { exports: api } = new WebAssembly.Instance(processorOptions.module, {
            wasi_snapshot_preview1: { proc_exit(code) { throw Error('OPNA terminated: ' + code); } }
        });
        api._initialize();
        this.api = api;
        const input = new Uint8Array(api.memory.buffer, api.opna_init(sampleRate), 65536);
        // Fixed WASM memory lets the worklet reuse both views for its lifetime.
        this.samples = new Int16Array(api.memory.buffer, api.opna_render(0), 256);
        this.bar = -1;
        this.generation = 0;
        this.port.onmessage = ({ data }) => {
            if (data.bytes) {
                input.set(data.bytes);
                if (!api.opna_load(Number(data.bank), data.bytes.length)) {
                    this.port.postMessage({ error: data.bank === 2 ? 'MIKO.EFS rejected' : data.bank ? 'MIKO.EFC rejected' : 'PMD song rejected' });
                }
            } else {
                api.opna_command(data.command, data.value);
            }
            if (this.generation !== data.generation) {
                this.generation = data.generation;
                this.bar = -2;
            }
        };
        this.port.postMessage({ ready: true });
    }

    process(inputs, outputs) {
        const left = outputs[0][0], right = outputs[0][1];
        for (let offset = 0; offset < left.length; offset += 128) {
            const frames = Math.min(128, left.length - offset);
            this.api.opna_render(frames);
            for (let i = 0; i < frames; i++) {
                left[offset + i] = this.samples[2 * i] / 32768;
                right[offset + i] = this.samples[2 * i + 1] / 32768;
            }
        }
        const bar = this.api.opna_measure();
        if (bar !== this.bar) {
            this.bar = bar;
            this.port.postMessage({ bar, generation: this.generation });
        }
        return true;
    }
}
registerProcessor('th04-opna', OpnaProcessor);
