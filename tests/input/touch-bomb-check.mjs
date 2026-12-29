import {resolve} from 'node:path';
import {runInputCase} from './portable-cpp.mjs';

export async function checkTouchBomb(port) {
 const flags = ['-DTH_TOUCH_BOMB_STANDALONE'];
 if (port === 'th08' || port === 'th08-mp') flags.push('-DTH_DELAYED_TOUCH');
 if (port === 'th08-mp') flags.push('-DTH_DELAYED_TOUCH_MULTIPLAYER', '-DTH_ENABLE_MULTIPLAYER_GAMEPLAY=1');
 await runInputCase(port, resolve(import.meta.dirname, 'touch-bomb-check.cpp'), flags);
}

if (import.meta.main) await checkTouchBomb(process.argv[2]);
