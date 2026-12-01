import {useState} from 'react';
import {useHref} from 'react-router';
import './profile-cover.css';

import {PROFILE_DESKTOP_COVER_ASPECT, PROFILE_IMAGE_ASPECT} from '../../services/profile-image';

export function ProfileCover({src: requestedSource, className, responsive}: {src?: string; className?: string; responsive?: boolean}) {
  const backgroundUrl = useHref('/assets/launcher-background.webp');
  const [wideSource, setWideSource] = useState<string>();
  const [failedSource, setFailedSource] = useState<string>();
  const src = requestedSource === failedSource ? undefined : requestedSource;
  const image = src || backgroundUrl;
  return <div className={className ? `profile-cover ${className}` : 'profile-cover'}
    data-default={!src || undefined} data-responsive={responsive || undefined} data-wide={src && src === wideSource ? true : undefined}
    style={{aspectRatio: PROFILE_IMAGE_ASPECT.cover}}>
    <div className="profile-cover-frame">
      <img crossOrigin="anonymous" src={image} alt="" decoding="async" onError={() => {if (src) setFailedSource(src);}} onLoad={event => {
        const {naturalWidth, naturalHeight} = event.currentTarget;
        if (src && Math.abs(naturalWidth / naturalHeight - PROFILE_DESKTOP_COVER_ASPECT) < .15) setWideSource(src);
      }} />
    </div>
  </div>;
}
