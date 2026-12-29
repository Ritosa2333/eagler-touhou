import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {here, common} from './inputs.mjs';
import {describeReplay} from '../../../ports/thsss/THSSS.Browser/wwwroot/host/replay/describe.mjs';

const {createFileAdapter} = await import(pathToFileURL(resolve(common, 'testkit/replay-verifier/file-adapter.mjs')));

export default createFileAdapter({
  repository: resolve(here, '../../..'),
  game: 'thsss',
  inspectReplay: describeReplay,
  originalScript: resolve(here, 'capture-original.mjs'),
  candidateScript: resolve(here, 'capture-candidate.mjs'),
});
