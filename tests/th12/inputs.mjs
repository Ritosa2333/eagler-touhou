// Committed samples run in each checkout. Comparisons using original game
// files, captured runs or an installed core need their separate inputs.
const paths = (suite, names) => names.map(name => suite + '/' + name + '.test.mjs');

// These mixed files also test committed examples. The standalone checks
// require each selected case even when the retail comparisons need assets.
export const standalone = {
  'browser/fps-presentation.test.mjs': [
    'FPS font0 uses the actual original glyph', 'wall-time FPS counts presented frames',
  ],
  'browser/replay.test.mjs': [
    'storage restricts operations', 'fresh synthetic replay preserves', 'end marker helper agrees',
    'replay session sends all17', 'missing or invalid atomic replay', 'recorded spell times stay bounded',
  ],
  'browser/stage-loader.test.mjs': [
    'all7 stage loaders', 'failed fetching leaves the active game', 'superseded and canceled loads',
  ],
  'browser/transition-performance.test.mjs': [
    'keyboard clearing keeps', 'next-stage texture warmup', 'the first display callback',
    'empty THPrac frames', 'THPrac overlay is absent',
  ],
  'logic/anm-external-scale.test.mjs': ['original zero-duration interpolation'],
  'logic/anm-logic.test.mjs': [
    'all hostile bullet sprite roles', 'native binding resets RNG', 'native variable readers',
    'native random-sprite selection', 'native arithmetic, motion', 'children bind synchronously',
    'missing interrupt has no effect', 'invalid raw bank is rejected', 'non-reset binding preserves',
  ],
  'logic/anm-scene.test.mjs': [
    'primary and secondary saved-successor', 'queued and immediate interrupts',
    'op96/97 writes extra child offset', 'native external angles normalize',
  ],
  'logic/boss-hud.test.mjs': [
    'Boss HUD follows the active pilot', 'native solid Boss health rectangles',
  ],
  'logic/bullet-speed-approach.test.mjs': ['original20000000 target-speed endpoints'],
  'logic/custom-geometry.test.mjs': [
    'UFO206 original32-pair', 'spell125/126 mode9 draws', 'Moving/Timed main flat',
    'Curve laser native2/4/8/12-node', 'geometry is read-only',
  ],
};

export const original = new Set([
  ...Object.keys(standalone),
  ...paths('browser', [
    'always-hitbox', 'boss-death-all-stages', 'boss-death-slowdown', 'bullet-birth-velocity',
    'ending-timeline', 'enemy-anm-irq', 'flying-bowl-bomb-gate', 'full-game-core',
    'message-animation-retirement', 'midboss-presentation', 'presentation', 'replay-ufo-milestones',
    'sanae-b-leaf-presentation', 'settled-animation', 'slow-player-damage', 'stage-background-bridge',
    'stage-background-effect-presentation', 'stage-screen-shake',
  ]),
  ...paths('logic', [
    'bomb-lifecycle', 'boss-gameplay', 'bullet-morph-animation', 'core', 'curve-cancel-history',
    'curve-laser-appearance', 'deathbomb-shooting', 'ecl-273-effect', 'ecl-animation-controls',
    'ecl-main-stop-workers', 'ecl-message-wait', 'ecl-power-reference', 'enemy-animation-layer',
    'enemy-birth-order', 'enemy-bullet', 'enemy-hit-presentation', 'enemy-interrupt-dispatch',
    'enemy-manager-motion', 'enemy-motion', 'friendly-repress', 'full-bullet-clear',
    'full-clear-valid-colors', 'item-presentation', 'laser-enemy-callback', 'laser-phase-clear', 'message',
    'message-enemy-clear', 'native-crt-host', 'native-enemy-provider', 'native-ufo-lifecycle',
    'phase-player-counters', 'player', 'player-bomb-age', 'player-bomb-position', 'player-death-resources',
    'player-focus', 'player-focus-gate', 'player-game-rate', 'player-weapons', 'reward-feedback', 'spell',
    'spell-ufo-core-presentation', 'stage-background-effect', 'stage-logic', 'ufo-effects',
  ]),
]);

export const fixtures = {
  'build/active-player.mjs': paths('logic', [
    'boss-timer-order', 'bullet-radius-birth', 'ecl-behavior', 'ecl-context-delete', 'ecl-random-movement',
  ]),
  'build/build-laser-tests.mjs': paths('logic', ['laser']),
};
export const packaged = new Set([
  ...Object.values(fixtures).flat(), ...paths('logic', ['replay-startup', 'ecl-camera-pulse']),
]);
