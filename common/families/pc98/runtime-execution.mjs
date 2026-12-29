// PC-98 ports ship auxiliary Wasm modules too (rollback, snapshots, practice).
// The native room reference must use the gameplay program selected by the host.
export const PC98_EXECUTABLES = Object.freeze({
    th01: 'game.wasm',
    th02: 'native/soew-full.wasm',
    th03: 'native-classic.wasm',
    th04: 'vendor/dosbox-x/wdosbox-x-rollback-tracked.wasm',
});
