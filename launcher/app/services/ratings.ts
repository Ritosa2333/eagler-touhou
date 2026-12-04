import {createContext, useEffect, useState} from 'react';
import {z} from 'zod';
import {competitionApi, competitiveGames, ratingSettled, type CompetitiveGame} from '../models/competitive-games';
import {accountsEnabled} from '../release-features';
import {accountRequest} from './account-client';
import {useAccountSession} from './account-session';

const rating = z.object({rating: z.number().int(), interval: z.number().nonnegative(), games: z.number().int().nonnegative(), group: z.number().int().positive()});
const ratingCard = (game:CompetitiveGame) => z.object({
  rating: z.number().int().optional(),
  characters: z.array(z.tuple([z.number().int().min(0).max(competitiveGames[game].characterCount-1), z.number().int()])).max(3),
});
const snapshot = (game:CompetitiveGame) => z.object({sequence: z.number().int(), players: z.record(z.string(), rating),
  cards: z.record(z.string(), ratingCard(game)).optional()});
export type Rating = z.infer<typeof rating>;
export type RatingCard = z.infer<ReturnType<typeof ratingCard>>;
export type RatingCards = Readonly<Record<string, RatingCard>>;
const empty: Readonly<Record<string, Rating>> = Object.freeze(Object.create(null));
const emptyCards: RatingCards = Object.freeze(Object.create(null));
export const RatingCardsContext = createContext<RatingCards | undefined>(undefined);

export function useRatings(game:CompetitiveGame, enabled: boolean, usernames: (string | undefined)[]) {
  const interactive = accountsEnabled && enabled && competitiveGames[game].ratings;
  const {state} = useAccountSession(interactive);
  const ready = interactive && state.status !== 'loading';
  const username = state.status === 'member' ? state.user.username : undefined;
  const roster = [...new Set(usernames.flatMap(name => name ? [name.toLowerCase()] : []))].sort().slice(0, 400).join(',');
  const [data, setData] = useState<{game?:CompetitiveGame; username?: string; players: Readonly<Record<string, Rating>>; cards: RatingCards}>({
    players: empty, cards: emptyCards,
  });
  useEffect(() => {
    if (!ready) return;
    let pending: AbortController | undefined;
    let disposed = false;
    async function refresh() {
      if (pending || document.hidden) return;
      const controller = new AbortController();
      pending = controller;
      try {
        const query = roster ? new URLSearchParams({cards: roster}) : undefined;
        const raw = await accountRequest(competitionApi(game).ratings, undefined, {signal: controller.signal, query});
        const result = snapshot(game).safeParse(raw);
        if (result.success && !disposed) setData({
          game, username,
          players: Object.assign(Object.create(null), result.data.players),
          cards: Object.assign(Object.create(null), result.data.cards),
        });
      } catch { /* Account API and ratings can be deployed independently. */ }
      finally {pending = undefined;}
    }
    void refresh();
    const interval = window.setInterval(refresh, 30_000);
    window.addEventListener(ratingSettled(game), refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      disposed = true;
      pending?.abort();
      window.clearInterval(interval);
      window.removeEventListener(ratingSettled(game), refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [game, ready, roster, username]);
  const current = ready && data.game === game && data.username === username ? data : undefined;
  const players = current?.players ?? empty;
  return {players, mine: username ? players[username] : undefined, cards: current?.cards ?? emptyCards};
}
