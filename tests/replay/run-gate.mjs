import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const common = process.env.EAGLER_COMMON_ROOT || resolve(import.meta.dirname, '../../common');
const verifier = resolve(common, 'testkit/replay-verifier');
const {options, compareFileSuite, acceptFileSuite} = await import(pathToFileURL(resolve(verifier, 'file-suite.mjs')));
const {validateCorpus} = await import(pathToFileURL(resolve(verifier, 'corpus.mjs')));
const args = options();
const game = args.game;
const captureRoot = args['capture-root'];
if (!/^th(?:[0-9]{2,3}|sss)$/.test(game) || !captureRoot) {
  throw Error('Use --game thXX --capture-root directory [--lane quick|daily|all] [--golden-root directory] [--report file]');
}
const path = resolve(import.meta.dirname, game, 'corpus.json');
const corpus = validateCorpus(JSON.parse(readFileSync(path, 'utf8')));
if (corpus.game !== game) throw Error('Game and replay corpus differ at ' + path);
const lane = args.lane || 'all';
const suites = lane === 'all' || args['accept-golden'] ? Object.values(corpus.suites) : [corpus.suites[lane]];
if (!suites.length || suites.some(ids => !Array.isArray(ids) || !ids.length)) throw Error('Unknown or empty suite ' + lane);

if (args['accept-golden']) {
  const manifest = await acceptFileSuite({corpus, captureRoot, goldenRoot: args['accept-golden']});
  console.log(JSON.stringify(manifest, null, 2));
} else {
  const result = await compareFileSuite({
    corpus, captureRoot, originalRoot: args['original-root'], goldenRoot: args['golden-root'], lane, report: args.report,
  });
  console.log(JSON.stringify(result, null, 2));
  if (result.status !== 'PASS') process.exitCode = 1;
}
