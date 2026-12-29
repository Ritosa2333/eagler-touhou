export function nativeStub(s) {
  const p = s.params,
    calls = [];
  let accepted = 1;
  const initial = {
    score: p.score,
    motivation: p.motivation,
    perfect_freeze: p.perfect_freeze,
    ice_power: p.ice_power,
    ice_area: p.ice_area,
  };
  const receipt = {
    schema: 'th128-thprac-native-state/1',
    active: true,
    stage: p.stage,
    chapter: p.section >= 10000 ? p.section % 100 : p.section ? 0 : 1,
    section: p.section > 0 && p.section < 10000 ? p.section : 0,
    phase: p.phase,
    dlg: p.dlg,
    difficulty: s.difficulty,
    generation: 3,
    frame: 0,
    nonNormal: true,
    initial,
    actual: { ...initial },
    contexts: 15,
  };
  const module = {
    HEAPU8: new Uint8Array(512),
    _malloc: (n) => {
      calls.push(['allocate', n]);
      return 64;
    },
    _free: (x) => calls.push(['free', x]),
    UTF8ToString: (x) => x,
    _th128_world_error: () => 'native rejected',
    _th128_world_prepare_thprac128: (ptr, n) => {
      calls.push(['prepare', ptr, n, [...new Int32Array(module.HEAPU8.buffer, ptr, n / 4)]]);
      return accepted;
    },
    _th128_world_thprac128_state: () => JSON.stringify(receipt),
  };
  return {
    module,
    receipt,
    calls,
    reject() {
      accepted = 0;
    },
  };
}
