import test from 'node:test';
import {publishedCore} from './published-core.mjs';

test('published runtime matches the current sources and both immutable artifacts', () => {
  publishedCore();
});
