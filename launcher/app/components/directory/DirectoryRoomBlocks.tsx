import {useLayoutEffect, useRef} from 'react';
import {animateUiFrames} from '../../ui/surface-motion';
import {prefersStillMotion} from '../../ui/micro-motion';
import {useLocale} from '../../i18n';
import type {DirectoryRoom} from '../../services/lobby-directory';
import {BookButton} from '../launcher/BookButton';
import {BookRailGameIdentity, bookRoomLabel} from '../launcher/BookRailGameIdentity';
import type {LibraryProduct} from '../launcher/products';
import {DirectoryRoomRows, type DirectoryRoomRowsProps} from './DirectoryRoomRows';
import {directoryRoomKey} from './directory-room-rules';
import {matchesStatus, type RoomCounts} from './directory-room-filter';

export type DirectoryView = 'grouped' | 'mixed';

type Block = {product: LibraryProduct; rooms: DirectoryRoom[]};

function roomBlocks(products: readonly LibraryProduct[], rooms: readonly DirectoryRoom[], view: DirectoryView) {
  const byId = new Map(products.map(product => [product.id, product]));
  if (view === 'mixed') {
    // Preserve favorite, rating and relay order on each side of the divider.
    const open: Block[] = [], other: Block[] = [];
    for (const room of rooms) {
      const side = matchesStatus(room, 'open') ? open : other;
      side.push({product: byId.get(room.product)!, rooms: [room]});
    }
    return {blocks: open.concat(other), divider: other.length ? open.length : 0};
  }
  const groups = new Map<string, Block>();
  for (const room of rooms) {
    let group = groups.get(room.product);
    if (!group) {
      group = {product: byId.get(room.product)!, rooms: []};
      groups.set(room.product, group);
    }
    group.rooms.push(room);
  }
  return {blocks: products.flatMap(product => groups.get(product.id) ?? []), divider: 0};
}

// A group moves as a whole, including its heading. Track grid positions independently
// of scroll and of the translation still playing from the preceding update.
function useRoomLayout(view: DirectoryView, order: string, rooms: readonly DirectoryRoom[], selection: string) {
  const previousSelection = useRef(selection);
  const first = useRef<HTMLLIElement>(null);
  const sync = useRef<() => void>(undefined);
  const positions = useRef(new WeakMap<HTMLElement, {left: number; top: number}>());
  // biome-ignore lint/correctness/useExhaustiveDependencies: Rebind the observer when React replaces or reorders the observed rows.
  useLayoutEffect(() => {
    const list = first.current?.parentElement;
    if (!list || !window.ResizeObserver) return;
    const items = Array.from(list.querySelectorAll<HTMLElement>(':scope > li'));
    if (view === 'grouped') list.dataset.packed = '';
    // Filtered results include the heading. Do not also fly a retained card
    // from its old grid slot, which can be several screens down the list.
    let entering = previousSelection.current !== selection;
    previousSelection.current = selection;
    const layout = () => {
      const step = parseFloat(getComputedStyle(list).gridAutoRows);
      if (step) {
        const spans = items.map(item => String(Math.ceil((item.offsetHeight + 24) / step)));
        items.forEach((item, i) => {
          if (item.style.getPropertyValue('--directory-span') !== spans[i]) item.style.setProperty('--directory-span', spans[i]);
        });
      }
      const still = prefersStillMotion(list);
      const moves = [];
      const arrivals = [];
      for (const item of items) {
        const left = item.offsetLeft, top = item.offsetTop;
        const before = positions.current.get(item);
        positions.current.set(item, {left, top});
        if (still) continue;
        if (entering) {
          const box = item.getBoundingClientRect();
          if (box.bottom > 0 && box.top < window.innerHeight) arrivals.push(item);
          continue;
        }
        if (!before || (before.left === left && before.top === top)) continue;
        const [x, y] = getComputedStyle(item).translate.split(' ').map(parseFloat);
        moves.push({item, x: before.left - left + (x || 0), y: before.top - top + (y || 0)});
      }
      entering = false;
      arrivals.forEach((item, index) => {
        animateUiFrames(item, {opacity:['0','1'], translate:['0 14px','0 0']}, {},
          {duration: 360 + Math.min(index, 4) * 25, ease: [.32, .04, .24, 1]});
      });
      for (const {item, x, y} of moves) {
        animateUiFrames(item, {translate: [x + 'px ' + y + 'px', '0 0']}, {kind: 'inline', phase: 'enter'});
      }
    };
    sync.current = layout;
    const observer = new ResizeObserver(layout);
    for (const item of items) observer.observe(item);
    return () => {
      sync.current = undefined;
      observer.disconnect();
      delete list.dataset.packed;
    };
  }, [order, view, selection]);
  // Apply live updates in the same commit. ResizeObserver covers font and width changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: Measure the committed room DOM before paint, including changes that keep the same row keys.
  useLayoutEffect(() => {sync.current?.();}, [view, order, rooms, selection]);
  return first;
}

export function DirectoryRoomBlocks({products, view, selection, counts, onBrowse, ...rows}: DirectoryRoomRowsProps & {
  products: readonly LibraryProduct[];
  view: DirectoryView;
  selection: string;
  counts: RoomCounts;
  onBrowse(product: string): void;
}) {
  const {t} = useLocale();
  const {blocks, divider} = roomBlocks(products, rows.snapshot.visibleRooms, view);
  const keys = blocks.map(({product, rooms}) => view === 'grouped' ? product.id : directoryRoomKey(rooms[0]));
  const first = useRoomLayout(view, divider + ':' + keys.join(','), rows.snapshot.visibleRooms, selection);
  const items = blocks.map(({product, rooms}, index) => {
    const count = counts.get(product.id);
    const gone = rooms.every(room => rows.exiting?.has(directoryRoomKey(room)));
    return <li ref={index === 0 ? first : undefined} className="directory-block" data-work={product.id}
      key={keys[index]} inert={gone || undefined} aria-hidden={gone || undefined}>
      <h2 className="directory-work-heading">
        <BookButton className="book-rail-game" variant="unstyled" aria-haspopup="dialog" title={t('directory.bookmarks')}
          aria-label={product.title + ' | ' + t('directory.bookmarks')}
          aria-description={bookRoomLabel(t, count)}
          onClick={() => onBrowse(product.id)}>
          <BookRailGameIdentity product={product} {...count}/>
        </BookButton>
      </h2>
      <ul className="directory-block-rooms">
        <DirectoryRoomRows {...rows} rooms={rooms}/>
      </ul>
    </li>;
  });
  if (divider) items.splice(divider, 0, <li key="availability" role="none" className="directory-divider"><hr/></li>);
  return items;
}
