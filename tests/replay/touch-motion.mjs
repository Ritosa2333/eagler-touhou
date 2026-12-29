import {resolve} from 'node:path';
import {runInputCase} from '../input/portable-cpp.mjs';

const ports = process.argv.slice(2);
if (!ports.length) throw Error('Usage: node tests/replay/touch-motion.mjs <port> [...]');
for (const port of ports) await runInputCase(port, resolve(import.meta.dirname, 'touch-motion.cpp'));
