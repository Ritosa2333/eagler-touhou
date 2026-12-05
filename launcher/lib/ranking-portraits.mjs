import {COMPETITIONS} from '../../common/contracts/competition.mjs';

export const rankingPortraitSize = 256;
const fullPortrait = Object.freeze([rankingPortraitSize / 2, rankingPortraitSize / 2, rankingPortraitSize]);

// Face crop center (x, y) and side length in the source portraits, by character ID.
// The TH03 and TH075 files are already cropped.
const atlasCrops = {
  th03: [],
  th075: [],
  th09: [
    [100, 104, 132], [104, 116, 140], [125, 82, 126], [114, 107, 130],
    [111, 112, 144], [107, 110, 134], [92, 126, 130], [74, 105, 132],
    [86, 93, 132], [111, 86, 126], [150, 90, 128], [139, 89, 130],
    [131, 79, 136], [137, 76, 134], [134, 105, 132], [138, 107, 134],
  ],
};
const atlases = new Map(Object.entries(atlasCrops).map(([game, crops]) => [
  game,
  Array.from({length: COMPETITIONS[game].characters}, (_, character) => Object.freeze({
    asset: `assets/${game}-portraits/${character}.webp`,
    avatarCrop: Object.freeze(crops[character] ?? fullPortrait),
  })),
]));
export const rankingPortraitAssets = Object.freeze([...atlases.values()].flatMap(atlas => atlas.map(portrait => portrait.asset)));

/** @param {string} game @param {number} character */
export function rankingPortrait(game, character) {return atlases.get(game)?.[character];}
