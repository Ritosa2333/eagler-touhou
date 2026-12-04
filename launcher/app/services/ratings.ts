import {createContext, useEffect, useMemo, useState} from 'react';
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
export const emptyRatingCards: RatingCards = Object.freeze(Object.create(null));
export const RatingCardsContext = createContext<RatingCards | undefined>(undefined);

export type GameRatings = {players:Readonly<Record<string,Rating>>;mine?:Rating;cards:RatingCards};
const emptyView:GameRatings=Object.freeze({players:empty,cards:emptyRatingCards});
export function useRatingsByGame(games:CompetitiveGame[],enabled:boolean,rosters:Partial<Record<CompetitiveGame,(string|undefined)[]>>) {
  const active=games.filter(game=>competitiveGames[game].ratings).sort();
  const key=active.join(',');
  const rosterKey=JSON.stringify(Object.fromEntries(active.map(game=>[game,[...new Set((rosters[game]??[]).flatMap(name=>name?[name.toLowerCase()]:[]))].sort().slice(0,400).join(',')])));
  const interactive=accountsEnabled&&enabled&&!!key;
  const {state}=useAccountSession(interactive),username=state.status==='member'?state.user.username:undefined;
  const ready=interactive&&state.status!=='loading';
  const [data,setData]=useState<{username?:string;views:Partial<Record<CompetitiveGame,GameRatings>>}>({views:{}});
  useEffect(()=>{
    if(!ready)return;
    const games=key.split(',') as CompetitiveGame[],rosters=JSON.parse(rosterKey) as Record<string,string>;
    const pending=new Map<CompetitiveGame,AbortController>();let disposed=false;
    async function refresh(game:CompetitiveGame){
      if(pending.has(game)||document.hidden)return;
      const controller=new AbortController();pending.set(game,controller);
      try{
        const query=rosters[game]?new URLSearchParams({cards:rosters[game]}):undefined;
        const result=snapshot(game).safeParse(await accountRequest(competitionApi(game).ratings,undefined,{signal:controller.signal,query}));
        if(result.success&&!disposed)setData(current=>{
          const players=Object.assign(Object.create(null),result.data.players);
          return {username,views:{...(current.username===username?current.views:{}),[game]:{players,mine:username?players[username]:undefined,cards:Object.assign(Object.create(null),result.data.cards)}}};
        });
      }catch{/* A transient account failure leaves the current game's snapshot available. */}
      finally{pending.delete(game);}
    }
    const refreshAll=()=>games.forEach(game=>void refresh(game));refreshAll();
    const listeners=games.map(game=>{const listener=()=>void refresh(game);window.addEventListener(ratingSettled(game),listener);return {game,listener};});
    const interval=window.setInterval(refreshAll,30000);document.addEventListener('visibilitychange',refreshAll);
    return ()=>{disposed=true;pending.forEach(controller=>{controller.abort();});window.clearInterval(interval);document.removeEventListener('visibilitychange',refreshAll);listeners.forEach(({game,listener})=>{window.removeEventListener(ratingSettled(game),listener);});};
  },[ready,key,rosterKey,username]);
  return useMemo(()=>Object.fromEntries((key.split(',').filter(Boolean) as CompetitiveGame[]).map(game=>[game,ready&&data.username===username?data.views[game]??emptyView:emptyView])) as Partial<Record<CompetitiveGame,GameRatings>>,[key,ready,data,username]);
}
export function useRatings(game:CompetitiveGame,enabled:boolean,usernames:(string|undefined)[]) {
  return useRatingsByGame([game],enabled,{[game]:usernames})[game]??emptyView;
}
