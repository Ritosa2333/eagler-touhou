let validator;
async function createValidator() {
  const {default:createModule} = await import('./native/soew-full.mjs');
  return createModule();
}

export async function validateReplay(bytes) {
  // The largest native replay has a v5 header and one million pointer events.
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > 193 + 10 * 1_000_000)
    throw Error('TH02 录像大小无效');
  const core = await (validator ??= createValidator().catch(error => {
    validator = undefined;
    throw error;
  }));
  // This isolated module uses MEMFS. Keep write, inspection and cleanup synchronous.
  const path = '/tmp/validate.rep';
  try {
    core.FS.writeFile(path, bytes);
    if (!core._soew_full_validate_replay()) throw Error('TH02 录像格式无效');
  } finally {
    if (core.FS.analyzePath(path).exists) core.FS.unlink(path);
  }
}
