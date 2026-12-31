import {useSyncExternalStore} from 'react';
import {accountMediaPath, accountRoutes} from '../../src/launcher/account-routes.mts';
import {cancelRead, sharedRead, type SharedRead} from './shared-read';

type AccountReady = {origin: string; mailCaptcha: boolean};
const readiness = new Map<string, SharedRead<AccountReady | null>>();
const readyOrigins = new Map<string, {value: AccountReady; until: number}>();
const readinessTtlMs = 30_000;
const routeListeners = new Set<() => void>();
const routes = () => accountRoutes(globalThis.location?.origin, import.meta.env?.VITE_ACCOUNT_DIRECT_ORIGIN);

function selectedOrigin() {
  const [primary] = routes();
  return readyOrigins.get(primary)?.value.origin ?? primary;
}

function subscribeRoute(listener: () => void) {
  routeListeners.add(listener);
  return () => {routeListeners.delete(listener);};
}

export function accountAssetUrl(path: string, origin = selectedOrigin()) {
  const relative = accountMediaPath(path, routes());
  return relative ? origin + relative : path;
}

export function useAccountAssetUrl() {
  const origin = useSyncExternalStore(subscribeRoute, selectedOrigin, () => '');
  return (path: string) => accountAssetUrl(path, origin);
}

async function probeAccountOrigin(origin: string, signal: AbortSignal, timeoutMs: number): Promise<AccountReady | null> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, {once: true});
  if (signal?.aborted) controller.abort();
  const timeout = setTimeout(abort, timeoutMs);
  try {
    const response = await fetch(`${origin}/api/ready`, {
      credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal,
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (data?.ready !== true) return null;
    return {origin, mailCaptcha: data.mailCaptcha === true};
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

export function accountReady(signal?: AbortSignal): Promise<AccountReady | null> {
  if (signal?.aborted) return Promise.reject(cancelRead());
  const candidates = routes();
  const primary = candidates[0];
  const cached = readyOrigins.get(primary);
  if (cached && cached.until > Date.now()) return Promise.resolve(cached.value);
  return sharedRead(readiness, primary, async probeSignal => {
    for (const origin of candidates) {
      const timeout = origin !== primary ? 10_000 : !origin && import.meta.env?.DEV ? 15_000 : 3_500;
      const value = await probeAccountOrigin(origin, probeSignal, timeout);
      if (probeSignal.aborted) throw cancelRead();
      if (!value) continue;
      readyOrigins.set(primary, {value, until:Date.now() + readinessTtlMs});
      if ((cached?.value.origin ?? primary) !== origin) {
        for (const update of routeListeners) update();
      }
      return value;
    }
    return null;
  }, signal);
}

export function expireAccountRoute(endpoint: AccountReady) {
  const cached = readyOrigins.get(routes()[0]);
  if (cached?.value === endpoint) cached.until = 0;
}
