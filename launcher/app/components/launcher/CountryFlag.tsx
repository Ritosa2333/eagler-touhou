import {hasFlag} from 'country-flag-icons';
import {lazy, Suspense} from 'react';
import type {PublicProfileSummary} from '../../services/public-profile';

export type PlayerRegion = Pick<PublicProfileSummary, 'regionCode' | 'countryCode'>;

function flagCode(value?: string | null) {
  if (typeof value !== 'string') return;
  const code = value.trim().toUpperCase();
  return hasFlag(code) ? code : undefined;
}

function regionName(code: string) {
  if (typeof Intl.DisplayNames !== 'function') return code;
  const style = code === 'HK' || code === 'MO' ? 'short' : 'long';
  return new Intl.DisplayNames('en', {type: 'region', style, fallback: 'none'}).of(code) ?? code;
}

const FlagGraphic = lazy(async () => {
  const flags = await import('country-flag-icons/react/3x2');
  return {
    default: function FlagGraphic({ code }: { code: string }) {
      const Graphic = flags[code as keyof typeof flags];
      return Graphic ? <Graphic style={{ width: '100%', height: '100%' }} /> : null;
    },
  };
});

export function CountryFlag({player, withName, showUnknown, className}: {
  player?: PlayerRegion;
  withName?: boolean;
  showUnknown?: boolean;
  className?: string;
}) {
  const code = flagCode(player?.regionCode) ?? flagCode(player?.countryCode);
  if (!code) return showUnknown ? <span lang="en">
    <span className="launcher-unknown-country" aria-hidden="true">?</span>Unknown
  </span> : null;

  const name = regionName(code);
  const icon = <span className="country-flag" data-region={code} role="img"
    style={{display: 'inline-flex', flex: 'none', width: 18, height: 12, borderRadius: 2, overflow: 'hidden'}}
    aria-hidden={withName || undefined} aria-label={withName ? undefined : name} title={name}>
    <Suspense fallback={null}><FlagGraphic code={code}/></Suspense>
  </span>;
  return withName ? <span className={className} lang="en">{icon}{name}</span> : icon;
}
