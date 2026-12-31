import {useAccountAssetUrl} from '../../services/account-route';
import {useRef, useState, type ComponentProps, type ReactNode} from 'react';
import {usePublicProfile} from '../../services/public-profile';
import defaultAvatar from '../../assets/default-avatar.png?url';

export function AccountAvatar({src:source, alt='', loading, fallback}: {
  src?: string; alt?: string; loading?: 'lazy' | 'eager'; fallback?: ReactNode;
}) {
  const accountAssetUrl = useAccountAssetUrl();
  const src = source && accountAssetUrl(source);
  const [failed,setFailed] = useState<string>();
  const [loaded,setLoaded] = useState<string>();
  const available = src && src !== failed;
  return <span className="account-avatar">
    {(!available || src !== loaded) && fallback}
    {!available && !fallback &&
      <img className="account-avatar-default" src={defaultAvatar} alt={alt} loading={loading} decoding="async"/>}
    {available && <img crossOrigin="anonymous" src={src} alt={alt} loading={loading} decoding="async"
      onLoad={() => setLoaded(src)} onError={() => setFailed(src)}/>}
  </span>;
}

export function PublicAccountAvatar({username, loading, className, ...props}: Omit<ComponentProps<typeof AccountAvatar>, 'src'> & {username?: string | null; className?: string}) {
  const element = useRef<HTMLSpanElement>(null);
  const profile = usePublicProfile(username, loading === 'lazy' ? element : undefined);
  return <span ref={element} className={className}><AccountAvatar key={username} {...props}
    src={profile?.media?.avatar || profile?.details?.avatar} loading={loading}/></span>;
}
