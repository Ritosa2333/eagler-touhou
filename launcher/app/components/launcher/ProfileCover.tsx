import {useAccountAssetUrl} from '../../services/account-route';
import {useEffect, useState} from 'react';
import {useHref} from 'react-router';
import './profile-cover.css';

import {PROFILE_IMAGE_ASPECT} from '../../services/profile-image';

type CoverProps = {src?: string; className?: string};
const coverRetryDelay = 500;

export function ProfileCover(props: CoverProps) {
  const accountAssetUrl = useAccountAssetUrl();
  const src = props.src && accountAssetUrl(props.src);
  const backgroundUrl = useHref('/assets/launcher-background.webp');
  return <CoverImage key={src} {...props} src={src} backgroundUrl={backgroundUrl}/>;
}

function CoverImage({src: requestedSource, className, backgroundUrl}: CoverProps & {backgroundUrl: string}) {
  const [load, setLoad] = useState<'initial' | 'waiting' | 'retry' | 'failed'>('initial');
  useEffect(() => {
    if (load !== 'waiting') return;
    const retry = setTimeout(() => setLoad('retry'), coverRetryDelay);
    return () => clearTimeout(retry);
  }, [load]);
  const src = load === 'initial' || load === 'retry' ? requestedSource : undefined;
  const image = src || backgroundUrl;
  return <div className={className ? `profile-cover ${className}` : 'profile-cover'}
    data-default={!src || undefined}
    style={{aspectRatio: PROFILE_IMAGE_ASPECT.cover}}>
    <img crossOrigin="anonymous" src={image} alt="" decoding="async" onError={() => {
      if (src) setLoad(load === 'initial' ? 'waiting' : 'failed');
    }}/>
  </div>;
}
