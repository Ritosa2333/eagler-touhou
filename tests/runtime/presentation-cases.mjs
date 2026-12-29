import {gameWindowGames} from './game-window.mjs';

export const presentationCases = Object.freeze({
  th05: {kind: "standalone", scripts: ["tests/presentation.mjs"]},
  ...Object.fromEntries(gameWindowGames.map(game => [game, {kind: 'game-window'}])),
  th08: Object.freeze({practiceClock: true, kind: "runtime", scripts: Object.freeze([
    "portable/check-high-refresh-contract.mjs",
    "portable/check-presentation-purity.mjs",
  ]) }),
  th10: Object.freeze({practiceClock: true, kind: "runtime", scripts: Object.freeze([
    "portable/check-high-refresh-contract.mjs",
    "portable/check-presentation-purity.mjs",
  ]) }),
  th09: {kind:'native-clock', source:'web/cpp/sdl/Application.cpp'},
  th075: {kind:'native-clock', source:'web/cpp/sdl/BrowserRuntime.cpp'},
  th11: {practiceClock: true, kind:'native-clock', source:'web/cpp/sdl/Application.cpp'},
  th12: {kind:'runtime', source:'portable/sdl/Application.cpp', scripts:['../../tests/th12/sdl-clock.test.mjs']},
  th128: {kind:'runtime', scripts:['../../tests/th128/normal/performance/timing.test.mjs','../../tests/th128/normal/performance/frame-presentation.test.mjs']},
  th13: {kind:'native-clock', source:'web/cpp/sdl/BrowserRuntime.cpp'},
  th143: {kind:'replay-timing', source:'web/main.js'},
  th15: {practiceClock: true, kind:'native-clock', source:'web/cpp/sdl/BrowserRuntime.cpp'},
  th16: {kind:'runtime', scripts:['../../tests/th16/check-frame-cadence.mjs']},
  th17: {kind:'runtime', scripts:['portable/check-frame-cadence.mjs']},
  th19: {kind:'runtime', scripts:['../../tests/th19/check-frame-cadence.mjs']},
  th20: {kind:'native-clock', source:'web/cpp/sdl/ApplicationHost.cpp'},
  thsss: {kind:'runtime', scripts:['THSSS.Browser/tests/presentation-cadence.mjs']},
});
