import assert from 'node:assert/strict';
import test from 'node:test';
import {GameSoundQueue} from '../site/runtime/sound.mjs';

function audioFixture(){
  const nodes=[];
  const make=kind=>{const item={kind,connect(){},disconnect(){this.disconnected=true;},start(){this.started=true;},stop(){this.stopped=true;},gain:{value:0}};nodes.push(item);return item;};
  return{nodes,context:{createBufferSource:()=>make('source'),createGain:()=>make('gain'),createChannelMerger:()=>make('merger'),createChannelSplitter:()=>make('splitter')}};
}
test('game sound requests play after frame flush with native volume and bounded panning',()=>{
  const {nodes,context}=audioFixture(),queue=new GameSoundQueue(context,{});
  queue.buffers.set(44,{buffer:{numberOfChannels:1},volumeRaw:-2000});
  assert.equal(queue.play(44,96),true);assert.equal(nodes.length,0,'enqueue must not present before the frame drain');
  assert.equal(queue.flush(),1);
  const channel=queue.channels.get(44);assert.equal(channel.source.started,true);assert.equal(channel.gain.gain.value,.1);
  assert.equal(channel.pan.left.gain.value,Math.pow(10,-.25));assert.equal(channel.pan.right.gain.value,1);
  assert.throws(()=>queue.play(999,0));assert.throws(()=>queue.play(44,NaN));
  queue.dispose();assert.throws(()=>queue.play(44,0));queue.dispose();
});
test('the battle volume applies the original curve to each sound and live volume changes', () => {
  const {context} = audioFixture();
  const master = {gain:{value:.5}};
  const queue = new GameSoundQueue(context,master,{originalVolume:true});
  queue.buffers.set(0,{buffer:{numberOfChannels:1},volumeRaw:-1900});
  queue.buffers.set(34,{buffer:{numberOfChannels:1},volumeRaw:-300});
  queue.play(0,0);
  queue.play(34,0);
  assert.equal(queue.flush(),2);
  const mixedGain = id => queue.channels.get(id).gain.gain.value * master.gain.value;
  assert.equal(mixedGain(0),10 ** (-2288/2000));
  assert.equal(mixedGain(34),10 ** (-888/2000));

  master.gain.value=1;
  queue.syncOutputVolume();
  assert.equal(mixedGain(0),10 ** (-1900/2000));
  assert.equal(mixedGain(34),10 ** (-300/2000));
  master.gain.value=0;
  queue.syncOutputVolume();
  assert.equal(mixedGain(34),0);
  assert.equal(queue.channels.get(34).gain.gain.value,0);
});
test('native charge sound stop and pan update target the active sound ID',()=>{
  const {context}=audioFixture(),queue=new GameSoundQueue(context,{});
  queue.buffers.set(31,{buffer:{numberOfChannels:1},volumeRaw:0,loop:true});
  queue.buffers.set(32,{buffer:{numberOfChannels:1},volumeRaw:0});
  assert.equal(queue.play(31,0),true);assert.equal(queue.play(32,0),true);assert.equal(queue.flush(),2);
  const first=queue.channels.get(31),second=queue.channels.get(32),firstSource=first.source,secondSource=second.source;
  assert.equal(queue.position(31,-96),true);assert.equal(first.pan.left.gain.value,1);assert.equal(first.pan.right.gain.value,Math.pow(10,-.25));
  assert.equal(second.pan.left.gain.value,1);assert.equal(second.pan.right.gain.value,1);assert.equal(first.source,firstSource);
  assert.equal(queue.stop(31),true);assert.equal(firstSource.stopped,true);assert.equal(secondSource.stopped,undefined);
  assert.equal(queue.stop(31),false);assert.equal(queue.position(31,20),false);
  assert.throws(()=>queue.position(31,NaN));assert.throws(()=>queue.stop(999));
  queue.dispose();assert.equal(secondSource.stopped,true);assert.throws(()=>queue.position(31,0));
});

