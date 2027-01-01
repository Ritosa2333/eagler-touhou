import {useLayoutEffect, useRef, useState, type RefObject} from 'react';
import {ArrowUp, LayoutGrid} from 'lucide-react';
import {useLocale} from '../../i18n';
import {Dialog, DialogContent, DialogTitle} from '../../ui/dialog';
import {prefersStillMotion} from '../../ui/micro-motion';
import {BookButton} from '../launcher/BookButton';
import {groupIcons} from '../launcher/BookDirectoryGames';
import {BookGameGroups, navigateBookGroups} from '../launcher/BookGameRail';
import {groupMultiplayerWorks, multiplayerGroupLabelKey, type LibraryProduct} from '../launcher/products';
import './directory-bookmarks.css';
import type {DirectoryView} from './DirectoryRoomBlocks';
import type {RoomCounts} from './directory-room-filter';

function scrollRoot(list: HTMLElement) {
  const column = list.closest<HTMLElement>('.lobby-rooms-column');
  if (column && getComputedStyle(column).overflowY === 'auto') return column;
  return document.documentElement;
}

function listTop(list: HTMLElement, root: HTMLElement) {
  const edge = root === document.documentElement ? 0 : root.getBoundingClientRect().top;
  return edge + (parseFloat(getComputedStyle(list).scrollMarginTop) || 0);
}

function currentWork(list: HTMLElement) {
  const root = scrollRoot(list);
  const top = listTop(list, root);
  const blocks = Array.from(list.querySelectorAll<HTMLElement>('.directory-block:not([inert])'));
  return (blocks.find(block => block.getBoundingClientRect().bottom > top + 1) ?? blocks.at(-1))?.dataset.work;
}

function jumpToWork(list: HTMLUListElement, id: string) {
  const root = scrollRoot(list);
  list.style.paddingBottom = '';
  if (!id) {
    root.scrollTo({top: 0, behavior: prefersStillMotion(list) ? 'instant' : 'smooth'});
    return;
  }
  const block = list.querySelector<HTMLElement>(`.directory-block[data-work="${id}"]:not([inert])`);
  if (!block) return;
  const top = listTop(list, root);
  const target = root.scrollTop + block.getBoundingClientRect().top - top;
  // Leave room for the last work to reach the same position as the first.
  const extra = target - (root.scrollHeight - root.clientHeight);
  if (extra > 0) list.style.paddingBottom = extra + 'px';
  block.querySelector('button')?.focus({preventScroll: true});
  root.scrollTo({top: target, behavior: prefersStillMotion(list) ? 'instant' : 'smooth'});
}

function alignBookmark(strip: HTMLElement, target: string) {
  const current = strip.querySelector<HTMLElement>(target);
  if (!current?.offsetHeight || current.closest('[inert]')) return;
  strip.style.removeProperty('--space-before');
  strip.style.removeProperty('--space-after');
  // Offset coordinates stay stable as the dialog scales in.
  let above = current.offsetHeight / 2;
  for (let node: HTMLElement | null = current; node && node !== strip; node = node.offsetParent as HTMLElement | null) {
    above += node.offsetTop;
  }
  const below = strip.scrollHeight - above;
  const half = Math.min(Math.max(above, below), parseFloat(getComputedStyle(strip).maxHeight) / 2);
  strip.style.setProperty('--space-before', Math.max(0, half - above) + 'px');
  strip.style.setProperty('--space-after', Math.max(0, half - below) + 'px');
  strip.scrollTop = Math.max(0, above - half);
}

