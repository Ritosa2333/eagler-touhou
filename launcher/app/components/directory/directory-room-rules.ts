import type {Translate} from '../../i18n';
import type {DirectoryRoom} from '../../services/lobby-directory';
import {multiplayerConfigForProduct} from '../../../src/contracts/product-catalog.mts';

export function directoryRoomKey(room: DirectoryRoom) {
  return room.product + '-' + room.code;
}

export function directoryRoomDifficulty(room: DirectoryRoom) {
  const policy = multiplayerConfigForProduct(room.product);
  return policy?.inGameSelection && room.product !== 'th03mp' ? '' : policy?.difficulties[room.difficulty] ?? '';
}

export function roomHeading(room: DirectoryRoom, t: Translate) {
  const difficulty = directoryRoomDifficulty(room);
  const rules: string[] = [];
  if (room.disableCheatMovement) rules.push(t('lobby.noCheat'));
  if (room.challengeMode) rules.push(t('room.challengeMode'));
  if (room.unrated) rules.push(t('room.unrated'));
  if (room.product === 'th01mp' && room.ballCount !== undefined && room.ballCount !== 2) {
    rules.push(t('room.th01SpecialBalls', {count: room.ballCount}));
  }
  if (room.product === 'th02mp') {
    if (room.disableFocus) rules.push(t('room.th02SpecialFocus'));
    if (room.rapidFire === false) rules.push(t('room.th02NoRapidFire'));
  }
  const standard = !room.roomName && !rules.length;
  const title = room.roomName || (difficulty ? '' : t(standard ? 'directory.standardDuel' : 'directory.group.versus'));
  if (standard) rules.push(t('directory.regularRules'));
  return {title, difficulty, rules, standard};
}
