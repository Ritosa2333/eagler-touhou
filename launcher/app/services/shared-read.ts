export type SharedRead<T> = {controller: AbortController; result: Promise<T>; waiters: number};
export const cancelRead = () => new DOMException('Request cancelled', 'AbortError');

export function sharedRead<T>(pending: Map<string, SharedRead<T>>, key: string, load: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) return Promise.reject(cancelRead());
  let read = pending.get(key);
  if (!read) {
    const controller = new AbortController();
    const result = load(controller.signal).finally(() => {
      if (pending.get(key)?.controller === controller) pending.delete(key);
    });
    read = {controller, result, waiters:0};
    pending.set(key, read);
  }
  const current = read;
  current.waiters++;
  return new Promise((resolve, reject) => {
    let waiting = true;
    const finish = () => {
      if (!waiting) return false;
      waiting = false;
      signal?.removeEventListener('abort', abort);
      if (--current.waiters === 0 && pending.get(key) === current) {
        // React can replace a subscriber in the same turn during hydration.
        queueMicrotask(() => {
          if (current.waiters || pending.get(key) !== current) return;
          pending.delete(key);
          current.controller.abort();
        });
      }
      return true;
    };
    const abort = () => {if (finish()) reject(cancelRead());};
    signal?.addEventListener('abort', abort, {once:true});
    void current.result.then(value => {if (finish()) resolve(value);}, error => {if (finish()) reject(error);});
    if (signal?.aborted) abort();
  });
}
