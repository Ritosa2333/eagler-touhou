import {useContext, useState, type ComponentPropsWithoutRef} from 'react';
import {Link} from 'react-router';
import type {RoomAccountProfile} from '../../../src/launcher/room-account-profile.mts';
import {withUiLanguage} from '../../../src/launcher/i18n.mts';
import {useLocale} from '../../i18n';
import {accountsEnabled} from '../../release-features';
import {RatingCardsContext} from '../../services/ratings';
import {PlayerAvatarCard} from '../launcher/PlayerProfileCard';
import './participant-avatar.css';

export function ParticipantAvatar({
  profile, name, className, children, role, navigateOnClick, ...props
}: ComponentPropsWithoutRef<'span'> & {profile?: RoomAccountProfile; name: string; navigateOnClick?: boolean}) {
  const {locale, t} = useLocale();
  const cards = useContext(RatingCardsContext);
  const [failed, setFailed] = useState('');
  const [loaded, setLoaded] = useState('');
  if (!accountsEnabled || !profile) return <span className={className} role={role} {...props}>{children}</span>;
  const username = encodeURIComponent(profile.username);
  const url = profile.avatar ? '/api/v1/profiles/' + username + '/avatar/' + profile.avatar : '';
  const label = t('room.viewProfile', {name: name || profile.username});
  const description = props['aria-label'] ? label + ' | ' + props['aria-label'] : label;
  const ratingCard = cards && (cards[profile.username.toLowerCase()] ?? null);
  return <PlayerAvatarCard username={profile.username} name={name || profile.username} avatar={url || undefined} ratingCard={ratingCard}
    navigateOnClick={navigateOnClick}>
  <Link {...props} className={className ? className + ' participant-avatar' : 'participant-avatar'} data-registered="true"
    to={withUiLanguage('/u/' + username, locale)} target="_blank" rel="noopener" discover="none"
    aria-label={description} title={label}>
    {(!url || failed === url || loaded !== url) && children}
    {url && failed !== url && <img className="participant-avatar-image" src={url} alt="" loading="lazy" decoding="async"
      width={64} height={64} onLoad={() => setLoaded(url)} onError={() => setFailed(url)}/>}
  </Link></PlayerAvatarCard>;
}
