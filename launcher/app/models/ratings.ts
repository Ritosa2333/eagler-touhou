import {z} from 'zod';
import {competitiveGames, type CompetitiveGame} from './competitive-games';

const positive = z.number().int().positive();
export const ratingPoint = z.object({at:z.number().int().nonnegative().max(8.64e15), rating:z.number().int()});
export const rankPoint = z.object({at:z.number().int().nonnegative().max(8.64e15), rank:positive});
export function characterRating(game:CompetitiveGame) {
  return z.object({
    character:z.number().int().min(0).max(competitiveGames[game].characterCount-1), rating:z.number().int(),
    interval:z.number().int().nonnegative(), games:positive, rank:positive.optional(),
    history:z.array(ratingPoint).optional(),
  });
}
export type RatingPoint = z.infer<typeof ratingPoint>;
export type RankPoint = z.infer<typeof rankPoint>;
export type CharacterRating = z.infer<ReturnType<typeof characterRating>>;
