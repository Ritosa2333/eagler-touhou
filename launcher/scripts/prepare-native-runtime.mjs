import {readFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {packageNativeRuntimes, prepareNativeRuntime} from '../lib/native-runtime-release.mjs';

const [command, input, first, second, ...extra] = process.argv.slice(2);
let prepared;
if (command === 'package' && input && first && !second && !extra.length) {
  const recipe = JSON.parse(await readFile(input, 'utf8'));
  const directory = dirname(resolve(input));
  if (recipe.compatibility?.kind === 'web') recipe.compatibility.site = resolve(directory, recipe.compatibility.site);
  if (recipe.compatibility?.kind === 'native') recipe.compatibility.root = resolve(directory, recipe.compatibility.root);
  for (const item of recipe.packages ?? []) {
    item.root = resolve(directory, item.root);
    if (item.installManifest !== undefined) item.installManifest = resolve(directory, item.installManifest);
  }
  prepared = await packageNativeRuntimes(recipe, first);
} else if (command === 'verify' && input && first && second && !extra.length) {
  prepared = await prepareNativeRuntime(input, {product:first, target:second});
} else if (['android-th08mp-room','android-th09-room','android-th10mp-room'].includes(command) && input && first && !second && !extra.length) {
  const product = command === 'android-th09-room' ? 'th09mp' : command.split('-')[1];
  const reference = await prepareNativeRuntime(input, {product, target:first});
  prepared = {
    runtimeGeneration:reference.runtimeGeneration,
    ...(product === 'th09mp'
      ? {build:reference.buildWords.slice(0, 3).map(word => word.toString(16).padStart(8, '0')).join('')}
      : {buildWords:reference.buildWords}),
  };
} else {
  throw new Error('Usage: prepare-native-runtime.mjs package RECIPE.json OUTPUT | verify PACKAGE PRODUCT TARGET | android-th08mp-room PACKAGE TARGET | android-th09-room PACKAGE TARGET | android-th10mp-room PACKAGE TARGET');
}
console.log(JSON.stringify(prepared, null, 2));
