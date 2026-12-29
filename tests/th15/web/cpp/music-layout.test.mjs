import * as helpers from './helpers.mjs';
import { testMusicLayout } from '../../../audio/music-layout.mjs';
testMusicLayout('TH15', helpers, {
  index: 0x475ba0,
  master: 0x521350,
  volume: 0x48b950,
  streamOffset: 4,
  release: (c, p) => c.release(p),
  functions: ['0x475ba0', '0x48b950']
});
