import {isDeepStrictEqual} from 'node:util';
import {PRODUCT_CONTENT, originalResourcePath} from './content-definition.mjs';
import {isLegacyPreloadPackage} from './contracts/legacy-preload.mjs';
import {canonicalPackagePayload, validatePackageDescriptor} from '../package/package-descriptor.mjs';
import {createHash} from 'node:crypto';

/** Replace DATA while preserving the other installed resources. */
export function assertOriginalResourceUpdate({game, previous, next, before, descriptor, runtime, inventory, sharedFonts}) {
  const content = PRODUCT_CONTENT[game];
  const oldLayout = previous.gameData.layout;
  const eligible = game === 'th03' ? before.runtimeRequirement.dataLayout === content.dataLayout && oldLayout === content.dataLayout
    : game === 'th02'
    ? oldLayout === 'sha256-967f66a7de83b3e5580afa2bc0db41aac8b8c41ec90eb4b6767286570d76a579' &&
      before.runtimeRequirement.dataLayout === oldLayout && before.files[before.runtimeRequirement.dataFile]?.target === '/th02.data'
    : ['th06','th07'].includes(game) && isLegacyPreloadPackage({descriptor:before});
  if (!eligible || before.game !== game || !runtime ||
      runtime.dataLayout !== content.dataLayout || descriptor.game !== game) throw Error('Invalid original resource migration: ' + game);
  const retained = entry => Object.fromEntries(Object.entries(entry).filter(([key]) => !['gameData','package',...(game==='th03'?['languageOptions']:[])].includes(key)));
  if(game==='th03' && !isDeepStrictEqual(next.languageOptions,[{id:'ja',title:'日本語',pack:null},{id:'lang_en',title:'English',pack:null}])) throw Error('Unexpected th03 language migration');
  if (!isDeepStrictEqual(retained(previous), retained(next))) throw Error('Unrelated game metadata changed: ' + game);
  validatePackageDescriptor(descriptor);
  const revision = createHash('sha256').update(canonicalPackagePayload(descriptor)).digest('hex').slice(0,16);
  if (descriptor.revision !== revision || next.package.revision !== revision || next.package.descriptor !== `${game}-${revision}.package.json`) throw Error('Original Package revision mismatch');
  const primary = before.runtimeRequirement.dataFile;
  const extras = Object.keys(descriptor.files).filter(id => !Object.hasOwn(before.files,id));
  const expected = content.original.files.map(name => '/' + name);
  const ids = descriptor.runtimeRequirement.dataFiles;
  if (game === 'th02' && !isDeepStrictEqual(ids, [primary])) throw Error('th02 requires a single native DATA file');
  if (!Array.isArray(ids) || new Set(ids).size !== ids.length || descriptor.runtimeRequirement.dataFile !== primary ||
      descriptor.runtimeRequirement.dataLayout !== content.dataLayout) throw Error('Invalid original mount declaration');
  if (!isDeepStrictEqual(descriptor.runtimeRequirement,{...before.runtimeRequirement,dataFiles:ids,dataLayout:content.dataLayout})) throw Error('Unrelated Runtime requirement changed');
  const targets = ids.map(id => descriptor.files[id]?.target);
  if (expected.some(path => !targets.includes(path)) || targets.some(path => ![...expected,...(content.original.optionalFiles??[]).map(name=>'/'+name)].includes(path))) throw Error('Unexpected original resource scope');
  const file = descriptor.files[primary];
  if (file.target !== expected[0] || next.gameData.path !== expected[0].slice(1) || next.gameData.bytes !== file.bytes ||
      next.gameData.sha256 !== file.sha256 || next.gameData.version !== 'sha256-'+file.sha256 || next.gameData.layout !== content.dataLayout) throw Error('Original DATA identity mismatch');
  for (const [id, old] of Object.entries(before.files)) {
    if (id !== primary && !isDeepStrictEqual(old, descriptor.files[id])) throw Error('Existing support resource changed: '+id);
  }
  const fonts = game === 'th02' ? ['shared-msgothic','shared-unifont'] : [];
  for (const id of fonts) {
    if (!sharedFonts?.[id] || !isDeepStrictEqual(descriptor.files[id],sharedFonts[id])) throw Error('Shared font mismatch: '+id);
  }
  if (extras.some(id=>!ids.includes(id) && !fonts.includes(id)) || Object.keys(before.files).some(id=>!descriptor.files[id])) throw Error('Unexpected Package file change');
  if (!isDeepStrictEqual(descriptor.base.files, [...before.base.files,...ids.filter(id=>id!==primary),...fonts])) throw Error('Unexpected base resource change');
  const components = {...descriptor.components};
  if (components['focus-hitbox'] && !before.components['focus-hitbox']) delete components['focus-hitbox'];
  if (!isDeepStrictEqual(components,before.components)) throw Error('Existing Package components changed');
  for (const id of ids) {
    const entry = descriptor.files[id];
    if (entry.source !== originalResourcePath(game,entry.target.slice(1),entry.sha256) || entry.revision !== entry.sha256.slice(0,16)) throw Error('Original resource must use immutable names');
  }
  for (const [id,entry] of Object.entries(descriptor.files)) {
    if (fonts.includes(id) && entry.source.startsWith('assets/fonts/')) continue;
    const available = inventory['/'+entry.source];
    if (available?.bytes !== entry.bytes || available?.sha256 !== entry.sha256) throw Error('Original Package inventory mismatch: '+entry.source);
  }
  return next;
}
