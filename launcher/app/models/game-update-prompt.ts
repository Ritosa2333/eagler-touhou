import type {GameVersion} from '../../src/contracts/package-read-models.mts';
import type {ProductId} from '../../src/contracts/product-catalog.mts';
import type {Translate} from '../i18n';
import type {DecisionStore} from './decisions';

export interface GameUpdateContext {
  product: ProductId;
  gameVersion: GameVersion;
  epoch: number;
}

function sameGame(active: GameUpdateContext | null, context: GameUpdateContext) {
  return active?.epoch === context.epoch && active.product === context.product && active.gameVersion === context.gameVersion;
}

export function createGameUpdatePrompt({decisions, translate: t, current, availability, restart, onError}: {
  decisions: Pick<DecisionStore, 'getSnapshot' | 'askDecision' | 'subscribe'>;
  translate: Translate;
  current(): GameUpdateContext | null;
  availability(): 'saving' | 'busy' | 'ready';
  restart(context: GameUpdateContext): Promise<void>;
  onError(error: unknown): void;
}) {
  let pending: GameUpdateContext | null = null, answered: GameUpdateContext | null = null;
  let decision: AbortController | null = null;
  let disposed = false, scheduled = false;

  function flush() {
    if (disposed || scheduled) return;
    scheduled = true;
    queueMicrotask(() => {scheduled = false; void present();});
  }

  async function present() {
    const context = pending;
    if (!context) return;
    if (!sameGame(current(), context)) pending = null;
    const state = availability();
    if (!pending || state === 'saving') {
      decision?.abort();
      return;
    }
    if (decision || state === 'busy' || decisions.getSnapshot()) return;
    const controller = new AbortController();
    decision = controller;
    try {
      const choice = await decisions.askDecision({
        title: t('update.readyTitle', {game: context.product}),
        message: t('update.readyMessage'), confirmText: t('update.restartNow'),
        cancelText: t('update.nextLaunch'), confirmOnEnter: true,
      }, controller.signal);
      if (controller.signal.aborted || !sameGame(current(), context)) return;
      if (choice === 'confirm' && availability() !== 'ready') return;
      pending = null;
      answered = context;
      if (choice === 'confirm') await restart(context);
    } catch (error) {
      if (pending === context) pending = null;
      if (!disposed) onError(error);
    } finally {
      decision = null;
      flush();
    }
  }

  const unsubscribe = decisions.subscribe(flush);
  return {
    ready(context: GameUpdateContext) {
      if (disposed || !sameGame(current(), context) || sameGame(answered, context) || sameGame(pending, context)) return;
      decision?.abort();
      pending = {...context};
      flush();
    },
    flush,
    dispose() {
      disposed = true;
      pending = null;
      unsubscribe();
      decision?.abort();
    },
  };
}
