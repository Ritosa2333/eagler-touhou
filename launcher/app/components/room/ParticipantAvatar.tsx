import {useAccountAssetUrl} from '../../services/account-route';
import {useContext, useEffect, useState, type ComponentPropsWithoutRef, type ReactNode} from 'react';
import type {RoomAccountProfile} from '../../../src/launcher/room-account-profile.mts';
import {withUiLanguage} from '../../../src/launcher/i18n.mts';
import {useLocale} from '../../i18n';
import {accountsEnabled} from '../../release-features';
import {RatingCardsContext} from '../../services/ratings';
import {NavigationIcon} from '../launcher/NavigationIcon';
import {AccountAvatar} from '../launcher/AccountAvatar';
import {PlayerAvatarCard} from '../launcher/PlayerProfileCard';
import {roomAvatarDataUrl} from '../../services/profile-image';
import './participant-avatar.css';

const pending = new Map<string, Promise<string>>();
const prefix = 'room-avatar-v1:';

function cachedAvatar(key: string) {
  try {
    const entry = JSON.parse(localStorage.getItem(key) || 'null');
    if (typeof entry?.url === 'string' && typeof entry.data === 'string' &&
        /^data:image\/(webp|jpeg);base64,/.test(entry.data)) return entry as {url:string; data:string};
  } catch {}
}

function loadAvatar(url: string) {
  let task = pending.get(url);
  if (!task) {
    task = fetch(url, {credentials:'omit', cache:'force-cache', signal:AbortSignal.timeout(15000)})
      .then(async response => {
        if (!response.ok) throw new Error('Avatar unavailable');
        const data = await roomAvatarDataUrl(await response.blob());
        const image = new Image();
        image.src = data;
        await image.decode();
        return data;
      }).finally(() => pending.delete(url));
    pending.set(url, task);
  }
  return task;
}

function useRoomAvatar(username: string, url: string) {
  const key = prefix + username;
  const [saved, setSaved] = useState(() => cachedAvatar(key));
  const native = typeof Image === 'undefined' || !Image.prototype.decode || !AbortSignal.timeout;
  useEffect(() => {
    if (!url) {
      try {localStorage.removeItem(key);} catch {}
      setSaved(undefined);
      return;
    }
    if (native || saved?.url === url) return;
    let active = true;
    const refresh = () => {
      void loadAvatar(url).then(data => {
        if (!active) return;
        const entry = {url, data};
        setSaved(entry);
        try {
          const keys = Object.keys(localStorage).filter(name => name.startsWith(prefix));
          if (keys.length >= 128 && !keys.includes(key)) localStorage.removeItem(keys[0]!);
          localStorage.setItem(key, JSON.stringify(entry));
        } catch {}
      }).catch(() => {});
    };
    refresh();
    window.addEventListener('online', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      window.removeEventListener('online', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [key, url, saved?.url, native]);
  return url ? (native ? url : saved?.data) : undefined;
}

type AvatarProps = Omit<ComponentPropsWithoutRef<'span'>, 'children'> & {
  name: string;
  navigateOnClick?: boolean;
  children?: (image: ReactNode) => ReactNode;
};

export function ParticipantAvatar({profile, ...props}: AvatarProps & {profile?: RoomAccountProfile}) {
  if (!accountsEnabled || !profile) {
    const {name, navigateOnClick, children, ...fallback} = props;
    const icon = <NavigationIcon name="profile"/>;
    return <span {...fallback}>{children ? children(icon) : icon}</span>;
  }
  return <MemberAvatar key={profile.username} {...props} profile={profile}/>;
}

function MemberAvatar({
  profile, name, className, children, role, navigateOnClick, ...props
}: AvatarProps & {profile: RoomAccountProfile}) {
  const {locale, t} = useLocale();
  const cards = useContext(RatingCardsContext);
  const username = encodeURIComponent(profile.username);
  const accountAssetUrl = useAccountAssetUrl();
  const url = profile.avatar ? accountAssetUrl('/api/v1/profiles/' + username + '/avatar/' + profile.avatar) : '';
  const src = useRoomAvatar(username, url);
  const label = t('room.viewProfile', {name: name || profile.username});
  const description = props['aria-label'] ? label + ' | ' + props['aria-label'] : label;
  const ratingCard = cards && (cards[profile.username.toLowerCase()] ?? null);
  const image = src ? <img className="participant-avatar-image" crossOrigin="anonymous" src={src} alt=""
    width={64} height={64}/> : <AccountAvatar/>;
  return <PlayerAvatarCard username={profile.username} name={name || profile.username} avatar={src} ratingCard={ratingCard}
    navigateOnClick={navigateOnClick}>
  <a {...props} className={className ? className + ' participant-avatar' : 'participant-avatar'} data-registered="true"
    href={withUiLanguage('/u/' + username, locale)} target="_blank" rel="noopener"
    aria-label={description} title={label}>
    {children ? children(image) : image}
  </a></PlayerAvatarCard>;
}
