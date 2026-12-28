import {useSyncExternalStore} from 'react';
import {updateSearchParameters} from '../../src/launcher/url-query.mts';
import {type AccountSessionData, AccountRequestError, accountRequest, cancelAccountRequests} from './account-client';

type NonMember = {status: 'loading' | 'error'} | {status: 'guest'; expired?: boolean};
type Member = {status: 'member'; user: AccountSessionData['user']; expiresAt?: number};
type State = NonMember | (Member & {signal: AbortSignal});
const loading: State = {status: 'loading'};
const signalKey = 'account-session-changed';
export const roomProfileChangeKey = 'account-room-profile-changed';
const listeners = new Set<() => void>();
const recheckAfter = 30_000;
let state: State = loading;
let membership: AbortController | undefined;
let checkedAt = 0;
let generation = 0;
let pending: {controller: AbortController; promise: Promise<void>} | undefined;

function publish(next: NonMember | Member) {
  if (state.status === next.status) {
    if (state.status === 'member' && next.status === 'member') {
      if (state.user.username === next.user.username && state.user.name === next.user.name && state.expiresAt === next.expiresAt) return;
    } else if (state.status !== 'guest' || next.status !== 'guest' || state.expired === next.expired) return;
  }
  const previousUser = state.status === 'member' ? state.user.username : null;
  const nextUser = next.status === 'member' ? next.user.username : null;
  if (previousUser !== nextUser) {
    membership?.abort();
    membership = undefined;
    if (state.status !== 'loading' && next.status !== 'loading') cancelAccountRequests();
  }
  if (next.status === 'member') {
    membership ??= new AbortController();
    state = {...next, signal: membership.signal};
  } else state = next;
  for (const listener of listeners) listener();
}

function cancelRefresh() {
  generation++;
  pending?.controller.abort();
  pending = undefined;
}

function sessionState(session: AccountSessionData | null, now: number): Member | NonMember {
  const expiresAt = Date.parse(session?.session?.expiresAt ?? '');
  if (session?.user?.username && !(expiresAt <= now))
    return {status: 'member', user: session.user, ...(Number.isFinite(expiresAt) ? {expiresAt} : {})};
  return state.status === 'member' || expiresAt <= now ? {status: 'guest', expired: true} : {status: 'guest'};
}

function confirmRecipient(owner: string, session: AccountSessionData | null) {
  const expiry = session?.session?.expiresAt;
  if (session !== null && (typeof session?.user?.username !== 'string' || !session.user.username.trim() ||
      (expiry !== undefined && !Number.isFinite(Date.parse(expiry)))))
    throw new AccountRequestError('ACCOUNT_RESPONSE_INVALID');
  const now = Date.now();
  const next = sessionState(session, now);
  if (next.status === 'member' && next.user.username.toLowerCase() === owner.toLowerCase()) return true;
  cancelRefresh();
  checkedAt = now;
  publish(next);
  return false;
}

function refresh() {
  if (pending) return pending.promise;
  const controller = new AbortController();
  const requestGeneration = ++generation;
  const promise = accountRequest<AccountSessionData | null>('auth/get-session', undefined, {signal: controller.signal})
    .then(session => {
      if (controller.signal.aborted || generation !== requestGeneration) return;
      checkedAt = Date.now();
      publish(sessionState(session, checkedAt));
    })
    .catch(error => {
      if (controller.signal.aborted || generation !== requestGeneration) return;
      if (error instanceof AccountRequestError && error.status === 401)
        publish(state.status === 'member' ? {status: 'guest', expired: true} : {status: 'guest'});
      // A failed background recheck must not discard an open profile draft.
      else if (state.status === 'loading' || state.status === 'error') publish({status: 'error'});
    })
    .finally(() => {if (generation === requestGeneration) pending = undefined;});
  pending = {controller, promise};
  return promise;
}

function invalidate() {
  cancelRefresh();
  cancelAccountRequests();
  checkedAt = 0;
  publish(loading);
  if (listeners.size) void refresh();
}

function changed(event: StorageEvent) {
  if (event.key === signalKey || event.key === null) invalidate();
}

function recheck() {
  if (document.visibilityState !== 'hidden' && Date.now() - checkedAt >= recheckAfter) void refresh();
}

function restored(event: PageTransitionEvent) {
  if (event.persisted) invalidate();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    window.addEventListener('storage', changed);
    window.addEventListener('pageshow', restored);
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    void refresh();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    window.removeEventListener('storage', changed);
    window.removeEventListener('pageshow', restored);
    window.removeEventListener('focus', recheck);
    document.removeEventListener('visibilitychange', recheck);
    cancelRefresh();
    publish(loading);
    checkedAt = 0;
  };
}

function expire(username: string) {
  if (state.status !== 'member' || state.user.username.toLowerCase() !== username.toLowerCase()) return;
  cancelRefresh();
  checkedAt = Date.now();
  publish({status: 'guest', expired: true});
}

const getSnapshot = () => state;
const getServerSnapshot = () => loading;
const inactiveSubscription = () => () => {};
export const accountSession = {subscribe, getSnapshot, expire, confirmRecipient, whenReady:()=>state.status==='loading'?refresh():Promise.resolve()};

export function useAccountSession(interactive = true) {
  const snapshot = useSyncExternalStore(interactive ? subscribe : inactiveSubscription,
    interactive ? getSnapshot : getServerSnapshot, getServerSnapshot);
  return {state: snapshot, retry: invalidate};
}

export function notifyAccountChange() {
  invalidate();
  try {localStorage.setItem(signalKey,crypto.randomUUID());} catch {}
}

export function notifyRoomProfileChange() {
  window.dispatchEvent(new Event(roomProfileChangeKey));
  try { localStorage.setItem(roomProfileChangeKey, crypto.randomUUID()); } catch {}
}

export function loginDestination(routerBase: string) {
  const mount = routerBase.replace(/\/$/, '');
  const url = new URL(location.href);
  const next = url.searchParams.get('next');
  url.pathname = mount + '/profile.html';
  url.search = updateSearchParameters(url.search, {next: null, mode: null});
  url.hash = '';
  if (!next?.startsWith('/') || next.startsWith('//')) return url.href;
  let target: URL;
  try {
    target = new URL(next, url);
  } catch {
    return url.href;
  }
  if (target.origin !== url.origin || /^\/login\.html\/?$/.test(target.pathname)) return url.href;
  target.pathname = mount + target.pathname;
  return target.href;
}
