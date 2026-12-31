import {accountReady, expireAccountRoute} from './account-route';
import {cancelRead, sharedRead, type SharedRead} from './shared-read';
import { accountsEnabled } from '../release-features';
import { openMailCaptcha } from './mail-captcha';

const transientStatuses = new Set([502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 527]);
type RequestOptions = {signal?: AbortSignal; query?: URLSearchParams; responseType?: 'json' | 'blob'; timeoutMs?: number; emailCaptcha?: boolean; anonymous?: boolean; fresh?: boolean; cacheOwner?: string};
const activeRequests = new Set<AbortController>();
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
function invalidateCloudSaveListing() {
  privateReads.delete('v1/me/cloud-saves');
  cloudSaveListing = undefined;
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
  const endpoint = await accountReady(options.signal);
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
    return await fetchAccount<T>(origin, path, body, options);
  } catch (error) {
    if (error instanceof AccountRequestError && (error.code === 'ACCOUNT_API_UNAVAILABLE' || !error.status)) {
      expireAccountRoute(endpoint);
    }
    throw error;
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
      redirect: 'error',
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
