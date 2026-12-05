import {CompetitionContext} from '../../models/competition-context';
import {competitiveGames,competitionCharacterName,type CompetitiveGame} from '../../models/competitive-games';
import {useLocale} from '../../i18n';
import {type CSSProperties, useState, useContext} from 'react';
import {useHref} from 'react-router';
import './th09-character-portrait.css';

// Face crop center (x, y) and side length in the 256px source portraits, by character ID.
const th09AvatarCrops = [
  [100, 104, 132], [104, 116, 140], [125, 82, 126], [114, 107, 130],
  [111, 112, 144], [107, 110, 134], [92, 126, 130], [74, 105, 132],
  [86, 93, 132], [111, 86, 126], [150, 90, 128], [139, 89, 130],
  [131, 79, 136], [137, 76, 134], [134, 105, 132], [138, 107, 134],
];

export function CharacterPortrait({character,game:explicit}: {character:number;game?:CompetitiveGame}) {
  const context=useContext(CompetitionContext),game=explicit??context;
  const source = useHref(`/assets/${game}-portraits/${character}.webp`);
  const [failed, setFailed] = useState<string>();
  if (!competitiveGames[game].ratings || source === failed) return null;
  return <img className="th09-character-portrait" src={source} alt="" width={256} height={256}
    loading="lazy" decoding="async" onError={() => setFailed(source)} />;
}

export function CharacterAvatar({character,game:explicit}: {character:number;game?:CompetitiveGame}) {
  const context=useContext(CompetitionContext),game=explicit??context,{t}=useLocale();
  if (!competitiveGames[game].ratings) {
    const name = competitionCharacterName(game,character,t);
    return <span className="th09-character-avatar" title={name}>{name.slice(0,1)}</span>;
  }
  const [x, y, side] = game === 'th09' ? th09AvatarCrops[character] : [128, 128, 256];
  const crop = {
    '--th09-crop-size': `${256 / side * 100}%`,
    '--th09-crop-left': `${50 - x / side * 100}%`,
    '--th09-crop-top': `${50 - y / side * 100}%`,
  } as CSSProperties;
  return <span className="th09-character-avatar" style={crop} aria-hidden="true">
    <CharacterPortrait game={game} character={character} />
  </span>;
}
