const expectedFiles = [
  {name:'th13-sdl.mjs', bytes:123, sha256:'a'.repeat(64)},
  {name:'th13-sdl.wasm', bytes:456, sha256:'b'.repeat(64)},
];
export const sample = () => ({expectedFiles, playerCount:3, delivery:
  [0,1,2].flatMap(seat => expectedFiles.map(file => ({seat,
    url:`http://localhost/runtime/${file.name}?identity=1`, bytes:file.bytes,
    sha256:file.sha256}))) });
