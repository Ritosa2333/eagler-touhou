import type {GameId, MultiplayerProductConfig} from '../../src/contracts/product-catalog.mts';
import type {UiMessageKey} from '../../src/launcher/i18n.mts';

type Field = NonNullable<MultiplayerProductConfig['loadoutFields']>[number] & {lettered?: boolean};
export type RoomLoadoutFieldConfig = Pick<MultiplayerProductConfig, 'loadouts'> & {loadoutFields?: readonly Field[]};

type Character = {labelKey: UiMessageKey; shots: readonly UiMessageKey[]};
const charactersByGame: Partial<Record<GameId, readonly Character[]>> = {
  th04: [
    {labelKey: 'multiplayer.character.reimu', shots: ['multiplayer.shot.homing', 'multiplayer.shot.spread']},
    {labelKey: 'multiplayer.character.marisa', shots: ['multiplayer.shot.piercing', 'multiplayer.shot.rapid']},
  ],
  th06: [
    {labelKey: 'multiplayer.character.reimu', shots: ['multiplayer.shot.homing', 'multiplayer.shot.forward']},
    {labelKey: 'multiplayer.character.marisa', shots: ['multiplayer.shot.magicMissile', 'multiplayer.shot.laser']},
  ],
  th07: [
    {labelKey: 'multiplayer.character.reimu', shots: ['multiplayer.shot.homing', 'multiplayer.shot.forward']},
    {labelKey: 'multiplayer.character.marisa', shots: ['multiplayer.shot.magicMissile', 'multiplayer.shot.laser']},
    {labelKey: 'multiplayer.character.sakuya', shots: ['multiplayer.shot.lockOn', 'multiplayer.shot.angledKnives']},
  ],
  th10: [
    {labelKey: 'multiplayer.character.reimu', shots: ['multiplayer.shot.homing', 'multiplayer.shot.forward', 'multiplayer.shot.seal']},
    {labelKey: 'multiplayer.character.marisa', shots: ['multiplayer.shot.power', 'multiplayer.shot.piercing', 'multiplayer.shot.options']},
  ],
  th12: [
    {labelKey: 'multiplayer.character.reimu', shots: ['multiplayer.shot.forward', 'multiplayer.shot.homing']},
    {labelKey: 'multiplayer.character.marisa', shots: ['multiplayer.shot.piercing', 'multiplayer.shot.spread']},
    {labelKey: 'multiplayer.character.sanae', shots: ['multiplayer.shot.snake', 'multiplayer.shot.frog']},
  ],
  th14: [
    {labelKey: 'multiplayer.character.reimu', shots: ['multiplayer.shot.gohei', 'multiplayer.shot.needles']},
    {labelKey: 'multiplayer.character.marisa', shots: ['multiplayer.shot.flame', 'multiplayer.shot.magicStar']},
    {labelKey: 'multiplayer.character.sakuya', shots: ['multiplayer.shot.burstKnives', 'multiplayer.shot.straightKnives']},
  ],
  th11: [
    {labelKey: 'multiplayer.character.reimu', shots: ['multiplayer.support.th11_yukari', 'multiplayer.support.th11_suika', 'multiplayer.support.th11_aya']},
    {labelKey: 'multiplayer.character.marisa', shots: ['multiplayer.support.th11_alice', 'multiplayer.support.th11_patchouli', 'multiplayer.support.th11_nitori']},
  ],
};

export function roomLoadoutFieldConfig(game: GameId, config: RoomLoadoutFieldConfig): RoomLoadoutFieldConfig {
  const characters = charactersByGame[game];
  if (!characters) return config;
  return {
    loadoutFields: [
      {labelKey: 'multiplayer.character'},
      game === 'th11'
        ? {labelKey: 'multiplayer.supportCharacter', dependsOn: [0], lettered: true}
        : {labelKey: 'multiplayer.shotType', dependsOn: [0], lettered: true},
    ],
    // Keep the room's existing flat loadout indices and A/B/C shot values.
    loadouts: config.loadouts.map(loadout => {
      const character = loadout.character, shot = loadout.shot;
      const labels = characters[character]!;
      return {...loadout, selection: [
        {value: character, labelKey: labels.labelKey},
        {value: shot, labelKey: labels.shots[shot]!},
      ]};
    }),
  };
}
