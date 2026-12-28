import { accountsEnabled } from '../release-features';
import { openMailCaptcha } from './mail-captcha';

const transientStatuses = new Set([502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 527]);
const edgeOrigin = import.meta.env?.VITE_ACCOUNT_EDGE_ORIGIN;
const directOrigin = import.meta.env?.VITE_ACCOUNT_DIRECT_ORIGIN;
type AccountRegion = 'direct' | 'edge';
let accountRegion: AccountRegion | undefined;

function configuredAccountOrigins() {
  const site = globalThis.location?.origin;
  if (!site?.startsWith('https://')) return null;
  const domain = site.slice('https://'.length);
  return edgeOrigin === `https://api.${domain}` && directOrigin === `https://direct-api.${domain}`
    ? {edge: edgeOrigin, direct: directOrigin} : null;
}
export type AccountSessionData = {user: {username: string; name: string}; session?: {expiresAt?: string}};
type RequestOptions = {
  signal?: AbortSignal;
  query?: URLSearchParams;
  responseType?: 'json' | 'blob';
  timeoutMs?: number;
  emailCaptcha?: boolean;
  anonymous?: boolean;
  fresh?: boolean;
  cacheOwner?: string;
  checkSession?: (session: AccountSessionData | null) => boolean;
};
type AccountReady = {origin: string; region?: AccountRegion; mailCaptcha: boolean};
type SharedRead<T> = {controller: AbortController; result: Promise<T>; waiters: number};
const activeRequests = new Set<AbortController>();
const readiness = new Map<string, SharedRead<AccountReady | null>>();
const readyOrigins = new Map<string, {value: AccountReady; until: number}>();
const publicProfiles = new Map<string, SharedRead<unknown>>();
const privateReads = new Map<string, SharedRead<unknown>>();
let cloudSaveListing: {value: unknown; until: number} | undefined;
let cloudSaveOwner: string | undefined;
const cloudSaveListingMaxAge = 30_000;
type PublicProfileEntry = {value: unknown; fetchedAt: number; until: number};
const publicProfileCache = new Map<string, PublicProfileEntry>();
const publicProfileMaxAge = 30_000;
const profileSnapshotMaxAge = 600_000;
const publicProfileCacheSize = 128;
const publicProfileMediaPath = /^v1\/profiles\/([a-z0-9._-]+)(?:\?media=urls)?$/i;
const profileSnapshotChanged = 'account-profile-snapshot';
const profileSnapshotStorage = 'public-profile-snapshots-v1';
let profileSnapshotsLoaded = false;
let profileSnapshotWritePending = false;
const readinessTtlMs = 30_000;
const cancelRead = () => new DOMException('Request cancelled', 'AbortError');

function invalidateCloudSaveListing() {
  privateReads.delete('v1/me/cloud-saves');
  cloudSaveListing = undefined;
}