export function DirectoryBookmarks({products, counts, listRef, active, onChange, view, selected, onFilter}: {
  view: DirectoryView;
  selected: readonly string[];
  onFilter(ids: string[]): void;
  products: readonly LibraryProduct[];
  counts?: RoomCounts;
  listRef: RefObject<HTMLUListElement | null>;
  active: string | null;
  onChange(id: string | null): void;
}) {
  const {t} = useLocale();
  const handle = useRef<HTMLButtonElement>(null);
  const [strip, setStrip] = useState<HTMLDivElement | null>(null);
  const jump = useRef<string | null>(null);
  const [folded, setFolded] = useState<Record<string, boolean>>({});
  const filtersRooms = view !== 'grouped';
  const available = products.length > 0 || (filtersRooms && selected.length > 0);
  const open = active !== null && available;
  const current = products.find(product => product.id === active) ?? products[0];
  const target = current ? `[data-book-rail-product="${current.id}"]` : '[data-book-category="all"]';
  function choose(id: string) {
    if (filtersRooms) {
      if (listRef.current) scrollRoot(listRef.current).scrollTop = 0;
      onFilter(id ? [id] : []);
    } else {
      jump.current = id;
    }
    onChange(null);
  }
  const order = products.map(product => product.id).join(',');
  // biome-ignore lint/correctness/useExhaustiveDependencies: Reset temporary jump padding when the room order or grouping changes.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const root = scrollRoot(list);
    const events = root === document.documentElement ? document : root;
    const clear = () => {
      const tail = parseFloat(list.style.paddingBottom);
      if (tail && root.scrollTop + root.clientHeight <= root.scrollHeight - tail) list.style.paddingBottom = '';
    };
    events.addEventListener('scrollend', clear);
    return () => {
      events.removeEventListener('scrollend', clear);
      list.style.paddingBottom = '';
    };
  }, [listRef, order, view]);
  useLayoutEffect(() => {
    if (active !== null && !available) onChange(null);
  }, [active, available, onChange]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Reordering or folding can move the active row without resizing the strip.
  useLayoutEffect(() => {
    const list = strip;
    if (!open || !list) return;
    const align = () => alignBookmark(list, target);
    const observer = window.ResizeObserver && new ResizeObserver(align);
    if (list.firstElementChild) observer?.observe(list.firstElementChild);
    window.addEventListener('resize', align);
    align();
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', align);
    };
  }, [open, strip, order, target, folded]);
  const label = t('directory.bookmarks');
  return <>
    <BookButton variant="unstyled" className="directory-bookmark-handle" ref={handle} hidden={!available}
      aria-label={label} title={label} aria-haspopup="dialog" aria-expanded={open}
      onClick={() => onChange((listRef.current && currentWork(listRef.current)) ?? current?.id ?? '')}><span/></BookButton>
    <Dialog open={open} onOpenChange={next => {if (!next) onChange(null);}}
      onOpenChangeComplete={next => {
        if (next) return;
        setFolded({});
        if (listRef.current && jump.current !== null) jumpToWork(listRef.current, jump.current);
        jump.current = null;
      }}>
      <DialogContent showClose={false} originRef={handle} className="directory-bookmarks"
        initialFocus={() => strip?.querySelector<HTMLElement>(target)}
        finalFocus={() => !jump.current} onKeyDown={navigateBookGroups}>
        <DialogTitle className="visually-hidden">{label}</DialogTitle>
        <div className="directory-bookmark-strip" ref={setStrip}>
          <nav aria-label={label}>
            <BookGameGroups interactive groups={[
              filtersRooms ? {id: 'all', icon: LayoutGrid, label: t('library.category.all'), count: products.length,
                selected: !selected.length, onSelect: () => choose('')} :
                {id: 'top', icon: ArrowUp, label: t('profile.backToTop'), onSelect: () => choose('')},
              ...groupMultiplayerWorks(products).map(({id, products}) => ({
                id, products, label: t(multiplayerGroupLabelKey(id)), icon: groupIcons[id], count: products.length,
                expanded: !folded[id], onExpand: (expanded: boolean) => setFolded(previous => ({...previous, [id]: !expanded})),
              })),
            ]}
              gameAction={product => ({
                roomCount: counts?.get(product.id), label: product.title,
                selected: filtersRooms ? selected.includes(product.id) : current?.id === product.id,
                current: filtersRooms ? undefined : 'location',
                onClick: () => choose(product.id),
              })}/>
          </nav>
        </div>
      </DialogContent>
    </Dialog>
  </>;
}
