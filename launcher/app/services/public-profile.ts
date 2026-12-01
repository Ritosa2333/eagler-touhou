import {useCallback, useEffect, useSyncExternalStore, type RefObject} from 'react';
import {accountRequest, cachedPublicProfile, publicProfileChanged, subscribePublicProfile} from './account-client';

type PublicProfileMedia = {avatar?: string; cover?: string};
export type PublicProfileSummary = {
  nickname: string;
  media?: PublicProfileMedia;
  details?: (PublicProfileMedia & {display?: unknown}) | null;
  countryCode?: string | null;
  regionCode?: string | null;
};

export function fetchPublicProfile<T = PublicProfileSummary>(username: string, signal?: AbortSignal, fresh = false) {
  return accountRequest<T>('v1/profiles/' + encodeURIComponent(username), undefined,
    {query: new URLSearchParams({media: 'urls'}), signal, fresh});
}

export function usePublicProfileSnapshot<T = PublicProfileSummary>(username?: string | null) {
  const subscribe = useCallback((update: () => void) => username
    ? subscribePublicProfile(username, update) : () => {}, [username]);
  const snapshot = useCallback(() => username ? cachedPublicProfile<T>(username) : undefined, [username]);
  return useSyncExternalStore(subscribe, snapshot, () => undefined);
}

export function usePublicProfile(username?: string | null, lazyRoot?: RefObject<HTMLElement | null>) {
  const profile = usePublicProfileSnapshot(username);
  useEffect(() => {
    if (!username) return;
    const key = username.toLowerCase();
    let pending: AbortController | undefined;
    let visible = false;
    const refresh = () => {
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      void fetchPublicProfile(username, controller.signal).catch(() => {});
    };
    const onChange = (event: Event) => {
      if (visible && (!(event instanceof CustomEvent) || event.detail === key)) refresh();
    };
    const onFocus = () => {if (visible) refresh();};
    const node = lazyRoot?.current;
    const observer = node && typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(([entry]) => {
        if (!entry?.isIntersecting) return;
        observer?.disconnect();
        visible = true;
        refresh();
      }, {rootMargin: '120px'}) : undefined;
    if (node && observer) observer.observe(node);
    else {
      visible = true;
      refresh();
    }
    window.addEventListener(publicProfileChanged, onChange);
    window.addEventListener('focus', onFocus);
    return () => {
      pending?.abort(); observer?.disconnect();
      window.removeEventListener(publicProfileChanged, onChange);
      window.removeEventListener('focus', onFocus);
    };
  }, [username, lazyRoot]);
  return profile;
}
