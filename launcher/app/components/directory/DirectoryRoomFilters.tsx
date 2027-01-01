import {Checkbox} from '@base-ui/react/checkbox';
import {Check, Funnel, List, Rows2, Ticket} from 'lucide-react';
import {useMemo, useRef} from 'react';
import {useLocale} from '../../i18n';
import type {DirectoryRoom} from '../../services/lobby-directory';
import {ChoiceGroup, ChoiceItem} from '../../ui/choice-group';
import {Popover, PopoverClose, PopoverContent, PopoverTrigger} from '../../ui/popover';
import {BookButton} from '../launcher/BookButton';
import './directory-filters.css';
import type {DirectoryView} from './DirectoryRoomBlocks';
import {
  countDirectoryRoomFacets, defaultDirectoryRoomFilters, directoryRoomCapacities, directoryRoomDifficulties,
  directoryRoomModes, directoryRoomStatuses, filterDirectoryRooms, type DirectoryRoomFiltersValue,
} from './directory-room-filter';

interface RoomFilterProps {
  rooms: readonly DirectoryRoom[];
  value: DirectoryRoomFiltersValue;
  onChange(value: DirectoryRoomFiltersValue): void;
  count?: number;
  view?: DirectoryView;
  allowList?: boolean;
  onViewChange?(view: DirectoryView): void;
}

export function DirectoryRoomFilters({rooms, value, onChange, count, view, allowList, onViewChange}: RoomFilterProps) {
  const {t} = useLocale();
  const title = useRef<HTMLHeadingElement>(null);
  const selected = Object.values(value).reduce((total, options) => total + options.length, 0);
  const label = t('directory.filters');
  function reset() {
    onChange(defaultDirectoryRoomFilters);
  }
  return <>
    {view && <ChoiceGroup type="single" className="directory-quick-status" aria-label={t('lobby.state')}
      value={!value.status.length ? 'all' : value.status.length === 1 ? value.status[0] : ''}
      onValueChange={status => onChange({...value, status: status === 'open' || status === 'spectate' ? [status] : []})}>
      <ChoiceItem value="all" data-status="all">{t('lobby.all')}</ChoiceItem>
      <ChoiceItem value="open" data-status="open">{t('directory.quickJoin')}</ChoiceItem>
      <ChoiceItem value="spectate" data-status="spectate">{t('directory.quickSpectate')}</ChoiceItem>
    </ChoiceGroup>}
    <Popover>
      <PopoverTrigger render={<BookButton variant="unstyled" className="book-room-filter-trigger"
        aria-label={label} title={label} data-active={!!selected}/>}>
        <Funnel aria-hidden="true"/><span>{label}</span>{selected > 0 && <small>{selected}</small>}
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={6} collisionPadding={8} className="book-room-filter-popup ui-dropdown-motion" initialFocus={title} aria-label={label}>
        <header>
          <h2 tabIndex={-1} ref={title}>{label}</h2>
          <BookButton variant="quiet" disabled={!selected} onClick={reset}>{t('directory.reset')}</BookButton>
        </header>
        <RoomFilterOptions rooms={rooms} value={value} onChange={onChange}/>
        <PopoverClose render={<BookButton variant="primary" className="directory-results" aria-live="polite"/>}>
          {t('directory.showRooms', {count: count ?? filterDirectoryRooms(rooms, value).length})}
        </PopoverClose>
      </PopoverContent>
    </Popover>
    {view && <ChoiceGroup type="single" className="directory-views" value={view} aria-label={t('directory.display')}
      onValueChange={next => {
        if (next === 'grouped' || next === 'mixed' || (allowList && next === 'list')) onViewChange?.(next);
      }}>
      <ChoiceItem value="grouped" data-view="grouped" aria-label={t('directory.grouped')} title={t('directory.grouped')}>
        <Rows2 aria-hidden="true"/><span>{t('directory.grouped')}</span>
      </ChoiceItem>
      <ChoiceItem value="mixed" data-view="mixed" aria-label={t('directory.mixed')} title={t('directory.mixed')}>
        <List aria-hidden="true"/><span>{t('directory.mixed')}</span>
      </ChoiceItem>
      {allowList && <ChoiceItem value="list" data-view="list" aria-label={t('library.list')} title={t('library.list')}>
        <Ticket aria-hidden="true"/><span>{t('library.list')}</span>
      </ChoiceItem>}
    </ChoiceGroup>}
  </>;
}

function RoomFilterOptions({rooms, value, onChange}: RoomFilterProps) {
  const {t} = useLocale();
  const counts = useMemo(() => countDirectoryRoomFacets(rooms, value), [rooms, value]);

  function facet<T extends string | number>(key: keyof DirectoryRoomFiltersValue, heading: string,
    options: readonly T[], selected: readonly T[], change: (next: T[]) => void, text: (option: T) => string, allLabel = t('lobby.all')) {
    function option(item: T | null) {
      const checked = item === null ? !selected.length : selected.includes(item);
      const next = item === null ? [] : checked ? selected.filter(value => value !== item) : [...selected, item];
      const count = item === null ? counts[key].total : counts[key].options.get(item);
      return <Checkbox.Root nativeButton render={<BookButton variant="unstyled"/>} key={item ?? 'all'}
        checked={checked} className="book-room-filter-option" data-room-facet={key} data-room-value={item ?? 'all'}
        onCheckedChange={() => change(next)}>
        <span className="book-room-filter-box" aria-hidden="true">{checked && <Check/>}</span>
        <span>{item === null ? allLabel : text(item)}</span>
        <span className="book-room-filter-count">{count ?? 0}</span>
      </Checkbox.Root>;
    }
    return <fieldset className={'book-room-filter-facet directory-facet-' + key}>
      <legend>{heading}</legend>
      {option(null)}{options.map(option)}
    </fieldset>;
  }
  return <div className="directory-facets">
    <div className="book-room-filter-groups">
      {facet('status', t('lobby.state'), directoryRoomStatuses, value.status,
        status => onChange({...value, status}), status => t(`directory.filter.${status}`), t('directory.filter.all'))}
      {facet('mode', t('directory.filterMode'), directoryRoomModes, value.mode,
        mode => onChange({...value, mode}), mode => mode === 'pvp' ? 'PvP' : 'PvE')}
      {facet('difficulty', t('lobby.difficulty'), directoryRoomDifficulties, value.difficulty,
        difficulty => onChange({...value, difficulty}), difficulty => difficulty)}
      {facet('capacity', t('lobby.capacity'), directoryRoomCapacities, value.capacity,
        capacity => onChange({...value, capacity}), count => t('lobby.playersCount', {count}))}
    </div>
  </div>;
}
