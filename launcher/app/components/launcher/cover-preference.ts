import {useSyncExternalStore} from 'react';
import {BOOK_PREFERENCES_EVENT, readBookPreference, writeBookPreference} from './book-preferences';

const key = 'flat-covers';
function subscribe(update: () => void) {
  window.addEventListener('storage', update);
  window.addEventListener(BOOK_PREFERENCES_EVENT, update);
  return () => {
    window.removeEventListener('storage', update);
    window.removeEventListener(BOOK_PREFERENCES_EVENT, update);
  };
}

function current() {
  return readBookPreference<boolean>(key, false, (value): value is boolean => typeof value === 'boolean');
}

export function useFlatCovers() {
  return useSyncExternalStore(subscribe, current, () => true);
}

export function setFlatCovers(flat: boolean) {
  writeBookPreference(key, flat);
}