function sharedRead<T>(pending: Map<string, SharedRead<T>>, key: string, load: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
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

export function cancelAccountRequests() {
  privateReads.clear();
  cloudSaveListing = undefined;
  cloudSaveOwner = undefined;
  for (const controller of activeRequests) controller.abort();
}

export class AccountRequestError extends Error {
  constructor(
    public readonly code: string,
    public readonly status?: number,
  ) {
    super(code);
    this.name = 'AccountRequestError';
  }
}

export function mailCaptchaError(cause: unknown) {
  if (!(cause instanceof AccountRequestError)) return;
  if (cause.code === 'CAPTCHA_INVALID') return 'account.captchaInvalid' as const;
  if (cause.code === 'CAPTCHA_UNAVAILABLE') return 'account.captchaUnavailable' as const;
}

export function accountInputError(cause: unknown) {
  if (!(cause instanceof AccountRequestError)) return;
  if (cause.code === 'WEAK_PASSWORD') return 'account.passwordWeak' as const;
  if (cause.code === 'PASSWORD_TOO_SHORT') return 'account.passwordLength' as const;
  if (cause.code === 'PASSWORD_TOO_LONG') return 'account.passwordTooLong' as const;
  if (cause.code === 'DISPOSABLE_EMAIL') return 'account.disposableEmail' as const;
}

function accountErrorCode(value: unknown) {
  if (!value || typeof value !== 'object') return 'ACCOUNT_REQUEST_FAILED';
  const record = value as Record<string, unknown>;
  const nested =
    record.error && typeof record.error === 'object' ? (record.error as Record<string, unknown>) : undefined;
  const code = record.code ?? nested?.code;
  return typeof code === 'string' && /^[A-Z0-9_]+$/.test(code) ? code : 'ACCOUNT_REQUEST_FAILED';
}

async function probeAccountOrigin(origin: string, signal: AbortSignal): Promise<AccountReady | null> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, {once: true});
  if (signal?.aborted) controller.abort();
  const timeout = setTimeout(abort, import.meta.env?.DEV ? 15000 : 3500);
  try {
    const response = await fetch(`${origin}/api/ready`, {
      credentials: 'include', cache: 'no-store', signal: controller.signal,
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (data?.ready !== true) return null;
    const region = response.headers.get('X-Eagler-Account-Route');
    return {origin, region: region === 'direct' || region === 'edge' ? region : undefined,
      mailCaptcha: data.mailCaptcha === true};
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

function accountReady(origin: string, signal?: AbortSignal): Promise<AccountReady | null> {
  if (signal?.aborted) return Promise.reject(cancelRead());
  const cached = readyOrigins.get(origin);
  if (cached && cached.until > Date.now()) return Promise.resolve(cached.value);
  return sharedRead(readiness, origin, async probeSignal => {
    const value = await probeAccountOrigin(origin, probeSignal);
    if (value && !probeSignal.aborted) readyOrigins.set(origin, {value, until:Date.now() + readinessTtlMs});
    return value;
  }, signal);
}

async function selectAccountEndpoint(signal?: AbortSignal) {
  const origins = configuredAccountOrigins();
  if (!origins) return accountReady('', signal);
  const {edge, direct} = origins;
  let siteReady: ReturnType<typeof accountReady> | undefined;
  if (accountRegion === 'direct') {
    siteReady = accountReady(direct, signal);
    const ready = await siteReady;
    return ready ?? accountReady('', signal);
  }
  if (accountRegion === 'edge') {
    const ready = await accountReady(edge, signal);
    if (ready?.region === 'direct') {
      accountRegion = 'direct';
      return (await accountReady(direct, signal)) ?? accountReady('', signal);
    }
    if (ready) return ready;
    const fallback = await accountReady(direct, signal);
    if (fallback?.region === 'direct') {
      accountRegion = 'direct';
      return fallback;
    }
    return fallback;
  }

  // The overseas site itself may be served by Cloudflare and have no same-origin API.
  siteReady = accountReady(direct, signal);
  const edgeReady = accountReady(edge, signal);
  const first = await Promise.any([siteReady, edgeReady].map(async probe => {
    const ready = await probe;
    if (!ready) throw new Error('Account ingress unavailable');
    return ready;
  })).catch(() => null);
  accountRegion = first?.region;
  if (accountRegion === 'direct') return (await siteReady) ?? accountReady('', signal);
  return (await edgeReady) ?? (await siteReady) ?? accountReady('', signal);
}

function profileMediaKey(path: string, query?: string) {
  const username = publicProfileMediaPath.exec(path)?.[1];
  return username && (path.endsWith('?media=urls') && !query || query === 'media=urls' && !path.includes('?'))
    ? username.toLowerCase() : undefined;
}

export function cachedPublicProfile<T>(username: string): T | undefined {
  loadProfileSnapshots();
  return publicProfileCache.get(username.toLowerCase())?.value as T | undefined;
}

function loadProfileSnapshots() {
  if (profileSnapshotsLoaded || typeof window === 'undefined') return;
  profileSnapshotsLoaded = true;
  try {
    const entries: unknown = JSON.parse(sessionStorage.getItem(profileSnapshotStorage) || '[]');
    if (!Array.isArray(entries)) return;
    for (const [key, entry] of entries.slice(-publicProfileCacheSize)) {
      if (typeof key !== 'string' || !entry?.value || typeof entry.value !== 'object' ||
          !Number.isFinite(entry.fetchedAt) || Date.now() - entry.fetchedAt > profileSnapshotMaxAge) continue;
      // Render the saved profile immediately, then validate it on this page.
      publicProfileCache.set(key, {value: entry.value, fetchedAt: entry.fetchedAt, until: 0});
    }
  } catch {}
}

function persistProfileSnapshots() {
  if (profileSnapshotWritePending) return;
  profileSnapshotWritePending = true;
  queueMicrotask(() => {
    profileSnapshotWritePending = false;
    try {
      const entries = [...publicProfileCache].filter(([, entry]) => Date.now() - entry.fetchedAt <= profileSnapshotMaxAge &&
        JSON.stringify(entry.value).length <= 12_288);
      sessionStorage.setItem(profileSnapshotStorage, JSON.stringify(entries));
    } catch {}
  });
}

export function subscribePublicProfile(username: string, update: () => void) {
  const key = username.toLowerCase();
  const listener = (event: Event) => {if ((event as CustomEvent<string>).detail === key) update();};
  window.addEventListener(profileSnapshotChanged, listener);
  return () => window.removeEventListener(profileSnapshotChanged, listener);
}

function publishProfileSnapshot(key: string, value: unknown) {
  publicProfileCache.delete(key);
  if (value !== undefined) {
    if (publicProfileCache.size >= publicProfileCacheSize) {
      const oldest = publicProfileCache.keys().next().value;
      if (oldest !== undefined) publicProfileCache.delete(oldest);
    }
    const fetchedAt = Date.now();
    publicProfileCache.set(key, {value, fetchedAt, until: fetchedAt + publicProfileMaxAge});
  }
  persistProfileSnapshots();
  window.dispatchEvent(new CustomEvent(profileSnapshotChanged, {detail: key}));
}

export const publicProfileChanged = 'account-profile-change';

export function notifyPublicProfileChange(username: string, broadcast = true) {
  const key = username.toLowerCase();
  const entry = publicProfileCache.get(key);
  if (entry) entry.until = 0;
  publicProfiles.get(key)?.controller.abort();
  publicProfiles.delete(key);
  window.dispatchEvent(new CustomEvent(publicProfileChanged, {detail: key}));
  if (broadcast) {
    try {localStorage.setItem(publicProfileChanged, JSON.stringify({username: key, time: Date.now()}));} catch {}
  }
}

if (typeof window !== 'undefined') window.addEventListener('storage', event => {
  if (event.key !== publicProfileChanged || !event.newValue) return;
  try {
    const {username} = JSON.parse(event.newValue);
    if (typeof username === 'string') notifyPublicProfileChange(username, false);
  } catch {}
});

export async function accountRequest<T = unknown>(path: string, body?: Record<string, unknown> | FormData, options: RequestOptions = {}): Promise<T> {
  const profileQuery = options.query?.toString();
  const publicProfile = body === undefined && (!profileQuery || profileQuery === 'media=urls') &&
    !options.responseType && publicProfileMediaPath.test(path);
  const mediaKey = publicProfile ? profileMediaKey(path, profileQuery) : undefined;
  if (mediaKey) {
    loadProfileSnapshots();
    const cached = publicProfileCache.get(mediaKey);
    if (!options.signal?.aborted && !options.fresh && cached && cached.until > Date.now()) return cached.value as T;
    return sharedRead(publicProfiles, mediaKey, async signal => {
      try {
        const value = await sendAccountRequest(path, undefined, {...options, signal, anonymous:true});
        if (typeof window !== 'undefined' && !signal.aborted) publishProfileSnapshot(mediaKey, value);
        return value;
      } catch (cause) {
        if (typeof window !== 'undefined' && !signal.aborted && cause instanceof AccountRequestError && cause.status === 404)
          publishProfileSnapshot(mediaKey, undefined);
        throw cause;
      }
    }, options.signal) as Promise<T>;
  }
  if (publicProfile && !options.fresh) {
    const key = path.toLowerCase() + (profileQuery ? '?' + profileQuery : '');
    return sharedRead(publicProfiles, key, signal => sendAccountRequest(path, undefined,
      {...options, signal, anonymous:true}), options.signal) as Promise<T>;
  }
  const cloudSaveWrite = body !== undefined && path.startsWith('v1/me/cloud-saves/');
  if (cloudSaveWrite) invalidateCloudSaveListing();
  if (body === undefined && path === 'v1/me/cloud-saves' && !options.query && !options.responseType && !options.anonymous) {
    if (options.cacheOwner && options.cacheOwner !== cloudSaveOwner) {
      invalidateCloudSaveListing();
      cloudSaveOwner = options.cacheOwner;
    }
    if (!options.signal?.aborted && options.fresh === false && cloudSaveListing && cloudSaveListing.until > Date.now())
      return cloudSaveListing.value as T;
    return sharedRead(privateReads, path, async signal => {
      const value = await performAccountRequest(path, undefined, {...options, signal});
      if (!signal.aborted && privateReads.get(path)?.controller.signal === signal)
        cloudSaveListing = {value, until: Date.now() + cloudSaveListingMaxAge};
      return value;
    }, options.signal) as Promise<T>;
  }
  try {
    return await performAccountRequest<T>(path, body, {...options, anonymous: body === undefined && (publicProfile || options.anonymous)});
  } finally {
    if (cloudSaveWrite) invalidateCloudSaveListing();
  }
}

async function performAccountRequest<T>(path: string, body: Record<string, unknown> | FormData | undefined, options: RequestOptions): Promise<T> {
  const anonymous = body === undefined && options.anonymous;
  const controller = new AbortController();
  const abort = () => controller.abort();
  options.signal?.addEventListener('abort', abort, {once: true});
  if (options.signal?.aborted) controller.abort();
  if (!anonymous) activeRequests.add(controller);
  try {
    const result = await sendAccountRequest<T>(path, body, {...options, anonymous, signal: controller.signal});
    if (controller.signal.aborted) throw new DOMException('Request cancelled', 'AbortError');
    return result;
  } finally {
    activeRequests.delete(controller);
    options.signal?.removeEventListener('abort', abort);
  }
}

async function sendAccountRequest<T>(path: string, body: Record<string, unknown> | FormData | undefined, options: RequestOptions): Promise<T> {
  if (!accountsEnabled) throw new AccountRequestError('ACCOUNT_FEATURE_DISABLED');
  const [pathname = '', query, ...extra] = path.split('?');
  const segments = pathname.split('/');
  if (
    !/^[a-z0-9._/-]+$/i.test(pathname) ||
    pathname.startsWith('/') ||
    extra.length > 0 ||
    (query !== undefined && !/^[a-z0-9._%&=~+*-]*$/i.test(query)) ||
    segments.some((segment) => !segment || segment === '.' || segment === '..')
  )
    throw new AccountRequestError('ACCOUNT_REQUEST_FAILED');
  const endpoint = await selectAccountEndpoint(options.signal);
  if (options.signal?.aborted) throw new DOMException('Request cancelled', 'AbortError');
  if (!endpoint) throw new AccountRequestError('ACCOUNT_API_UNAVAILABLE');
  const {origin, mailCaptcha} = endpoint;
  if (options.emailCaptcha && mailCaptcha) {
    if (!body || body instanceof FormData) throw new AccountRequestError('ACCOUNT_REQUEST_FAILED');
    try {
      const captchaToken = await openMailCaptcha(origin, options.signal);
      body = {...body, captchaToken};
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      throw new AccountRequestError('CAPTCHA_UNAVAILABLE');
    }
  }
  try {
    if (options.checkSession) {
      // A normal GET may fall back to a different origin than this write.
      const session = await fetchAccount<AccountSessionData | null>(origin, 'auth/get-session', undefined, {
        signal: options.signal, timeoutMs: 2500,
      }).catch(error => {
        if (!(error instanceof AccountRequestError) || error.status === 401 || error.status === 429) throw error;
        throw new AccountRequestError('ACCOUNT_API_UNAVAILABLE');
      });
      if (options.signal?.aborted || !options.checkSession(session)) throw cancelRead();
    }
    return await fetchAccount<T>(origin, path, body, options);
  } catch (error) {
    if (error instanceof AccountRequestError && error.code === 'ACCOUNT_API_UNAVAILABLE') readyOrigins.delete(origin);
    const origins = configuredAccountOrigins();
    // A write can reach the server even when the client never sees the response.
    if (!origins || origin !== origins.edge || body !== undefined || !(error instanceof AccountRequestError)
      || error.code !== 'ACCOUNT_API_UNAVAILABLE' || !await accountReady(origins.direct, options.signal)) throw error;
    return fetchAccount<T>(origins.direct, path, body, options);
  }
}

async function fetchAccount<T>(origin: string, path: string, body: Record<string, unknown> | FormData | undefined, options: RequestOptions): Promise<T> {
  const hasBody = body !== undefined;
  const controller = new AbortController(), abort = () => controller.abort();
  options.signal?.addEventListener('abort', abort, {once: true});
  if (options.signal?.aborted) controller.abort();
  const timeout = setTimeout(abort, options.timeoutMs ?? 20000);
  try {
    const multipart = body instanceof FormData;
    const query = options.query?.toString();
    const response = await fetch(`${origin}/api/${path}${query ? '?' + query : ''}`, {
      credentials: options.anonymous ? 'omit' : 'include',
      cache: 'no-store',
      method: hasBody ? 'POST' : 'GET',
      headers: hasBody && !multipart ? {'Content-Type': 'application/json'} : undefined,
      body: hasBody ? multipart ? body : JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const transient = transientStatuses.has(response.status);
    if (transient && (response.status !== 503 || !options.emailCaptcha))
      throw new AccountRequestError('ACCOUNT_API_UNAVAILABLE', response.status);
    if (response.ok && options.responseType === 'blob') return await response.blob() as T;
    let data: unknown;
    try {data = await response.json();}
    catch {
      if (transient) throw new AccountRequestError('ACCOUNT_API_UNAVAILABLE', response.status);
      throw new AccountRequestError(response.ok ? 'ACCOUNT_RESPONSE_INVALID' : 'ACCOUNT_REQUEST_FAILED', response.status);
    }
    if (transient && accountErrorCode(data) !== 'CAPTCHA_UNAVAILABLE')
      throw new AccountRequestError('ACCOUNT_API_UNAVAILABLE', response.status);
    if (!response.ok) throw new AccountRequestError(accountErrorCode(data), response.status);
    if (origin && (path.endsWith('?media=urls') || options.query?.get('media') === 'urls') && data && typeof data === 'object' && 'media' in data) {
      const media = data.media;
      if (media && typeof media === 'object') {
        for (const kind of ['avatar', 'cover'] as const) {
          const fields = media as Record<string, unknown>;
          const value = fields[kind];
          if (typeof value === 'string' && /^\/api\/v1\/profiles\/[\w.-]+\/media\/(avatar|cover)\/[a-f0-9]{32}$/.test(value))
            fields[kind] = origin + value;
        }
      }
    }
    return data as T;
  } catch (error) {
    if (options.signal?.aborted) throw new DOMException('Request cancelled', 'AbortError');
    if (error instanceof AccountRequestError) throw error;
    throw new AccountRequestError(hasBody ? 'ACCOUNT_REQUEST_FAILED' : 'ACCOUNT_API_UNAVAILABLE');
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', abort);
  }
}
