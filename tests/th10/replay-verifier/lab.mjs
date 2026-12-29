import {fork} from 'node:child_process';
import {resolve} from 'node:path';

// This build has the instrumented single-player lab and its IPC-ready server.
export const root = resolve(import.meta.dirname, '../../../ports/th10-mp');
export function startLab(port) {
  const env = {...process.env, PORT:String(port)};
  if (!env.TH10_LAB_DATA && env.EAGLER_WORKSPACE)
    env.TH10_LAB_DATA = resolve(env.EAGLER_WORKSPACE, 'games/web-content/th10/th10.data');
  // The server owns the shared font and local input defaults. A caller can
  // supply TH10_LAB_DATA and TH10_LAB_FONT without an external SDK checkout.
  return fork(resolve(root, 'portable/presentation-lab/serve.mjs'), [], {
    cwd:root, env, stdio:['ignore','pipe','pipe','ipc'],
  });
}
