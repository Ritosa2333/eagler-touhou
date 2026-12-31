import {useAccountAssetUrl} from '../../services/account-route';
import {CompetitionContext} from '../../models/competition-context';
import {competitionCharacterName,competitiveGames,type CompetitiveGame} from '../../models/competitive-games';
import {PRODUCT_GAMES} from '../../../src/contracts/product-catalog.mts';
import {bookGameArtwork} from './book-artwork';
import {competitionApi} from '../../models/competitive-games';
import {characterRating, ratingPoint} from '../../models/ratings';
import {ArrowUpRight} from 'lucide-react';
import {useEffect, useState, useContext} from 'react';
import {z} from 'zod';
import {withUiLanguage} from '../../../src/launcher/i18n.mts';
import {useLocale} from '../../i18n';
import {normalizeProfileDisplay} from '../../models/profile-display';
import {accountRequest} from '../../services/account-client';
import {usePublicProfile} from '../../services/public-profile';
import type {RatingCard} from '../../services/ratings';
import {Button} from '../../ui/button';
import {AutoHeight} from '../../ui/auto-height';
import {useContentMotion} from '../../ui/use-surface-motion';
import {PlayerCardPopover, type PlayerCardTrigger} from './PlayerCardPopover';
import {AccountAvatar} from './AccountAvatar';
import {ProfileCover} from './ProfileCover';
import {CharacterPortrait} from './CharacterPortrait';
import './player-profile-card.css';

const characterGames = z.object({character:z.number().int().min(0).max(15),games:z.number().int().positive()});
const versusScores = (game:CompetitiveGame)=>z.object({
  ratingHistory:z.array(ratingPoint).optional(),
  characterRatings:z.array(characterRating(game)).optional(),
  characters:z.array(characterGames).optional(),
});
type CharacterRating = z.infer<ReturnType<typeof characterRating>>;
type RatingSummary = {total?: number; characters: CharacterRating[]};
type BoardRating = {rating:number; top_characters?: z.infer<typeof characterGames>[]; character_ratings?: CharacterRating[]};

function favoriteRatedCharacters(scores: CharacterRating[], favorites: z.infer<typeof characterGames>[]) {
  const byCharacter = new Map(scores.map(row=>[row.character,row]));
  return favorites.flatMap(row=>byCharacter.get(row.character) ?? []).slice(0,3);
}

function useRatingSummary(game:CompetitiveGame,username: string | undefined, enabled: boolean) {
  const [result, setResult] = useState<{game:CompetitiveGame;username: string; summary: RatingSummary}>();
  useEffect(() => {
    if (!username || !enabled) return;
    const controller = new AbortController();
    void accountRequest(competitionApi(game).profile(username), undefined,
      {signal:controller.signal, anonymous:true}).then(value => {
      const detail = versusScores(game).safeParse(value).data;
      if (controller.signal.aborted || !detail) return;
      const scores = detail.characterRatings ?? [];
      const favorites = [...(detail.characters ?? scores)].sort((a,b)=>b.games-a.games || a.character-b.character);
      setResult({game,username,summary:{
        total:detail.ratingHistory?.at(-1)?.rating,
        characters:favoriteRatedCharacters(scores,favorites),
      }});
    }).catch(()=>{});
    return () => controller.abort();
  }, [game,username,enabled]);
  return enabled && result?.game===game && result?.username === username ? result?.summary : undefined;
}

