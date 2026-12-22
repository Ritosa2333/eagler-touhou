import {useCallback, useEffect, useRef, useState} from 'react';
import type {GameId} from '../../src/contracts/product-catalog.mts';
import type {SaveProgress} from './cloud-saves';

type LocalStatistics = {progress: SaveProgress[]; playtimeSeconds: number | null; playCount: number | null};
type LocalResult = {status: 'loading'} | {status: 'ready'; data: LocalStatistics | null} | {status: 'error'};
type LocalGame = 'th04' | 'th128' | 'th14' | 'th143' | 'th16' | 'th17';
function readLocalStatistics(game: LocalGame, language: string) {
  if (game === 'th04') return import('./th04-clear-records').then(module => module.readTh04Records());
  if (game === 'th143') return import('../../../ports/th143/web/launcher-statistics.mjs').then(module => module.readNativeLauncherStatistics());
  if (game === 'th128') return import('../../../ports/th128/site/runtime/title-records.mjs').then(module => module.readNativeLauncherStatistics());
  return import('./windows-clear-records').then(module => module.readWindowsClearRecords(game, language));
}

export function useLocalScoreStatistics(game: GameId | undefined, runtimeLaunched: boolean, gameLanguage: string) {
  const localGame = game === 'th04' || game === 'th128' || game === 'th14' || game === 'th143' || game === 'th16' || game === 'th17' ? game : undefined;
  const language = localGame === 'th16' ? gameLanguage : 'ja';
  const [localResult, setLocal] = useState<{game: LocalGame; language: string; result: LocalResult}>();
  const refreshLocal = useRef<(() => void) | undefined>(undefined);
  const retryLocal = useCallback(() => refreshLocal.current?.(), []);
  useEffect(() => {
    if (!localGame || runtimeLaunched) return;
    let request = 0;
    const load = () => {
      const current = ++request;
      const update = (result: LocalResult) => {
        if (current === request) setLocal({game: localGame, language, result});
      };
      update({status: 'loading'});
      void readLocalStatistics(localGame, language).then(data => update({status: 'ready', data}), () => update({status: 'error'}));
    };
    const scoreChanged = (event: Event) => { if ((event as CustomEvent).detail === localGame) load(); };
    refreshLocal.current = load;
    window.addEventListener('local-score-change', scoreChanged);
    window.addEventListener('cloud-save-change', load);
    load();
    return () => {
      refreshLocal.current = undefined;
      ++request;
      window.removeEventListener('local-score-change', scoreChanged);
      window.removeEventListener('cloud-save-change', load);
    };
  }, [localGame, language, runtimeLaunched]);
  const local = localResult?.game === localGame && localResult?.language === language ? localResult.result : {status: 'loading'} as const;
  return localGame ? {result: local, retry: retryLocal} : undefined;
}
