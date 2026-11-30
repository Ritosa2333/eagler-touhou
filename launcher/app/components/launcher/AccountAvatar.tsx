import {useRef, useState, type ComponentProps, type ReactNode} from 'react';
import {usePublicProfile} from '../../services/public-profile';
import {SiteBrand} from './SiteBrand';

const rootAssetUrl = (path: string) => '/' + path;
export function AccountAvatar({src,alt='',assetUrl=rootAssetUrl,loading,fallback}:{src?:string;alt?:string;assetUrl?:(path:string)=>string;loading?:'lazy'|'eager';fallback?:ReactNode}) {
  const [failed,setFailed] = useState<string>();
  return <span className="account-avatar">{src && src !== failed
    ? <img crossOrigin="anonymous" src={src} alt={alt} loading={loading} decoding="async" onError={() => setFailed(src)}/>
    : fallback ?? <SiteBrand assetUrl={assetUrl}/>}</span>;
}

export function PublicAccountAvatar({username, loading, className, ...props}: Omit<ComponentProps<typeof AccountAvatar>, 'src'> & {username?: string | null; className?: string}) {
  const element = useRef<HTMLSpanElement>(null);
  const profile = usePublicProfile(username, loading === 'lazy' ? element : undefined);
  return <span ref={element} className={className}><AccountAvatar key={username} {...props}
    src={profile?.media?.avatar || profile?.details?.avatar} loading={loading}/></span>;
}
