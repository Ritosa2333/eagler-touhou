import {resolve} from 'node:path';
import {runInputCase} from '../input/portable-cpp.mjs';

const port = process.argv[2];
if (!/^(?:th(?:08|10)(?:-mp)?|th20)$/.test(port))
  throw Error('Expected th08, th08-mp, th10, th10-mp or th20');
await runInputCase(port, resolve(import.meta.dirname, 'check-frame-cadence.cpp'),
  port.startsWith('th08') ? ['-DHAS_PRESENTATION_GATE'] : []);
