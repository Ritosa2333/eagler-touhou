import {th09CharacterLoadout} from '../../src/launcher/th09-room-stats.mjs';
import type {Translate, UiMessageKey} from '../i18n';

export const th09CharacterIds = Array.from({length:16}, (_, index) => index);
export function profileTh09Character(search: string) {
  const params = new URLSearchParams(search);
  const value = params.get('character') ?? params.get('loadout');
  return value !== null && /^(?:[0-9]|1[0-5])$/.test(value) ? Number(value) : null;
}
export function th09CharacterName(character:number, t:Translate) {
  const loadout = th09CharacterLoadout(character);
  return loadout ? t(loadout.labelKey as UiMessageKey) : t('profile.loadoutNumber',{number:character+1});
}
