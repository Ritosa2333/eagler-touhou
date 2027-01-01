import {gameWindowGames} from './game-window.mjs';

const cadence = 'tests/runtime/check-frame-cadence.mjs';
const gameWindow = {kind: 'game-window'};
const th075Clock = 'tests/runtime/th075/browser-clock.mjs';

export const presentationCases = Object.freeze({
  th05: {kind: 'standalone', tests: ['tests/render/th05/presentation.test.mjs']},
  ...Object.fromEntries(gameWindowGames.map(game => [game, {...gameWindow, multiplayer: gameWindow}])),
  th08: {practiceClock: true, kind: 'runtime', tests: ['tests/th08/presentation-timing.test.mjs']},
  th10: {practiceClock: true, kind: 'runtime', tests: ['tests/th10/presentation-timing.test.mjs']},
  th09: {kind: 'native-clock', source: 'web/cpp/sdl/Application.cpp',
    multiplayer: {kind: 'native-schedule', source: 'tests/th09/web/multiplayer/frame-schedule.cpp'}},
  th075: {kind: 'runtime', script: th075Clock,
    multiplayer: {kind: 'runtime', script: th075Clock, args: ['--multiplayer']}},
  th11: {practiceClock: true, kind: 'native-clock', source: 'web/cpp/sdl/Application.cpp', script: cadence, args: ['th11']},
  th12: {kind: 'runtime', source: 'portable/sdl/Application.cpp', tests: ['tests/th12/sdl-clock.test.mjs']},
  th128: {kind: 'runtime', tests: [
    'tests/render/th128/performance/timing.test.mjs',
    'tests/render/th128/performance/frame-presentation.test.mjs',
  ]},
  th13: {kind: 'native-clock', source: 'web/cpp/sdl/BrowserRuntime.cpp'},
  th143: {kind: 'replay-timing', tests: ['tests/th143/web-host.test.mjs']},
  th15: {practiceClock: true, kind: 'native-clock', source: 'web/cpp/sdl/BrowserRuntime.cpp', script: cadence, args: ['th15']},
  th16: {kind: 'runtime', script: 'tests/th16/check-frame-cadence.mjs'},
  th17: {kind: 'runtime', script: 'tests/runtime/th17/check-frame-cadence.mjs'},
  th19: {kind: 'runtime', script: 'tests/th19/check-frame-cadence.mjs'},
  th20: {kind: 'native-clock', source: 'web/cpp/sdl/ApplicationHost.cpp', script: cadence, args: ['th20']},
  thsss: {kind: 'runtime', script: 'tests/runtime/thsss/presentation-cadence.mjs'},
});
