import assert from 'node:assert/strict';
function decodedWave(arrayBuffer) {
  const b = Buffer.from(arrayBuffer);
  assert.equal(b.toString('ascii', 0, 4), 'RIFF');
  assert.equal(b.toString('ascii', 8, 12), 'WAVE');
  let channels, rate, block, dataBytes;
  for (let cursor = 12; cursor + 8 <= b.length; ) {
    const id = b.toString('ascii', cursor, cursor + 4),
      n = b.readUInt32LE(cursor + 4),
      start = cursor + 8;
    assert(start + n <= b.length);
    if (id === 'fmt ') {
      channels = b.readUInt16LE(start + 2);
      rate = b.readUInt32LE(start + 4);
      block = b.readUInt16LE(start + 12);
    }
    if (id === 'data') dataBytes = n;
    cursor = start + n + (n & 1);
  }
  assert(channels && rate && block && dataBytes >= 0);
  return {
    numberOfChannels: channels,
    sampleRate: rate,
    length: dataBytes / block,
    duration: dataBytes / block / rate,
    getChannelData() {
      throw Error('Synthetic decoder has no PCM samples');
    },
  };
}

export function webAudio(events) {
  const param = () => ({
    value: 1,
    cancelScheduledValues(time) {
      events.push(['cancel', time]);
    },
    setValueAtTime(value, time) {
      this.value = value;
      events.push(['gain', value, time]);
    },
    exponentialRampToValueAtTime(value, time) {
      events.push(['ramp', value, time]);
    },
  });
  const node = () => ({gain: param(), connect() {}, disconnect() {}});
  return {
    state: 'running',
    async resume() {
      this.state = 'running';
    },
    async suspend() {
      this.state = 'suspended';
    },
    async close() {
      this.state = 'closed';
    },
    async decodeAudioData(b) {
      return decodedWave(b);
    },
    currentTime: 10,
    sampleRate: 44100,
    createGain: node,
    createChannelMerger: node,
    createChannelSplitter: node,
    createBufferSource() {
      return {
        connect() {},
        disconnect() {},
        start() {
          events.push('source-start');
        },
        stop(time) {
          events.push(['source-stop', time ?? null]);
        },
      };
    },
    createBuffer(channels, frames, rate) {
      return {
        numberOfChannels: channels,
        length: frames,
        sampleRate: rate,
        duration: frames / rate,
        getChannelData: () => new Float32Array(frames),
      };
    },
  };
}
// Explicit synthetic IDB transaction/readback scheduling. Never actual browser persistence.
export class ReceiptsDatabase {
  constructor(events) {
    this.events = events;
    this.name = 'synthetic-owned-ending-receipts';
    this.rows = new Map();
    this.writes = 0;
    this.holdReads = false;
    this.held = [];
    this.strict = true;
    this.mutate = null;
    this.closed = false;
  }
  close() {
    this.closed = true;
  }
  release() {
    this.holdReads = false;
    for (const resume of this.held.splice(0)) setImmediate(resume);
  }
  transaction(name, mode, options) {
    if (this.closed) throw new DOMException('The receipt database is closing', 'InvalidStateError');
    assert.equal(name, 'receipts');
    const database = this,
      write = mode === 'readwrite';
    if (write) assert.equal(options.durability, 'strict');
    const snapshot = new Map([...this.rows].map(([k, v]) => [k, structuredClone(v)]));
    let pending = 0,
      aborted = false,
      queued = false;
    const tx = {
      durability: write ? (database.strict ? 'strict' : 'relaxed') : 'default',
      error: null,
      abort() {
        aborted = true;
        this.error = Error('synthetic transaction abort');
        setImmediate(() => this.onabort?.());
      },
      objectStore(store) {
        assert.equal(store, 'receipts');
        return {
          add(value) {
            assert(write && !aborted);
            assert(!snapshot.has(value.key));
            snapshot.set(value.key, structuredClone(value));
            ++database.writes;
            ++pending;
            setImmediate(() => {
              --pending;
              complete();
            });
          },
          get(key) {
            const req = {result: undefined};
            ++pending;
            const run = () => {
              if (aborted) return;
              req.result = structuredClone(snapshot.get(key));
              if (database.mutate && req.result) {
                database.mutate(req.result);
                database.mutate = null;
              }
              database.events.push('strict-readback');
              req.onsuccess?.();
              --pending;
              complete();
            };
            setImmediate(() => {
              if (database.holdReads) database.held.push(run);
              else run();
            });
            return req;
          },
        };
      },
    };
    function complete() {
      if (pending || aborted || queued) return;
      queued = true;
      setImmediate(() => {
        queued = false;
        if (pending || aborted) return;
        if (write) database.rows = snapshot;
        tx.oncomplete?.();
      });
    }
    return tx;
  }
}
export async function until(predicate) {
  for (let i = 0; i < 500; ++i) {
    if (predicate()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw Error('synthetic consumer did not reach its expected scheduling boundary');
}