export function PlayerProfileCard({username,name,avatar:thumbnail,highResolutionAvatar:fullSize,cover:banner,showRating=true,showTotal=true,boardRating,ratingCard}: {
  username?: string; name: string; avatar?: string; highResolutionAvatar?: string; cover?: string; showRating?: boolean;
  showTotal?: boolean; boardRating?: BoardRating; ratingCard?: RatingCard | null;
}) {
  const {t,locale} = useLocale();
  const game=useContext(CompetitionContext);
  showRating=showRating&&competitiveGames[game].ratings;
  // The public board omits character_ratings when the player hides versus data.
  const scores = boardRating?.character_ratings;
  const favorites = scores && favoriteRatedCharacters(scores, boardRating?.top_characters ?? []);
  const needsDetails = !boardRating || !!scores && (favorites?.length ?? 0) < Math.min(3,scores.length);
  const details = useRatingSummary(game,username,showRating && ratingCard === undefined && needsDetails);
  const characterScores = showRating ? ratingCard?.characters.map(([character,rating])=>({character,rating}))
    ?? details?.characters ?? favorites ?? [] : [];
  const total = showRating && showTotal ? ratingCard?.rating ?? (scores ? boardRating?.rating : details?.total) : undefined;
  const hasScores = total !== undefined || characterScores.length > 0;
  const scoreMotion = useContentMotion<HTMLDivElement>(hasScores ? 'scores' : 'identity');
  const number = new Intl.NumberFormat(locale);
  const accountAssetUrl = useAccountAssetUrl();
  const avatar = thumbnail && accountAssetUrl(thumbnail);
  const highResolutionAvatar = fullSize && accountAssetUrl(fullSize);
  const [decodedAvatar, setDecodedAvatar] = useState<string>();
  useEffect(() => {
    if (!highResolutionAvatar || highResolutionAvatar === avatar) return;
    let active = true;
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.src = highResolutionAvatar;
    void image.decode().then(() => {
      if (active) setDecodedAvatar(highResolutionAvatar);
    }).catch(() => {});
    return () => { active = false; };
  }, [avatar, highResolutionAvatar]);
  return <article className="player-profile-card" aria-label={name}>
    <header className="player-profile-card-identity">
      <ProfileCover className="player-profile-card-cover" src={banner || undefined}/>
      <div className="player-profile-card-avatar">
        <AccountAvatar src={avatar}/>
        {decodedAvatar && decodedAvatar === highResolutionAvatar &&
          <img crossOrigin="anonymous" className="player-profile-card-avatar-detail" src={decodedAvatar} alt=""/>}
      </div>
      <div className="player-profile-card-name"><h3>{name}</h3>{username && <span>@{username}</span>}</div>
      {username && <Button variant="ghost" size="sm" className="player-profile-card-home"
        render={<a href={withUiLanguage('/u/'+encodeURIComponent(username),locale)} target="_blank" rel="noopener"/>}>
        {t('profile.openHome')}<ArrowUpRight aria-hidden="true"/>
      </Button>}
    </header>
    <AutoHeight>
      {hasScores && <div ref={scoreMotion} className="player-profile-card-body">
        <section className="player-profile-card-scores" aria-label={PRODUCT_GAMES[game].title}>
          <div className="player-profile-card-total">
            <img src={bookGameArtwork(game)} alt="" width={24} height={24}/>
            <h4>{PRODUCT_GAMES[game].title} <small>WHR</small></h4>
            {total !== undefined && <strong>{number.format(total)}</strong>}
          </div>
          {characterScores.length > 0 && <ul className="player-profile-card-characters">
            {characterScores.map(item=><li key={item.character}>
              <CharacterPortrait game={game} character={item.character}/>
              <span>{competitionCharacterName(game,item.character,t)}</span><strong>{number.format(item.rating)}</strong>
            </li>)}
          </ul>}
        </section>
      </div>}
    </AutoHeight>
  </article>;
}

function PlayerCardDetails({username,name,avatar,boardRating,ratingCard}: {
  username:string;name:string;avatar?:string;boardRating?:BoardRating;ratingCard?:RatingCard | null;
}) {
  const profile = usePublicProfile(username);
  const visibility = profile && normalizeProfileDisplay(profile.details?.display).visible;
  return <PlayerProfileCard username={username} name={profile?.nickname || name} cover={profile?.media?.cover ?? profile?.details?.cover}
    avatar={avatar || profile?.media?.avatar || profile?.details?.avatar}
    highResolutionAvatar={profile?.media?.avatar || profile?.details?.avatar} boardRating={boardRating} ratingCard={ratingCard}
    showRating={visibility?.versus ?? true} showTotal={visibility?.records ?? !!(boardRating || ratingCard)}/>;
}

export function PlayerAvatarCard({username,name,avatar,boardRating,ratingCard,navigateOnClick,children}: {
  username:string; name:string; avatar?:string; boardRating?:BoardRating; ratingCard?:RatingCard | null;
  navigateOnClick?:boolean; children: PlayerCardTrigger;
}) {
  return <PlayerCardPopover trigger={children} label={name} navigateOnClick={navigateOnClick}>
    <PlayerCardDetails key={username} username={username} name={name} avatar={avatar} boardRating={boardRating} ratingCard={ratingCard}/>
  </PlayerCardPopover>;
}
