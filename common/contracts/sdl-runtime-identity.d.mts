export function hasSdlRuntimeContract(game: string): game is 'th08' | 'th10';
export function inspectSdlRuntime(bytes: Uint8Array, game: 'th08' | 'th10',
  profile: 'sdl3' | 'multiplayer' | 'multiplayer-fixtures' | 'presentation-lab',
  features: {thprac?: boolean} | undefined, labExports?: readonly string[]): {
    wasm: WebAssembly.Module;
    names: string[];
    multiplayer: string[];
    fixtures: string[];
  };
