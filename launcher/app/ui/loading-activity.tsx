import {useEffect, useRef, useState, type ReactNode} from 'react';
import {useLocale, type UiMessageKey} from '../i18n';
import {accountsEnabled} from '../release-features';
import {LoadingScene, loadingSceneOptions, type LoadingSceneId} from './loading-scene';
import './loading-activity.css';

type LoadingContext = 'solo' | 'multiplayer' | 'install';
export const loadingTips: Record<LoadingContext, readonly UiMessageKey[]> = {
  solo: ['loadingTip.controls', 'loadingTip.touch', 'loadingTip.replay'],
  multiplayer: [...(accountsEnabled ? ['loadingTip.chat'] as const : []),
    'loadingTip.filter', 'loadingTip.spectate', 'loadingTip.touch'],
  install: ['loadingTip.queue', 'loadingTip.favorites'],
};

// The parser uses the same uniform draw before the app module is available.
export function chooseLoadingIndex(count: number) {
  return Math.floor(Math.random() * count);
}

export function startLoadingTipRotation(tipCount: number, initialIndex: number, show: (index: number) => boolean | void) {
  let index = initialIndex;
  const interval = window.setInterval(() => {
    index = (index + 1) % tipCount;
    if (show(index) === false) stop();
  }, 5000);
  const stop = () => window.clearInterval(interval);
  return stop;
}

function RotatingLoadingTip({context, initialIndex}: {context: LoadingContext; initialIndex: number}) {
  const {t} = useLocale();
  const tips = loadingTips[context];
  const [index, setIndex] = useState(initialIndex);
  useEffect(() => startLoadingTipRotation(tips.length, initialIndex, setIndex), [tips, initialIndex]);
  return t(tips[index]);
}

/** Reveal one complete loading block after its images have settled and decoded. */
export function prepareLoadingActivity(element: HTMLElement) {
  const images = [...element.querySelectorAll<HTMLImageElement>('img[src]')];
  let disposed = false, pending = images.length;
  const cleanups: Array<() => void> = [];
  element.dataset.assetsReady = 'false';
  const reveal = () => {
    if (!disposed && element.isConnected && !element.closest('.is-done')) element.dataset.assetsReady = 'true';
  };
  if (!pending) reveal();
  for (const image of images) {
    let settled = false;
    const ready = async () => {
      if (settled) return;
      settled = true;
      image.removeEventListener('load', ready);
      image.removeEventListener('error', ready);
      if (image.naturalWidth && typeof image.decode === 'function') {
        try {await image.decode();} catch { /* A failed image must not hold the loader forever. */ }
      }
      if (--pending === 0) reveal();
    };
    if (image.complete) void ready();
    else {
      image.addEventListener('load', ready);
      image.addEventListener('error', ready);
      cleanups.push(() => {image.removeEventListener('load', ready); image.removeEventListener('error', ready);});
    }
  }
  return () => {disposed = true; cleanups.forEach(cleanup => cleanup());};
}

interface LoadingActivityProps {
  assetUrl(path: string): string;
  status: string;
  context: LoadingContext;
  compact?: boolean;
  statusId?: string;
  scene?: LoadingSceneId;
}

export function LoadingCover(props: LoadingActivityProps) {
  return <div className="player-loading-cover" role="status"><LoadingActivity {...props}/></div>;
}

export function LoadingActivity({assetUrl, status, context, compact = false, statusId, scene}: LoadingActivityProps) {
  const label = status.replace(/(?:…|\.{3})$/, '');
  const [randomScene] = useState(() => loadingSceneOptions[chooseLoadingIndex(loadingSceneOptions.length)].id);
  const [tipIndex] = useState(() => chooseLoadingIndex(loadingTips[context].length));
  return <LoadingActivityContent artwork={<LoadingScene key={scene ?? randomScene} scene={scene ?? randomScene} assetUrl={assetUrl} compact={compact}/>}
    label={label} dots={label !== status} tip={<RotatingLoadingTip key={context} context={context}
      initialIndex={tipIndex % loadingTips[context].length}/>} context={context} compact={compact} statusId={statusId} wordmarkUrl={assetUrl('assets/launcher-loading.svg')} artworkKey={scene ?? randomScene}/>;
}

export function LoadingActivityContent({label, tip, dots, context, compact, statusId, artwork, wordmarkUrl = 'assets/launcher-loading.svg', artworkKey}: {
  label: string;
  tip: ReactNode;
  dots: boolean;
  context?: LoadingContext;
  compact?: boolean;
  statusId?: string;
  artwork: ReactNode;
  wordmarkUrl?: string;
  artworkKey?: string;
}) {
  const element = useRef<HTMLDivElement>(null);
  useEffect(() => element.current ? prepareLoadingActivity(element.current) : undefined, [wordmarkUrl, artworkKey]);
  return <div ref={element} className="loading-activity" data-assets-ready="false" data-loading-context={context} data-compact={compact || undefined}>
    {artwork}
    <div className="loading-activity-copy">
      <strong className="loading-activity-status" id={statusId}>
        <span className="sr-only">{label}{dots ? '…' : ''}</span>
        <img className="loading-wordmark-motion" src={wordmarkUrl} width="480" height="140" alt="" aria-hidden="true"/>
        <img className="loading-wordmark-still" src={wordmarkUrl + '#still'} width="480" height="140" alt="" aria-hidden="true"/>
      </strong>
      <p className="loading-activity-tip" aria-live="off"><span>{tip}</span></p>
    </div>
  </div>;
}
