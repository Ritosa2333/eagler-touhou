import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {port, repo} from '../../th15/web/target.mjs';
import {inspectReplay} from './inspect-replay.mjs';

const common = process.env.EAGLER_COMMON_ROOT || resolve(repo, 'common');
const {createFileAdapter} = await import(pathToFileURL(resolve(common, 'testkit/replay-verifier/file-adapter.mjs')));
export default createFileAdapter({
  repository: port,
  game: 'th15',
  inspectReplay,
  originalScript: resolve(import.meta.dirname, 'capture-original.mjs'),
  candidateScript: resolve(import.meta.dirname, 'capture-candidate.mjs'),
});
