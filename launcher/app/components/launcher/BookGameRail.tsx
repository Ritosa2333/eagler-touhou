import type {ComponentProps, KeyboardEvent, MouseEvent, PointerEventHandler, ReactNode, Ref} from 'react';
import {ContextMenu} from '@base-ui/react/context-menu';
import {ChevronRight, Star, type LucideIcon} from 'lucide-react';
import {Button} from '../../ui/button';
import {Disclosure, DisclosurePanel} from '../../ui/disclosure';
import {useLocale} from '../../i18n';
import {BookRailGameIdentity} from './BookRailGameIdentity';
import {LibrarySearch} from './LibrarySearch';
import {ActionMenuItem} from '../../ui/action-menu';
import type {LibraryProduct} from './products';
import './book-rail.css';

export interface BookRailGroup<Id extends string> {
  id: Id;
  label: string;
  icon: LucideIcon;
  count?: number;
  panelId?: string;
  selected?: boolean;
  products?: readonly LibraryProduct[];
  expanded?: boolean;
  onExpand?(expanded: boolean): void;
  onSelect?(): void;
}

type GameAction = {
  roomCount?: number;
  href?: string;
  label?: string;
  selected: boolean;
  highlighted?: boolean;
  current?: 'location';
  anchorRef?: Ref<HTMLAnchorElement>;
  onClick(event: MouseEvent<HTMLElement>): void;
};

export interface BookGameGroupsProps<Id extends string> {
  groups: readonly BookRailGroup<Id>[];
  interactive: boolean;
  favorite?: {ids: readonly string[]; onToggle(id: string): void};
  gameAction(product: LibraryProduct, group: Id): GameAction;
}

export function BookGameRail<Id extends string>({label, className, search, footer, railRef, onGamesPointerDown, ...groups}: BookGameGroupsProps<Id> & {
  label: string;
  className?: string;
  search?: Omit<ComponentProps<typeof LibrarySearch>, 'interactive' | 'desktop'>;
  footer?: ReactNode;
  railRef?: Ref<HTMLElement>;
  onGamesPointerDown?: PointerEventHandler<HTMLElement>;
}) {
  return <aside ref={railRef} className={className ? `book-sidebar ${className}` : 'book-sidebar'} aria-label={label}>
    {search && <div className="book-search-slot"><LibrarySearch {...search} interactive={groups.interactive} desktop/></div>}
    <nav onPointerDown={onGamesPointerDown}><BookGameGroups {...groups}/></nav>
    {footer && <footer className="book-sidebar-footer">{footer}</footer>}
  </aside>;
}


export function navigateBookGroups(event: KeyboardEvent<HTMLElement>) {
  if (!['Home', 'End', 'ArrowDown', 'ArrowUp'].includes(event.key)) return;
  const buttons = Array.from(event.currentTarget.querySelectorAll('button:not(:disabled)'))
    .filter(button => !button.closest('[inert]')) as HTMLButtonElement[];
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : index + (event.key === 'ArrowUp' ? -1 : 1);
  event.preventDefault();
  buttons[next]?.focus();
}

export function BookGameGroups<Id extends string>({groups, interactive, favorite, gameAction}: BookGameGroupsProps<Id>) {
  const {t} = useLocale();
  return groups.map(group => <Disclosure key={group.id} id={group.panelId} open={group.expanded === true} onOpenChange={next => group.onExpand?.(next)}>
    {({open, trigger, panel}) => {
      const Icon = group.icon;
      const expandable = !!group.onExpand;
      const separateDisclosure = !!group.onSelect && expandable;
      const mark = <ChevronRight aria-hidden="true" data-expanded={open}/>;
      return <div className="book-category" data-book-category-group={group.id} data-selected={group.selected === true}>
        <div className="book-category-row" data-single-action={!separateDisclosure || undefined}>
          <Button variant="ghost" type="button" className="book-category-choice"
            data-book-category={group.id}
            aria-pressed={group.onSelect ? group.selected : undefined}
            disabled={!interactive || (!group.onSelect && !expandable)}
            {...(expandable && !group.onSelect ? trigger : {onClick:group.onSelect})}>
            <Icon aria-hidden="true"/><span>{group.label}</span>{group.count !== undefined && <small className="book-category-count">{group.count}</small>}
          </Button>
          {separateDisclosure
            ? <Button variant="ghost" size="icon-sm" className="book-category-disclosure" disabled={!interactive}
                data-book-category-disclosure={group.id} aria-label={t('library.categoryContents', {category:group.label})}
                {...trigger}>{mark}</Button>
            : expandable && <span className="book-category-disclosure" aria-hidden="true">{mark}</span>}
        </div>
        {expandable && <DisclosurePanel {...panel} className="book-category-fold">
          <ul className="book-category-games">
            {group.products?.map(product => {
              const action = gameAction(product, group.id);
              const identity = <BookRailGameIdentity product={product} roomCount={action.roomCount}/>;
              const row = action.href
                  ? <Button variant="ghost" className="book-rail-game" data-highlighted={action.highlighted || undefined}
                      render={<a ref={action.anchorRef} href={action.href}
                        data-book-sidebar-product={product.id} aria-current={action.selected ? 'page' : undefined}
                        title={product.title} onClick={interactive ? action.onClick : undefined}/>}>
                      {identity}
                    </Button>
                  : <Button variant="ghost" className="book-rail-game" data-book-rail-product={product.id}
                      aria-label={action.label} aria-description={action.roomCount === undefined ? undefined : t('lobby.roomCount', {count: action.roomCount})}
                      aria-current={action.selected ? action.current : undefined} aria-pressed={action.current ? undefined : action.selected}
                      disabled={!interactive} onClick={action.onClick}>
                      {identity}
                    </Button>;
              if (!favorite) return <li key={product.id}>{row}</li>;
              const saved = favorite.ids.includes(product.id);
              return <ContextMenu.Root key={product.id}>
                <ContextMenu.Trigger render={<li/>} data-lobby-rail-product={product.id}>
                  {row}
                </ContextMenu.Trigger>
                <ContextMenu.Portal>
                  <ContextMenu.Positioner className="ui-positioner" collisionPadding={12}>
                    <ContextMenu.Popup className="ui-menu ui-dropdown-motion book-work-actions" aria-label={product.title}>
                      <ActionMenuItem data-book-sidebar-favorite={product.id} disabled={!interactive}
                        onAction={() => favorite.onToggle(product.id)}>
                        <Star aria-hidden="true" fill={saved ? 'currentColor' : 'none'}/>
                        {t(saved ? 'library.unfavorite' : 'library.favorite', {title: product.title})}
                      </ActionMenuItem>
                    </ContextMenu.Popup>
                  </ContextMenu.Positioner>
                </ContextMenu.Portal>
              </ContextMenu.Root>;
            })}
          </ul>
        </DisclosurePanel>}
      </div>;
    }}
  </Disclosure>);
}
