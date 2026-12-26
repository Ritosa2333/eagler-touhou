import {test} from 'node:test';
import {gameWindowGames, checkGameWindow} from './game-window.mjs';

for (const game of gameWindowGames) checkGameWindow(test, game);
