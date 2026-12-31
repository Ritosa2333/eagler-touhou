import type {GameId} from '../../src/contracts/product-catalog.mts';
import type {UiMessageKey} from '../../src/launcher/i18n.mts';

type Shot = {character: number; shot: number};
type Detail = {summary: UiMessageKey; label: UiMessageKey};
type Note = {summary: UiMessageKey; label?: UiMessageKey; coop?: UiMessageKey; secondary?: Detail};
type Shots = Partial<Record<`${number}:${number}`, Note>>;

// Wiki references describe the original games. Co-op notes follow content/MULTIPLAYER.md.
const guides: Partial<Record<GameId, Shots>> = {
  // https://thbwiki.cc/东方灵异传
  th01: {
    '0:0': {summary: 'room.loadoutGuide.th01.reimu'},
  },
  // https://thbwiki.cc/东方封魔录
  th02: {
    '0:0': {summary: 'room.loadoutGuide.th02.fast'},
    '0:1': {summary: 'room.loadoutGuide.th02.balanced'},
    '0:2': {summary: 'room.loadoutGuide.th02.slow'},
  },
  // https://thbwiki.cc/东方幻想乡
  th04: {
    '0:0': {summary: 'room.loadoutGuide.th04.reimuA'},
    '0:1': {summary: 'room.loadoutGuide.th04.reimuB'},
    '1:0': {summary: 'room.loadoutGuide.th04.marisaA'},
    '1:1': {summary: 'room.loadoutGuide.th04.marisaB'},
  },
  // https://thbwiki.cc/东方怪绮谈
  th05: {
    '0:0': {summary: 'room.loadoutGuide.th05.reimu'},
    '1:0': {summary: 'room.loadoutGuide.th05.marisa'},
    '2:0': {summary: 'room.loadoutGuide.th05.mima'},
    '3:0': {summary: 'room.loadoutGuide.th05.yuuka'},
  },
  // https://thbwiki.cc/游戏攻略/STG机体说明/东方红魔乡
  th06: {
    '0:0': {summary: 'room.loadoutGuide.th06.reimuA'},
    '0:1': {summary: 'room.loadoutGuide.th06.reimuB'},
    '1:0': {summary: 'room.loadoutGuide.th06.marisaA'},
    '1:1': {summary: 'room.loadoutGuide.th06.marisaB'},
  },
  // https://thbwiki.cc/游戏攻略/STG机体说明/东方妖妖梦
  th07: {
    '0:0': {summary: 'room.loadoutGuide.th07.reimuA'},
    '0:1': {summary: 'room.loadoutGuide.th07.reimuB'},
    '1:0': {summary: 'room.loadoutGuide.th07.marisaA'},
    '1:1': {summary: 'room.loadoutGuide.th07.marisaB'},
    '2:0': {summary: 'room.loadoutGuide.th07.sakuyaA'},
    '2:1': {summary: 'room.loadoutGuide.th07.sakuyaB'},
  },
  // https://thbwiki.cc/游戏攻略/STG机体说明/东方风神录
  th10: {
    '0:0': {summary: 'room.loadoutGuide.th10.reimuA'},
    '0:1': {summary: 'room.loadoutGuide.th10.reimuB'},
    '0:2': {summary: 'room.loadoutGuide.th10.reimuC'},
    '1:0': {summary: 'room.loadoutGuide.th10.marisaA'},
    '1:1': {summary: 'room.loadoutGuide.th10.marisaB'},
    '1:2': {summary: 'room.loadoutGuide.th10.marisaC'},
  },
  // https://thbwiki.cc/游戏攻略/STG机体说明/东方星莲船
  th12: {
    '0:0': {summary: 'room.loadoutGuide.th12.reimuA'},
    '0:1': {summary: 'room.loadoutGuide.th12.reimuB'},
    '1:0': {summary: 'room.loadoutGuide.th12.marisaA'},
    '1:1': {summary: 'room.loadoutGuide.th12.marisaB'},
    '2:0': {summary: 'room.loadoutGuide.th12.sanaeA'},
    '2:1': {summary: 'room.loadoutGuide.th12.sanaeB'},
  },
  // https://thbwiki.cc/游戏攻略/STG机体说明/东方神灵庙
  th13: {
    '0:0': {summary: 'room.loadoutGuide.th13.reimu'},
    '1:0': {summary: 'room.loadoutGuide.th13.marisa'},
    '2:0': {summary: 'room.loadoutGuide.th13.sanae'},
    '3:0': {summary: 'room.loadoutGuide.th13.youmu'},
  },
  // https://thbwiki.cc/游戏攻略/STG机体说明/东方辉针城
  th14: {
    '0:0': {summary: 'room.loadoutGuide.th14.reimuA'},
    '0:1': {summary: 'room.loadoutGuide.th14.reimuB'},
    '1:0': {summary: 'room.loadoutGuide.th14.marisaA'},
    '1:1': {summary: 'room.loadoutGuide.th14.marisaB'},
    '2:0': {summary: 'room.loadoutGuide.th14.sakuyaA'},
    '2:1': {summary: 'room.loadoutGuide.th14.sakuyaB'},
  },
  // https://thbwiki.cc/游戏攻略/STG机体说明/东方绀珠传
  th15: {
    '0:0': {summary: 'room.loadoutGuide.th15.reimu'},
    '1:0': {summary: 'room.loadoutGuide.th15.marisa'},
    '2:0': {summary: 'room.loadoutGuide.th15.sanae'},
    '3:0': {summary: 'room.loadoutGuide.th15.reisen'},
  },
  // https://thbwiki.cc/游戏攻略/STG机体说明/东方永夜抄
  th08: {
    '0:0': {summary: 'room.loadoutGuide.th08.reimuYukari'},
    '1:0': {summary: 'room.loadoutGuide.th08.marisaAlice'},
    '2:0': {summary: 'room.loadoutGuide.th08.sakuyaRemilia'},
    '3:0': {summary: 'room.loadoutGuide.th08.youmuYuyuko'},
    '4:0': {summary: 'room.loadoutGuide.th08.reimu'},
    '5:0': {summary: 'room.loadoutGuide.th08.yukari'},
    '6:0': {summary: 'room.loadoutGuide.th08.marisa'},
    '7:0': {summary: 'room.loadoutGuide.th08.alice'},
    '8:0': {summary: 'room.loadoutGuide.th08.sakuya'},
    '9:0': {summary: 'room.loadoutGuide.th08.remilia'},
    '10:0': {summary: 'room.loadoutGuide.th08.youmu'},
    '11:0': {summary: 'room.loadoutGuide.th08.yuyuko'},
  },
  // https://thbwiki.cc/游戏攻略/STG机体说明/东方地灵殿
  th11: {
    '0:0': {summary: 'room.loadoutGuide.th11.reimuA'},
    '0:1': {summary: 'room.loadoutGuide.th11.reimuB'},
    '0:2': {summary: 'room.loadoutGuide.th11.reimuC'},
    '1:0': {summary: 'room.loadoutGuide.th11.marisaA', coop: 'room.loadoutGuide.th11.marisaA.coop'},
    '1:1': {summary: 'room.loadoutGuide.th11.marisaB'},
    '1:2': {summary: 'room.loadoutGuide.th11.marisaC', coop: 'room.loadoutGuide.th11.marisaC.coop'},
  },
};

