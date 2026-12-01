import {AccountRequestError} from './account-client';
import {validMessageUsername} from './launcher-messages';
import {fetchPublicProfile, type PublicProfileSummary} from './public-profile';

export type SearchPlayer = {username: string; nickname: string; country?: string};

export async function searchPlayers(query: string, signal: AbortSignal): Promise<SearchPlayer[]> {
  const username = query.trim().replace(/^@/, '').toLowerCase();
  if (!validMessageUsername(username)) return [];
  try {
    const profile = await fetchPublicProfile<PublicProfileSummary & {username: string}>(username, signal);
    return [{username: profile.username, nickname: profile.nickname,
      country: profile.regionCode || profile.countryCode || undefined}];
  } catch (error) {
    if (error instanceof AccountRequestError && error.status === 404) return [];
    throw error;
  }
}
