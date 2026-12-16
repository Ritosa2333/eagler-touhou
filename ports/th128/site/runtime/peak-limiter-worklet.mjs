class PeakLimiter extends AudioWorkletProcessor {
  constructor() {
    super();
    this.lookahead = Math.round(sampleRate * .00125);
    this.hold = Math.round(sampleRate * .015);
    this.release = 1 - Math.exp(-1 / (sampleRate * .15));
    this.left = new Float32Array(this.lookahead + 1);
    this.right = new Float32Array(this.lookahead + 1);
    this.peaks = new Float32Array(this.lookahead + this.hold + 2);
    this.offsets = new Float64Array(this.peaks.length);
    this.head = 0;
    this.tail = 0;
    this.frame = 0;
    this.gain = 1;
  }

  process([input], [output]) {
    const [left, right = left] = input;
    const [outLeft, outRight] = output;
    const {lookahead, hold, peaks, offsets} = this;
    const queueSize = peaks.length;
    const delaySize = this.left.length;
    let {frame, head, tail, gain} = this;

    for (let i = 0; i < outLeft.length; i++, frame++) {
      const l = left?.[i] ?? 0;
      const r = right?.[i] ?? 0;
      const peak = Math.max(Math.abs(l), Math.abs(r));
      while (head !== tail && offsets[head] < frame - lookahead - hold) head = (head + 1) % queueSize;
      while (head !== tail) {
        const last = (tail + queueSize - 1) % queueSize;
        if (peaks[last] > peak) break;
        tail = last;
      }
      peaks[tail] = peak;
      offsets[tail] = frame;
      tail = (tail + 1) % queueSize;

      // Attenuate both channels together before the browser output clips.
      gain = Math.min(gain + (1 - gain) * this.release, peaks[head] > .986 ? .986 / peaks[head] : 1);
      const write = frame % delaySize;
      this.left[write] = l;
      this.right[write] = r;
      const read = (write + 1) % delaySize;
      outLeft[i] = this.left[read] * gain;
      outRight[i] = this.right[read] * gain;
    }

    this.frame = frame;
    this.head = head;
    this.tail = tail;
    this.gain = gain;
    return true;
  }
}
registerProcessor('th128-peak-limiter', PeakLimiter);