const th16Characters: readonly Detail[] = [
  {label: 'multiplayer.character.reimu', summary: 'room.loadoutGuide.th16.reimu'},
  {label: 'multiplayer.loadout.cirno', summary: 'room.loadoutGuide.th16.cirno'},
  {label: 'multiplayer.support.th11_aya', summary: 'room.loadoutGuide.th16.aya'},
  {label: 'multiplayer.character.marisa', summary: 'room.loadoutGuide.th16.marisa'},
];
const th16Seasons: readonly Detail[] = [
  {label: 'multiplayer.season.th16_spring', summary: 'room.loadoutGuide.th16.spring'},
  {label: 'multiplayer.season.th16_summer', summary: 'room.loadoutGuide.th16.summer'},
  {label: 'multiplayer.season.th16_autumn', summary: 'room.loadoutGuide.th16.autumn'},
  {label: 'multiplayer.season.th16_winter', summary: 'room.loadoutGuide.th16.winter'},
];
const th16ExtraDifficulty = 4;
const th16Doyou: Detail = {label: 'multiplayer.season.th16_doyou', summary: 'room.loadoutGuide.th16.doyou'};

export function fixedSeason(game: GameId, difficulty: number | undefined) {
  return game === 'th16' && difficulty === th16ExtraDifficulty ? th16Doyou : undefined;
}

// https://thbwiki.cc/游戏攻略/STG机体说明/东方鬼形兽
const th17Characters: readonly Detail[] = [
  {label: 'multiplayer.character.th17_reimu', summary: 'room.loadoutGuide.th17.reimu'},
  {label: 'multiplayer.character.th17_marisa', summary: 'room.loadoutGuide.th17.marisa'},
  {label: 'multiplayer.character.th17_youmu', summary: 'room.loadoutGuide.th17.youmu'},
];
const th17Spirits: readonly Detail[] = [
  {label: 'multiplayer.spirit.th17_wolf', summary: 'room.loadoutGuide.th17.wolf'},
  {label: 'multiplayer.spirit.th17_otter', summary: 'room.loadoutGuide.th17.otter'},
  {label: 'multiplayer.spirit.th17_eagle', summary: 'room.loadoutGuide.th17.eagle'},
];

export function loadoutGuide(game: GameId, {character, shot}: Shot, difficulty: number): Note | undefined {
  if (game === 'th16') {
    const season = fixedSeason(game, difficulty) ?? th16Seasons[shot];
    return {...th16Characters[character]!, secondary: season};
  }
  if (game === 'th17') return {...th17Characters[character]!, secondary: th17Spirits[shot]!};
  return guides[game]?.[`${character}:${shot}`];
}
