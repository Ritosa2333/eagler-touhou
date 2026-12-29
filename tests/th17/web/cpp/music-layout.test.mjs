import * as helpers from './helpers.mjs';
import { testMusicLayout } from '../../../audio/music-layout.mjs';
testMusicLayout('TH17', helpers, {
  index: 0x465100,
  master: 0x529eb4,
  volume: 0x477ca0,
  streamOffset: 8,
  release: (c, p) => c.deallocate(p),
  functions: ['0x465100', '0x477ca0']
});
