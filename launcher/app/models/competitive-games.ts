import {COMPETITIONS} from '../../../common/contracts/competition.mjs';
import {PRODUCT_GAMES} from '../../src/contracts/product-catalog.mts';
import type {Translate,UiMessageKey} from '../i18n';
import {type GameId} from '../../src/contracts/product-catalog.mts';

// Availability follows the account API's registered game stores.
export const competitiveGames = {
  th03: {ratings: true, characterCount: COMPETITIONS.th03.characters},
  th075: {ratings: true, characterCount: COMPETITIONS.th075.characters},
  th09: {ratings: true, characterCount: COMPETITIONS.th09.characters},
  th19: {ratings: false, characterCount: 19},
} as const satisfies Partial<Record<GameId, {ratings:boolean; characterCount:number}>>;
export type CompetitiveGame = keyof typeof competitiveGames;
export const competitiveGameIds = Object.keys(competitiveGames) as CompetitiveGame[];
export function competitionApi(game:CompetitiveGame) {
  return {
    ratings: 'v1/' + game + '/ratings',
    board: 'v1/' + game + '/ratings/board',
    replay:(duel:string,round?:string)=>'v1/'+game+'/duels/'+encodeURIComponent(duel)+'/replays'+(round?'/'+encodeURIComponent(round):''),
    replays:(username:string)=>'v1/profiles/'+encodeURIComponent(username)+'/'+game+'-replays',
    profile: (username:string) => 'v1/profiles/' + encodeURIComponent(username) + '/' + game + '-duels',
  };
}
export type RatedGame = {[Game in CompetitiveGame]: typeof competitiveGames[Game]['ratings'] extends true ? Game : never}[CompetitiveGame];
export const ratedGames = competitiveGameIds.filter((game):game is RatedGame => competitiveGames[game].ratings);
export const ratingSettled = (game:CompetitiveGame) => game + '-rating-settled';
export function competitionCharacterIds(game:CompetitiveGame) {return Array.from({length:competitiveGames[game].characterCount},(_,id)=>id);}
export function competitionCharacterName(game:CompetitiveGame,id:number,t:Translate) {
  if(game in COMPETITIONS)return t((COMPETITIONS[game as RatedGame].characterLabelPrefix+id) as UiMessageKey);
  const loadout=PRODUCT_GAMES[game].multiplayer.loadouts.find(row=>row.character===id);
  return loadout?t(loadout.labelKey as UiMessageKey):t('profile.loadoutNumber',{number:id+1});
}
export function competitionFromSearch(search:URLSearchParams):RatedGame {const value=search.get('game');return ratedGames.find(game=>game===value)??'th09';}
export function competitionCharacterFromSearch(game:CompetitiveGame,search:string){const value=new URLSearchParams(search).get('character')??new URLSearchParams(search).get('loadout');return value!==null&&/^\d+$/.test(value)&&Number(value)<competitiveGames[game].characterCount?Number(value):null;}
export const competitiveGameForProduct=(product:unknown)=>competitiveGameIds.find(game=>product===game+'mp');
export const ratingGameForProduct=(product:unknown)=>ratedGames.find(game=>product===game+'mp');
