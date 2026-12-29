import {resolve} from 'node:path';
import {runInputCase} from '../input/portable-cpp.mjs';

const port = process.argv[2];
if (!/^(?:th(?:08|10)(?:-mp)?|th11|th15|th20)$/.test(port))
  throw Error('Expected th08, th08-mp, th10, th10-mp, th11, th15 or th20');
const flags = [];
if (port.startsWith('th08') || port === 'th11') flags.push('-DHAS_PRESENTATION_GATE');
if (port === 'th15') flags.push('-DHAS_PRACTICE_PERIOD');
await runInputCase(port, resolve(import.meta.dirname, 'check-frame-cadence.cpp'), flags);
