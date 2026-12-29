export function hasSdlRuntimeContract(game: string): game is 'th08' | 'th09' | 'th10';
export function inspectSdlRuntime<G extends 'th08' | 'th09' | 'th10'>(bytes: Uint8Array, game: G,
  profile: G extends 'th09' ? 'shared' : 'sdl3' | 'multiplayer' | 'multiplayer-fixtures' | 'presentation-lab',
  features: {thprac?: boolean} | undefined, labExports?: readonly string[]): {
    wasm: WebAssembly.Module;
    names: string[];
    multiplayer: string[];
    fixtures: string[];
  };
