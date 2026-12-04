import {type GameId} from '../../src/contracts/product-catalog.mts';

// Availability follows the account API's registered game stores.
export const competitiveGames = {
  th03: {ratings: false, characterCount: 9},
  th075: {ratings: false, characterCount: 11},
  th09: {ratings: true, characterCount: 16},
  th19: {ratings: false, characterCount: 19},
} as const satisfies Partial<Record<GameId, {ratings:boolean; characterCount:number}>>;
export type CompetitiveGame = keyof typeof competitiveGames;
export const competitiveGameIds = Object.keys(competitiveGames) as CompetitiveGame[];
export function competitionApi(game:CompetitiveGame) {
  return {
    ratings: 'v1/' + game + '/ratings',
    board: 'v1/' + game + '/ratings/board',
    profile: (username:string) => 'v1/profiles/' + encodeURIComponent(username) + '/' + game + '-duels',
  };
}
export type RatedGame = {[Game in CompetitiveGame]: typeof competitiveGames[Game]['ratings'] extends true ? Game : never}[CompetitiveGame];
export const ratedGames = competitiveGameIds.filter((game):game is RatedGame => competitiveGames[game].ratings);
export const ratingSettled = (game:CompetitiveGame) => game + '-rating-settled';
