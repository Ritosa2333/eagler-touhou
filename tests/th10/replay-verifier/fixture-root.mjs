import {resolve} from 'node:path';

// Local recordings belong in ignored storage, separate from published traces.
export const fixtureRoot = resolve(process.env.TH10_REPLAY_FIXTURE_ROOT ||
  resolve(import.meta.dirname, '../../../.cache/th10/replay-fixtures'));
