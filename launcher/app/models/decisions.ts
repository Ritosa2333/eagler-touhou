/** Main app.mts askDecision contract. Decisions own no browser history entry. */
export type DecisionChoice = 'confirm' | 'cancel' | 'secondary';
export interface DecisionInput {
  readonly label: string;
  readonly defaultValue: string;
  readonly description?: string;
  readonly validate?: (value: string) => string | null;
}
interface DecisionVersion {
  title: string;
  mark?: {tone: 'newer' | 'changed'; label: string};
  empty?: string;
  timestamp?: {label: string; value: string};
  rows: readonly {label: string; value: string}[];
  files: readonly {name: string; size: string}[];
}
export interface DecisionComparison {
  filesLabel: string;
  preview?: {
    label: string;
    loading: string;
    failed: string;
    request(signal: AbortSignal): Promise<DecisionVersion>;
  };
  versions: readonly [DecisionVersion, DecisionVersion];
}
export interface DecisionOptions {
  title?: string;
  message?: string;
  confirmText?: string;
  cancelText?: string;
  secondaryText?: string;
  tone?: 'normal' | 'danger';
  variant?: string;
  hideCancel?: boolean;
  confirmOnEnter?: boolean;
  input?: DecisionInput;
  comparison?: DecisionComparison;
  progress?: boolean;
}
export interface DecisionRequest extends Readonly<DecisionOptions> {readonly requestId: number;}
export interface DecisionStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): DecisionRequest | null;
  askDecision(options?: DecisionOptions, signal?: AbortSignal): Promise<DecisionChoice>;
  askConfirmation(options?: DecisionOptions, signal?: AbortSignal): Promise<boolean>;
  acknowledge(options: DecisionOptions, signal: AbortSignal): Promise<boolean>;
  askText(options: DecisionOptions & {input: DecisionInput}): Promise<string | null>;
  resolve(choice: DecisionChoice, value?: string): void;
  /** Reserves the one native decision surface for Router's dirty-close prompt. */
  setNavigationDecisionOpen(open: boolean): void;
  dispose(): void;
}
export function createDecisionStore(): DecisionStore {
  type Resolver = (choice: DecisionChoice, value?: string) => void;
  let pending: {snapshot: DecisionRequest; resolve: Resolver; signal: AbortSignal | undefined} | null = null;
  let requestSequence = 0;
  let navigationDecisionOpen = false;
  let disposed = false;
  const listeners = new Set<() => void>();
  const waiting = new Set<() => void>();
  function notifyAvailable() {
    if (disposed || (!pending && !navigationDecisionOpen)) for (const resume of waiting) resume();
  }
  const emit = () => {for (const listener of listeners) listener();};
  const cancel = () => settle('cancel');
  function request(options: DecisionOptions, resolve: Resolver, signal?: AbortSignal) {
    if (disposed || pending || navigationDecisionOpen || signal?.aborted) {resolve('cancel'); return;}
    const snapshot = Object.freeze({...options, requestId: ++requestSequence});
    pending = {snapshot, resolve, signal};
    signal?.addEventListener('abort', cancel, {once: true});
    emit();
  }
  function askDecision(options: DecisionOptions = {}, signal?: AbortSignal): Promise<DecisionChoice> {
    return new Promise(resolve => request(options, resolve, signal));
  }
  // A finished game has no live session to return to. Wait for any earlier
  // dialog, and never treat a dismissal as permission to release its save.
  async function acknowledge(options: DecisionOptions, signal: AbortSignal) {
    while (!disposed && !signal.aborted) {
      if (pending || navigationDecisionOpen) {
        await new Promise<void>(resolve => {
          function resume() {
            waiting.delete(resume);
            signal.removeEventListener('abort', resume);
            resolve();
          }
          waiting.add(resume);
          signal.addEventListener('abort', resume, {once: true});
        });
      } else if (await askDecision({...options, hideCancel: true, confirmOnEnter: false}, signal) === 'confirm') {
        return true;
      }
    }
    return false;
  }
  function settle(choice: DecisionChoice, value?: string) {
    if (!pending) return;
    const {resolve, signal} = pending;
    signal?.removeEventListener('abort', cancel);
    pending = null;
    emit();
    notifyAvailable();
    resolve(choice, value);
  }
  return {
    subscribe(listener) {listeners.add(listener); return () => {listeners.delete(listener);};},
    getSnapshot: () => pending?.snapshot ?? null,
    askDecision,
    acknowledge,
    askConfirmation: (options, signal) => askDecision(options, signal).then(choice => choice === 'confirm'),
    askText: options => new Promise(resolve => request(options, (choice, value) => resolve(choice === 'confirm' ? value ?? options.input.defaultValue : null))),
    resolve: settle,
    setNavigationDecisionOpen(open) {navigationDecisionOpen = open; notifyAvailable();},
    dispose() {
      if (disposed) return;
      // Mark teardown before notifying subscribers: their async/reentrant
      // requests must cancel rather than reopen an owner with no mounted view.
      disposed = true;
      settle('cancel'); navigationDecisionOpen = false; notifyAvailable(); listeners.clear();
    },
  };
}
