export function checkProcess(run) {
  if (run.error || run.signal || run.status !== 0) throw Error('compiler failed: ' + (run.error?.message || run.signal || run.status));
}
export function checkWasm(bytes) {
  if (bytes.length < 8 || !bytes.subarray(0, 8).equals(Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]))) throw Error('Invalid/missing fresh wasm output');
}
