import {useState, type CSSProperties} from 'react';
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
    style={{
      aspectRatio: PROFILE_IMAGE_ASPECT.cover,
      '--profile-cover-aspect': PROFILE_IMAGE_ASPECT.cover,
    } as CSSProperties}>
    {responsive && <img crossOrigin="anonymous" className="profile-cover-backdrop" src={image} alt="" decoding="async" />}
    <div className="profile-cover-frame">
      {responsive && src && (['left', 'right', 'bottom'] as const).map(side => <div key={side} className="profile-cover-reflection" data-side={side}>
        <img crossOrigin="anonymous" src={src} alt="" decoding="async" />
        <img crossOrigin="anonymous" className="profile-cover-reflection-blur" src={src} alt="" decoding="async" />
      </div>)}
      <img crossOrigin="anonymous" src={image} alt="" decoding="async" onError={() => {if (src) setFailedSource(src);}} onLoad={event => {
        const {naturalWidth, naturalHeight} = event.currentTarget;
        if (src && Math.abs(naturalWidth / naturalHeight - PROFILE_DESKTOP_COVER_ASPECT) < .15) setWideSource(src);
      }} />
    </div>
  </div>;
}
