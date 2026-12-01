import {AccountRequestError} from './account-client';
import {validMessageUsername} from './launcher-messages';
import {fetchPublicProfile, type PublicProfileSummary} from './public-profile';

export type SearchPlayer = {username: string; nickname: string; country?: string};

export async function searchPlayers(query: string, friends: SearchPlayer[], signal: AbortSignal): Promise<SearchPlayer[]> {
  const term = query.trim().toLowerCase();
  if (!term) return [];
  const exact = term.startsWith('@');
  const username = exact ? term.slice(1) : term;
  const matches = exact ? [] : friends.filter(friend =>
    friend.nickname.toLowerCase().includes(term) || friend.username.toLowerCase().includes(term));
  const known = friends.find(friend => friend.username.toLowerCase() === username);
  if (known) return [known, ...matches.filter(friend => friend !== known)];
  if (matches.length || !validMessageUsername(username)) return matches;
  try {
    const profile = await fetchPublicProfile<PublicProfileSummary & {username: string}>(username, signal);
    return [{username: profile.username, nickname: profile.nickname,
      country: profile.regionCode || profile.countryCode || undefined}];
  } catch (error) {
    if (error instanceof AccountRequestError && error.status === 404) return matches;
    throw error;
  }
}
