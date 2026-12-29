import {resolve} from 'node:path';
import {runInputCase} from './portable-cpp.mjs';

export async function checkTouch(port) {
  const match = /^th(08|10|20)(?:-mp)?$/.exec(port);
  if (!match || port === 'th20-mp') throw Error('Unknown SDL touch target: '+port);
  const flags = ['-DTH_GAME=' + Number(match[1])];
  if (port.endsWith('-mp')) flags.push('-DTH_ENABLE_MULTIPLAYER_GAMEPLAY=1');
  if (match[1] === '08') flags.push('-DTH_DIALOGUE_CHOICES');
  await runInputCase(port, resolve(import.meta.dirname, 'eagler-touch-check.cpp'), flags);
}

if (import.meta.main) await checkTouch(process.argv[2]);
