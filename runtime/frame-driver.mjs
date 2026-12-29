// The managed author peer owns one WASM heap per room. During a restart two
// epochs may coexist in that heap, but their histories never overlap.
export function createFrameTimeline(module, {rules, localSeat}) {
  const api = {};
  for (const name of ['create','close','put','prepare','buttons','finish','dirty','rewind','confirmed']) {
    const fn = module?.['_th128_frames_' + name];
    if (typeof fn !== 'function') throw Error('TH128 peer lacks the frame driver');
    api[name] = fn;
  }
  let ptr = api.create(rules.players, localSeat, rules.inputDelay, rules.rollbackWindow);
  if (!ptr) throw Error('Invalid TH128 frame configuration');
  function state() {
    if (!ptr) throw Error('TH128 frame history is closed');
    return ptr;
  }
  return Object.freeze({
    put(frame, seat, keys) {
      if (!api.put(state(), seat, frame, keys)) throw Error('TH128 frame input was rejected');
    },
    prepare(frame, exact) {
      if (!api.prepare(state(), frame, exact)) return null;
      return Array.from({length:rules.players}, (_, seat) => api.buttons(ptr, seat));
    },
    finish(frame) {
      if (!api.finish(state(), frame)) throw Error('TH128 frame did not finish');
    },
    rewind(frame) {
      if (!api.rewind(state(), frame)) throw Error('TH128 correction escaped its checkpoint');
    },
    // INVALID_FRAME is UINT32_MAX. Both TH128 modes number frames below 2^31.
    dirty: () => api.dirty(state()) | 0,
    confirmed: () => api.confirmed(state()) | 0,
    close() { if (ptr) api.close(ptr); ptr = 0; },
  });
}
