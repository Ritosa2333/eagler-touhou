// Used by the multiplayer and dual-page builds. A single-player package
// exports null here, so its module graph has no multiplayer WASM dependency.
export const frameAsset = new URL('th19-frames.wasm', import.meta.url);
