import {AccountRequestError} from './account-client';
import {validMessageUsername} from './launcher-messages';
import {fetchPublicProfile, type PublicProfileSummary} from './public-profile';

export type SearchPlayer = Pick<PublicProfileSummary, 'nickname' | 'countryCode' | 'regionCode'> & {username: string};

export async function searchPlayers(query: string, signal: AbortSignal): Promise<SearchPlayer[]> {
  const username = query.trim().replace(/^@/, '').toLowerCase();
  if (!validMessageUsername(username)) return [];
  try {
    const profile = await fetchPublicProfile<PublicProfileSummary & {username: string}>(username, signal);
    const {username: name, nickname, regionCode, countryCode} = profile;
    return [{username: name, nickname, regionCode, countryCode}];
  } catch (error) {
    if (error instanceof AccountRequestError && error.status === 404) return [];
    throw error;
  }
}
