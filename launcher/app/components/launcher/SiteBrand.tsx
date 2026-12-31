import {useLayoutEffect,useSyncExternalStore,type CSSProperties} from 'react';
import {sessionSiteBrandFace,resetSiteBrandFace,siteBrandPath,SITE_BRAND_DEFAULT,SITE_BRAND_RATIO} from '../../../lib/site-brand.mjs';

let face=SITE_BRAND_DEFAULT;
const listeners=new Set<()=>void>();
function subscribe(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener);};}
const relative=(path:string)=>path;
function fallback(){resetSiteBrandFace(window);if(face!==SITE_BRAND_DEFAULT){face=SITE_BRAND_DEFAULT;for(const listener of listeners)listener();}}

export function BookWordmark() {
  return <span className="book-wordmark" aria-hidden="true">
    <svg aria-hidden="true" viewBox="0 0 60 60" fill="currentColor">
      <g transform="rotate(36 30 30)">
        <circle cx="30" cy="30" r="27" fill="none" stroke="currentColor" strokeWidth="2"/>
        <path fillRule="evenodd" d="M30 7a23 23 0 0 0 0 46a11.5 11.5 0 0 0 0-23a11.5 11.5 0 0 1 0-23Z M30 37a4 4 0 1 1 0 8a4 4 0 1 1 0-8Z"/>
        <circle cx="30" cy="18" r="4"/>
      </g>
    </svg>
    <b>东方</b><i>Online</i>
  </span>;
}

/** All document instances and page loads in this tab share one character. */
export function SiteBrand({assetUrl=relative,className=''}:{assetUrl?:(path:string)=>string;className?:string}){
  const selected=useSyncExternalStore(subscribe,()=>face,()=>SITE_BRAND_DEFAULT);
  useLayoutEffect(()=>{
    const selected=sessionSiteBrandFace(window);
    if(face!==selected){face=selected;for(const listener of listeners)listener();}
  },[]);
  return <span className={`site-brand ${className}`} style={{'--site-brand-ratio':SITE_BRAND_RATIO} as CSSProperties} aria-hidden="true"><img suppressHydrationWarning src={assetUrl(siteBrandPath(selected))} width="1000" height={Math.round(1000/SITE_BRAND_RATIO)} alt="" decoding="async" data-brand-face={selected} onError={fallback}/></span>;
}
