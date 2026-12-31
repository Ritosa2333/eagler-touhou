import {useEffect, useId, useRef, type RefObject} from 'react';
import {Search, X} from 'lucide-react';
import {Button} from '../../ui/button';
import {InputGroup, InputGroupInput} from '../../ui/input-group';
import {useLocale} from '../../i18n';

export function useSearchShortcut(trigger: RefObject<HTMLButtonElement | HTMLInputElement | null>, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    function focusSearch(event: KeyboardEvent) {
      if (event.key !== '/' || event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.target instanceof HTMLElement && (event.target.isContentEditable ||
          event.target.closest('input, textarea, select, [role="textbox"], [role="menu"], [role="listbox"]'))) return;
      const target = trigger.current;
      if (!target?.getClientRects().length || target.disabled || target.closest('[inert], .player-active, .mp-room-active') ||
          document.querySelector('dialog[open], [role="dialog"][data-open], [role="alertdialog"][data-open]')) return;
      event.preventDefault();
      if (target instanceof HTMLButtonElement) target.click();
      else {
        target.focus({preventScroll:true});
        target.select();
      }
    }
    document.addEventListener('keydown', focusSearch);
    return () => document.removeEventListener('keydown', focusSearch);
  }, [enabled, trigger]);
}

export function LibrarySearch({query, onChange, onFocus, interactive = true, desktop = false, inputRef, id, controls, label, shortcut = false}: {
  query: string; onChange(query: string): void; onFocus?(): void; interactive?: boolean; desktop?: boolean;
  inputRef?: RefObject<HTMLInputElement | null>; id?: string; controls?: string; label?: string; shortcut?: boolean;
}) {
  const {t} = useLocale();
  const localInput = useRef<HTMLInputElement>(null);
  const input = inputRef ?? localInput;
  const ownId = useId();
  useSearchShortcut(input, interactive && shortcut);
  return <InputGroup className={desktop ? 'book-search min-[781px]:focus-within:ring-inset' : 'book-compact-search'}>
    <Search aria-hidden="true"/>
    <InputGroupInput ref={input} id={id ?? ownId} type="search" onFocus={onFocus}
      value={query} disabled={!interactive} placeholder={label ?? t('library.searchPlaceholder')}
      aria-label={label ?? t('library.search')} aria-controls={controls ?? (desktop ? undefined : 'bookGameGrid')}
      aria-keyshortcuts={shortcut ? '/' : undefined}
      onChange={event => onChange(event.target.value)}/>
    {shortcut && !query && <kbd>/</kbd>}
    {query && <Button type="button" variant="ghost" size="icon-sm" aria-label={t('library.clearSearch')} disabled={!interactive}
      onClick={() => {onChange(''); input.current?.focus();}}>
      <X aria-hidden="true"/>
    </Button>}
  </InputGroup>;
}
