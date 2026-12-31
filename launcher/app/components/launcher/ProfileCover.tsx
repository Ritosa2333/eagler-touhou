import {useAccountAssetUrl} from '../../services/account-route';
import {useEffect, useState} from 'react';
import {useHref} from 'react-router';
import './profile-cover.css';

import {PROFILE_DESKTOP_COVER_ASPECT, PROFILE_IMAGE_ASPECT} from '../../services/profile-image';

type CoverProps = {src?: string; className?: string; responsive?: boolean};
const coverRetryDelay = 500;

export function ProfileCover(props: CoverProps) {
  const accountAssetUrl = useAccountAssetUrl();
  const src = props.src && accountAssetUrl(props.src);
  const backgroundUrl = useHref('/assets/launcher-background.webp');
  return <CoverImage key={src} {...props} src={src} backgroundUrl={backgroundUrl}/>;
}

function CoverImage({src: requestedSource, className, responsive, backgroundUrl}: CoverProps & {backgroundUrl: string}) {
  const [wide, setWide] = useState(false);
  const [load, setLoad] = useState<'initial' | 'waiting' | 'retry' | 'failed'>('initial');
  useEffect(() => {
    if (load !== 'waiting') return;
    const retry = setTimeout(() => setLoad('retry'), coverRetryDelay);
    return () => clearTimeout(retry);
  }, [load]);
  const src = load === 'initial' || load === 'retry' ? requestedSource : undefined;
  const image = src || backgroundUrl;
  return <div className={className ? `profile-cover ${className}` : 'profile-cover'}
    data-default={!src || undefined} data-responsive={responsive || undefined} data-wide={src && wide ? true : undefined}
    style={{aspectRatio: PROFILE_IMAGE_ASPECT.cover}}>
    {responsive && src && wide && <img className="profile-cover-backdrop" crossOrigin="anonymous" src={src} alt="" decoding="async"/>}
    <div className="profile-cover-frame">
      <img crossOrigin="anonymous" src={image} alt="" decoding="async" onError={() => {
        if (src) setLoad(load === 'initial' ? 'waiting' : 'failed');
      }} onLoad={event => {
        const {naturalWidth, naturalHeight} = event.currentTarget;
        if (src) setWide(Math.abs(naturalWidth / naturalHeight - PROFILE_DESKTOP_COVER_ASPECT) < .15);
      }} />
    </div>
  </div>;
}
