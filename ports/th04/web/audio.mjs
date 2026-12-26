// The game sends commands and small decoded DAT members, never queued PCM.
// Compile on the main thread and clone the Module to avoid worklet compilation.
let albumCheck;
export function hasAkyu() {
    return albumCheck ??= fetch(new URL('./akyu/01.opus',import.meta.url),{method:'HEAD'})
        .then(response => response.ok && !response.headers.get('content-type')?.includes('text/html'))
        .catch(() => false);
}
async function localTrack(id,signal) {
    const response=await fetch(new URL('./akyu/'+id+'.opus',import.meta.url),{signal});
    if (!response.ok) throw Error(id+' unavailable');
    return response.arrayBuffer();
}
export async function createAudio({separateEffects=false,readTrack=localTrack}={}) {
    const context = new AudioContext({ latencyHint: 'interactive' });
    try {
        const [module,akyuAvailable] = await Promise.all([
            fetch(new URL('./th04-opna.wasm', import.meta.url)).then(async response => {
                if (!response.ok) throw Error('OPNA download failed: ' + response.status);
                return WebAssembly.compile(await response.arrayBuffer());
            }),
            readTrack===localTrack ? hasAkyu() : !!readTrack, context.resume(),
            context.audioWorklet.addModule(new URL('./opna-worklet.mjs', import.meta.url))
        ]);
        const processor = () => new AudioWorkletNode(context, 'th04-opna', {
            numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2],
            processorOptions: { module }
        });
        // EFC normally borrows an FM voice. Rooms need a separate chip so
        // playing or muting effects never changes the PMD voice registers.
        const node = processor(), effects = separateEffects ? processor() : node;
        const analyser = context.createAnalyser();
        analyser.connect(context.destination);
        const musicOut = separateEffects ? context.createGain() : analyser;
        const effectsOut = separateEffects ? context.createGain() : analyser;
        if (separateEffects) {
            musicOut.connect(analyser);
            effectsOut.connect(analyser);
        }
        let bar = -1, generation = 0;
        const connect = (chip,output) => new Promise((resolve, reject) => {
            chip.onprocessorerror = () => {
                if (chip === node) bar = -1;
                const error = Error('TH04 OPNA processor stopped');
                console.error(error);
                reject(error);
            };
            chip.port.onmessage = ({ data }) => {
                if (data.ready) resolve();
                else if (data.error) console.error(data.error);
                else if (chip === node && data.generation === generation) bar = data.bar;
            };
            chip.connect(output);
        });
        await Promise.all([connect(node,musicOut), separateEffects && connect(effects,effectsOut)]);
        function transfer(bytes, bank) {
            if (!bank) { generation++; bar = 0; }
            (bank ? effects : node).port.postMessage({ bytes, bank, generation }, [bytes.buffer]);
        }
        // Keep PMD running silently for staff-roll measure cues and the separate SE voices.
        const gain = context.createGain();
        gain.connect(musicOut);
        let musicGain=1, effectsGain=1, effectVolume=1;
        let album=0, recording=null, request=null, playing=false, volume=1;
        let decoded=null, offset=0, started=0;
        function pauseRecording() {
            if (!recording) return;
            offset=(offset+context.currentTime-started)%decoded.duration;
            recording.stop();
            recording.disconnect();
            recording=null;
        }
        function startRecording() {
            if (!playing || !decoded || recording) return;
            recording=context.createBufferSource();
            recording.buffer=decoded;
            recording.loop=true;
            recording.connect(gain);
            started=context.currentTime;
            recording.start(0,offset);
        }
        function stopRecording() {
            request?.abort();
            request=null;
            pauseRecording();
            decoded=null;
            offset=0;
        }
        function setGain() {
            gain.gain.cancelScheduledValues(context.currentTime);
            gain.gain.setValueAtTime(playing ? volume*musicGain*.7 : 0,context.currentTime);
            node.port.postMessage({command:5,value:album ? 0 : volume*musicGain,generation});
        }
        async function loadRecording(number) {
            const job = request = new AbortController();
            try {
                const data=await readTrack(String(number).padStart(2,'0'),job.signal);
                const buffer=await context.decodeAudioData(data);
                if (request!==job) return;
                decoded=buffer;
                startRecording();
            } catch(error) {
                if (request!==job) return;
                console.warn('Akyu playback failed, using FM86',error);
                album=0;
                setGain();
            }
        }
        return {
            context, analyser, akyuAvailable,
            setAudioLevels(music,effects) {
                if (separateEffects) {
                    musicOut.gain.value=music;
                    effectsOut.gain.value=effects;
                    return;
                }
                musicGain=music; effectsGain=effects;
                setGain();
                node.port.postMessage({command:8,value:effectVolume*effectsGain,generation});
            },
            get albumTrack(){return recording ? album : 0;},
            bank(bytes, kind = 1) { transfer(bytes, kind); },
            song(bytes,number=0,level=1) {
                stopRecording();
                album=number;
                volume=level;
                playing=false;
                transfer(bytes, false);
                setGain();
                if (album) loadRecording(album);
            },
            select(name, title) { this.track = { name, title }; },
            measure() { return context.state === 'running' ? bar : -1; },
            action(command, value = 0) {
                if (command === 0) { generation++; bar = -1; stopRecording(); album=0; playing=false; }
                if (command === 8) { effectVolume=value; value*=effectsGain; }
                if (command === 5) { volume=value; setGain(); return; }
                if (command===1 || command===2 || command===3) {
                    playing=command!==2;
                    if(album) {
                        setGain();
                        if (playing) startRecording();
                        else pauseRecording();
                    }
                }
                if (command===6 && album && value>0) {
                    gain.gain.cancelAndHoldAtTime(context.currentTime);
                    gain.gain.linearRampToValueAtTime(0,context.currentTime+4.7/value);
                }
                const chip = command===7 || command===8 || command===9 ? effects : node;
                chip.port.postMessage({ command, value, generation });
            },
            sound(id, beep = false) { this.action(beep ? 9 : 7, id); },
            focus(active) {
                if (context.state !== 'closed') return active ? context.resume() : context.suspend();
            },
            close() {
                stopRecording();
                node.port.close();
                node.disconnect();
                if (separateEffects) {
                    effects.port.close();
                    effects.disconnect();
                    musicOut.disconnect();
                    effectsOut.disconnect();
                }
                analyser.disconnect();
                return context.close();
            }
        };
    } catch (error) {
        await context.close();
        throw error;
    }
}
