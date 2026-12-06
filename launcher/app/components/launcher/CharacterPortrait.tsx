import {CompetitionContext} from '../../models/competition-context';
import {competitionCharacterName,type CompetitiveGame} from '../../models/competitive-games';
import {useLocale} from '../../i18n';
import {type CSSProperties, useState, useContext} from 'react';
import {useHref} from 'react-router';
import {rankingPortrait,rankingPortraitSize} from '../../../lib/ranking-portraits.mjs';
import './th09-character-portrait.css';

function PortraitImage({asset}: {asset:string}) {
  const source = useHref('/' + asset);
  const [failed, setFailed] = useState<string>();
  if (source === failed) return null;
  return <img className="th09-character-portrait" src={source} alt="" width={rankingPortraitSize} height={rankingPortraitSize}
    loading="lazy" decoding="async" onError={() => setFailed(source)} />;
}

export function CharacterPortrait({character,game:explicit}: {character:number;game?:CompetitiveGame}) {
  const context=useContext(CompetitionContext),game=explicit??context;
  const portrait=rankingPortrait(game,character);
  return portrait ? <PortraitImage asset={portrait.asset} /> : null;
}

export function CharacterAvatar({character,game:explicit}: {character:number;game?:CompetitiveGame}) {
  const context=useContext(CompetitionContext),game=explicit??context,{t}=useLocale();
  const portrait=rankingPortrait(game,character);
  if (!portrait) {
    const name = competitionCharacterName(game,character,t);
    return <span className="th09-character-avatar" title={name}>{name.slice(0,1)}</span>;
  }
  const [x, y, side] = portrait.avatarCrop;
  const crop = {
    '--th09-crop-size': `${rankingPortraitSize / side * 100}%`,
    '--th09-crop-left': `${50 - x / side * 100}%`,
    '--th09-crop-top': `${50 - y / side * 100}%`,
  } as CSSProperties;
  return <span className="th09-character-avatar" style={crop} aria-hidden="true">
    <PortraitImage asset={portrait.asset} />
  </span>;
}