for (const [sourceRate, outputRate] of [[22050, 44100], [22050, 48000], [44100, 48000]]) {
  test(`${sourceRate} Hz sound uses a cached output-rate buffer with the neighbouring samples`, () => {
    const {context} = audioFixture();
    context.sampleRate = outputRate;
    const queue = new GameSoundQueue(context, {});
    const samples = new Float32Array(sourceRate === 22050 ? 80 : 6);
    samples[2] = 1;
    const original = {numberOfChannels: 1, sampleRate: sourceRate, length: samples.length, getChannelData: () => samples};
    context.createBuffer = (numberOfChannels, length, sampleRate) => {
      const output = new Float32Array(length);
      return {numberOfChannels, length, sampleRate, getChannelData: () => output};
    };
    queue.buffers.set(7, {buffer: original, volumeRaw: -500});
    queue.play(7, 0);
    queue.flush();
    const output = queue.channels.get(7).source.buffer;
    assert.equal(output.sampleRate, outputRate);
    assert.equal(output.length, Math.round(samples.length * outputRate / sourceRate));
    assert.ok(output.getChannelData(0)[1] < 0);
    assert.ok(output.getChannelData(0)[Math.floor(2 * outputRate / sourceRate)] > 0.5);
    if (sourceRate === 22050 && outputRate === 44100) {
      // Pulse captured from the original 22.05 kHz DirectSound buffer at 44.1 kHz.
      const response = [-.20723226, .03343679, .63494771, .96633743, .63494771, .03343679, -.20723226];
      for (const [index, sample] of response.entries()) {
        assert.ok(Math.abs(output.getChannelData(0)[index + 1] - sample) < .00001,
          `Original response differs at offset ${index - 3}`);
      }
      assert.ok(output.getChannelData(0).every(Number.isFinite));
      assert.ok(Math.abs(output.getChannelData(0)[64] - 4.1e-7) < 1e-7);
    }
    if (sourceRate === 22050 && outputRate === 48000) {
      const response = [-.204082705, -.04110752, .485408469, .927495089, .840362, .314146191, -.135617563];
      for (const [index, sample] of response.entries()) {
        assert.ok(Math.abs(output.getChannelData(0)[index + 1] - sample) < .00001);
      }
      assert.ok(output.getChannelData(0).every(Number.isFinite));
    }
    assert.ok(original.getChannelData(0).every((value, index) => value === Number(index === 2)));
    queue.play(7, 0);
    queue.flush();
    assert.equal(queue.channels.get(7).source.buffer, output);
    queue.dispose();
  });
}

test('game sound load preserves the original PCM rate and interleaved samples', async () => {
  const wave = (rate, channels, bits, samples) => {
    const alignment = channels * bits / 8;
    const bytes = Buffer.alloc(44 + samples.length * bits / 8);
    bytes.write('RIFF', 0);
    bytes.writeUInt32LE(bytes.length - 8, 4);
    bytes.write('WAVEfmt ', 8);
    bytes.writeUInt32LE(16, 16);
    bytes.writeUInt16LE(1, 20);
    bytes.writeUInt16LE(channels, 22);
    bytes.writeUInt32LE(rate, 24);
    bytes.writeUInt32LE(rate * alignment, 28);
    bytes.writeUInt16LE(alignment, 32);
    bytes.writeUInt16LE(bits, 34);
    bytes.write('data', 36);
    bytes.writeUInt32LE(bytes.length - 44, 40);
    samples.forEach((sample, index) => bits === 8
      ? bytes.writeUInt8(sample, 44 + index)
      : bytes.writeInt16LE(sample, 44 + 2 * index));
    return bytes;
  };
  const responses = [
    wave(22050, 1, 8, [0,128,192,255]),
    wave(44100, 2, 16, [-32768,0,16384,-16384]),
  ];
  const context = {
    sampleRate: 48000,
    decodeAudioData: async () => {
      throw new Error('decodeAudioData resamples to the output context rate');
    },
    createBuffer(numberOfChannels, length, sampleRate) {
      const samples = Array.from({length: numberOfChannels}, () => new Float32Array(length));
      return {numberOfChannels, length, sampleRate, getChannelData: index => samples[index]};
    },
  };
  const fetch = globalThis.fetch;
  const queue = new GameSoundQueue(context, {});
  try {
    globalThis.fetch = async () => new Response(responses.shift());
    await queue.load({sounds: {
      1: {name:'se_plst00.wav',volumeRaw:0},
      2: {name:'se_enep00.wav',volumeRaw:0},
    }}, '', (_, path) => path);
    const first = queue.buffers.get(1).buffer, second = queue.buffers.get(2).buffer;
    assert.equal(first.sampleRate, 22050);
    assert.deepEqual([...first.getChannelData(0)], [-1,0,0.5,127/128]);
    assert.equal(second.sampleRate, 44100);
    assert.deepEqual([...second.getChannelData(0)], [-1,0.5]);
    assert.deepEqual([...second.getChannelData(1)], [0,-0.5]);
  } finally {
    globalThis.fetch = fetch;
    queue.dispose();
  }
});
