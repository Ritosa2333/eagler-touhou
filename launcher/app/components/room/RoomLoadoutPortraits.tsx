import type {GameId} from '../../../src/contracts/product-catalog.mts';
import th01Reimu from './loadout-portraits/th01-reimu.webp?url';
import th02Reimu from './loadout-portraits/th02-reimu.webp?url';
import th04Reimu from './loadout-portraits/th04-reimu.webp?url';
import th04Marisa from './loadout-portraits/th04-marisa.webp?url';
import th05Reimu from './loadout-portraits/th05-reimu.webp?url';
import th05Marisa from './loadout-portraits/th05-marisa.webp?url';
import th05Mima from './loadout-portraits/th05-mima.webp?url';
import th05Yuuka from './loadout-portraits/th05-yuuka.webp?url';
import th06Reimu from './loadout-portraits/th06-reimu.webp?url';
import th06Marisa from './loadout-portraits/th06-marisa.webp?url';
import th07Reimu from './loadout-portraits/th07-reimu.webp?url';
import th07Marisa from './loadout-portraits/th07-marisa.webp?url';
import th07Sakuya from './loadout-portraits/th07-sakuya.webp?url';
import th10Reimu from './loadout-portraits/th10-reimu.webp?url';
import th10Marisa from './loadout-portraits/th10-marisa.webp?url';
import th12Reimu from './loadout-portraits/th12-reimu.webp?url';
import th12Marisa from './loadout-portraits/th12-marisa.webp?url';
import th12Sanae from './loadout-portraits/th12-sanae.webp?url';
import th13Reimu from './loadout-portraits/th13-reimu.webp?url';
import th13Marisa from './loadout-portraits/th13-marisa.webp?url';
import th13Sanae from './loadout-portraits/th13-sanae.webp?url';
import th13Youmu from './loadout-portraits/th13-youmu.webp?url';
import th14Reimu from './loadout-portraits/th14-reimu.webp?url';
import th14Marisa from './loadout-portraits/th14-marisa.webp?url';
import th14Sakuya from './loadout-portraits/th14-sakuya.webp?url';
import th15Reimu from './loadout-portraits/th15-reimu.webp?url';
import th15Marisa from './loadout-portraits/th15-marisa.webp?url';
import th15Sanae from './loadout-portraits/th15-sanae.webp?url';
import th15Reisen from './loadout-portraits/th15-reisen.webp?url';
import th17Reimu from './loadout-portraits/th17-reimu.webp?url';
import th17Marisa from './loadout-portraits/th17-marisa.webp?url';
import th17Youmu from './loadout-portraits/th17-youmu.webp?url';
import th08Reimu from './loadout-portraits/th08-reimu.webp?url';
import th08Yukari from './loadout-portraits/th08-yukari.webp?url';
import th08Marisa from './loadout-portraits/th08-marisa.webp?url';
import th08Alice from './loadout-portraits/th08-alice.webp?url';
import th08Sakuya from './loadout-portraits/th08-sakuya.webp?url';
import th08Remilia from './loadout-portraits/th08-remilia.webp?url';
import th08Youmu from './loadout-portraits/th08-youmu.webp?url';
import th08Yuyuko from './loadout-portraits/th08-yuyuko.webp?url';
import th11Reimu from './loadout-portraits/th11-reimu.webp?url';
import th11Marisa from './loadout-portraits/th11-marisa.webp?url';

// Indexed by the character IDs in the multiplayer product catalog.
const portraits: Partial<Record<GameId, readonly (readonly string[])[]>> = {
  th01: [[th01Reimu]],
  th02: [[th02Reimu]],
  th04: [[th04Reimu], [th04Marisa]],
  th05: [[th05Reimu], [th05Marisa], [th05Mima], [th05Yuuka]],
  th06: [[th06Reimu], [th06Marisa]],
  th07: [[th07Reimu], [th07Marisa], [th07Sakuya]],
  th10: [[th10Reimu], [th10Marisa]],
  th12: [[th12Reimu], [th12Marisa], [th12Sanae]],
  th13: [[th13Reimu], [th13Marisa], [th13Sanae], [th13Youmu]],
  th14: [[th14Reimu], [th14Marisa], [th14Sakuya]],
  th15: [[th15Reimu], [th15Marisa], [th15Sanae], [th15Reisen]],
  th17: [[th17Reimu], [th17Marisa], [th17Youmu]],
  th08: [
    [th08Reimu, th08Yukari],
    [th08Marisa, th08Alice],
    [th08Sakuya, th08Remilia],
    [th08Youmu, th08Yuyuko],
    [th08Reimu], [th08Yukari], [th08Marisa], [th08Alice],
    [th08Sakuya], [th08Remilia], [th08Youmu], [th08Yuyuko],
  ],
  th11: [[th11Reimu], [th11Marisa]],
};

export function RoomLoadoutPortraits({game, character}: {game: GameId; character: number}) {
  const images = portraits[game]?.[character];
  if (!images) return null;
  return <span className="mp-loadout-portraits" aria-hidden="true">
    {images.map(src => <img key={src} src={src} alt="" width={34} height={34} draggable={false}/>)}
  </span>;
}
