import {createRequire} from 'node:module';
import {posix} from 'node:path';

const {parse} = createRequire(new URL('../../../launcher/package.json', import.meta.url))('acorn');

// Walk complete modules, including re-exports, side effects and literal dynamic imports.
export function* dependencies(file, source) {
  const queue = [parse(source, {ecmaVersion:'latest', sourceType:'module'})];
  while (queue.length) {
    const node = queue.pop();
    if (!node || typeof node !== 'object') continue;
    const name = node.source?.value;
    if (typeof name === 'string' && name.startsWith('.')) {
      yield posix.join(posix.dirname(file), name);
    }
    for (const child of Object.values(node)) {
      if (child && typeof child === 'object') queue.push(child);
    }
  }
}
