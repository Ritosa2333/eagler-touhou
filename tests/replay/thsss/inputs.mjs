import {mkdirSync, readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {comparisonIdentity} from './identity.mjs';

export const here = import.meta.dirname;
export const repo = resolve(here, '../../../ports/thsss');
export const common = resolve(process.env.EAGLER_COMMON_ROOT || resolve(here, '../../../common'));
const verifier = resolve(common, 'testkit/replay-verifier');
export const {options, compareFileSuite, acceptFileSuite} = await import(pathToFileURL(resolve(verifier, 'file-suite.mjs')));
export const {readTraceFile} = await import(pathToFileURL(resolve(verifier, 'golden-files.mjs')));
const {validateCorpus} = await import(pathToFileURL(resolve(verifier, 'corpus.mjs')));
export const corpus = validateCorpus(JSON.parse(readFileSync(resolve(here, 'corpus.json'), 'utf8')));
export const captures = resolve(here, '../../../artifacts/replay-verifier/thsss');

export function captureInputs() {
  const args = options();
  const fixture = corpus.cases.find(item => item.id === args.case);
  if (!fixture) throw Error('Unknown thsss case ' + args.case);
  const assets = resolve(repo, 'Assets');
  const retail = resolve(assets, 'THSSS.exe');
  const replay = resolve(repo, fixture.source);
  const identity = comparisonIdentity({assets, replay, executable: retail});
  if (identity.replaySha256 !== fixture.replaySha256) throw Error('Unexpected replay contents: ' + replay);
  const output = resolve(args.output || captures);
  mkdirSync(output, {recursive: true});
  return {args, fixture, output, assets, replay, retail, identity};
}
