import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentPropsWithRef,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Menu } from '@base-ui/react/menu';
import { Check } from 'lucide-react';
import { popupPositionMethod, uiPortalHost } from './portal';
import { cn } from './utils';
import { usePopupPadding } from './use-popup-padding';
import { listPopupPanelClass, listPopupItemClass, listPopupIndicatorClass } from './list-popup';
import './menu-motion.css';

const MenuAction = createContext<((action: () => void) => void) | null>(null);
const MenuVariant = createContext<'action' | 'selection'>('action');
type Styled<Props> = Omit<Props, 'className'> & { className?: string };
type Placement = Pick<Menu.Positioner.Props, 'side' | 'align' | 'sideOffset'>;

export function DropdownMenuContent({
  container,
  side = 'bottom',
  align = 'end',
  sideOffset = 6,
  collisionPadding = 12,
  className,
  ...props
}: Styled<ComponentPropsWithRef<typeof Menu.Popup>> &
  Placement &
  Pick<Menu.Positioner.Props, 'collisionPadding'> & { container?: HTMLElement }) {
  return (
    <Menu.Portal data-slot="dropdown-menu-portal" container={container}>
      <Menu.Positioner
        className="ui-positioner"
        positionMethod={popupPositionMethod(container)}
        side={side}
        align={align}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
      >
        <Menu.Popup data-slot="dropdown-menu-content" className={className} {...props} />
      </Menu.Positioner>
    </Menu.Portal>
  );
}

/** Menus share placement, keyboard navigation, theme scope and focus return. */
export function ActionMenu({
  label,
  trigger,
  children,
  className,
  minimumWidth = 200,
  variant = 'action',
  openOnClick = false,
  open: controlledOpen,
  onOpenChange,
  content,
  ...placement
}: Placement & {
  label: string;
  trigger: ReactElement;
  children: ReactNode;
  className?: string;
  minimumWidth?: number;
  variant?: 'action' | 'selection';
  openOnClick?: boolean;
  open?: boolean;
  onOpenChange?(open: boolean, details?: Menu.Root.ChangeEventDetails): void;
  content?: Pick<ComponentPropsWithRef<typeof Menu.Popup>, 'ref' | 'id' | 'aria-labelledby' | 'onKeyDown'>;
}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const afterClose = useRef<(() => void) | null>(null);
  const [internalOpen, setOpen] = useState(false),
    [host, setHost] = useState<HTMLElement>(),
    [surface, setSurface] = useState<string>();
  const open = controlledOpen ?? internalOpen;
  const padding = usePopupPadding(open);
  const updateHost = useCallback(() => {
    setHost(uiPortalHost(anchor.current));
    setSurface(anchor.current?.closest('[data-ui-surface]')?.getAttribute('data-ui-surface') ?? undefined);
  }, []);
  useEffect(() => {
    if (!open) return;
    updateHost();
    const close = () => {
      setOpen(false);
      onOpenChange?.(false);
    };
    document.addEventListener('fullscreenchange', close);
    document.addEventListener('webkitfullscreenchange', close);
    return () => {
      document.removeEventListener('fullscreenchange', close);
      document.removeEventListener('webkitfullscreenchange', close);
    };
  }, [open, onOpenChange, updateHost]);
  function changeOpen(next: boolean, details: Menu.Root.ChangeEventDetails) {
    onOpenChange?.(next, details);
    if (details.isCanceled) return;
    if (next) updateHost();
    setOpen(next);
  }
  function restoreFocus() {
    const action = afterClose.current;
    if (!action) return true;
    // Focus the surviving trigger before a dialog or navigation acquires focus.
    afterClose.current = null;
    anchor.current?.focus({ preventScroll: true });
    action();
    return false;
  }
  return (
    <MenuVariant value={variant}>
      <MenuAction
        value={(action) => {
          afterClose.current = action;
        }}
      >
        <Menu.Root modal={false} open={open} onOpenChange={changeOpen}>
          <Menu.Trigger
            data-slot="dropdown-menu-trigger"
            ref={anchor}
            render={trigger}
            {...(open && content?.id ? { 'aria-controls': content.id } : undefined)}
            onPointerDown={
              openOnClick
                ? (event) => {
                    event.stopPropagation();
                    event.preventBaseUIHandler();
                  }
                : undefined
            }
            onMouseDown={openOnClick ? (event) => event.preventBaseUIHandler() : undefined}
          />
          <DropdownMenuContent
            {...content}
            {...placement}
            container={host}
            collisionPadding={padding}
            className={cn('ui-dropdown-motion', variant === 'selection' ? `${listPopupPanelClass} overflow-y-auto` : 'ui-menu', className)}
            aria-label={label}
            data-ui-surface={surface}
            finalFocus={restoreFocus}
            style={{
              minWidth: `min(${minimumWidth}px, var(--available-width, calc(100vw - 24px)))`,
              maxHeight:
                variant === 'selection'
                  ? 'min(var(--ui-selection-max-height, 440px), var(--available-height))'
                  : undefined,
            }}
          >
            {children}
          </DropdownMenuContent>
        </Menu.Root>
      </MenuAction>
    </MenuVariant>
  );
}

function useMenuItemClass(className?: string) {
  return cn(useContext(MenuVariant) === 'selection' ? listPopupItemClass : 'ui-menu-item', className);
}

export function ActionMenuItem({
  className,
  destructive,
  onClick,
  onAction,
  ...props
}: Styled<ComponentPropsWithRef<typeof Menu.Item>> & {
  destructive?: boolean;
  onAction?(): void;
}) {
  const queue = useContext(MenuAction);
  return (
    <Menu.Item
      {...props}
      data-slot="dropdown-menu-item"
      className={useMenuItemClass(className)}
      data-danger={destructive || undefined}
      onClick={(event) => {
        onClick?.(event);
        if (onAction && !event.defaultPrevented) {
          if (queue) queue(onAction);
          else onAction();
        }
      }}
    />
  );
}

export function ActionMenuLink({ className, ...props }: Styled<ComponentPropsWithRef<typeof Menu.LinkItem>>) {
  return (
    <Menu.LinkItem data-slot="dropdown-menu-item" closeOnClick {...props} className={useMenuItemClass(className)} />
  );
}

export const ActionMenuRadioGroup = Menu.RadioGroup;
export const ActionMenuGroup = Menu.Group;
export const ActionMenuLabel = Menu.GroupLabel;

export function ActionMenuRadioItem({
  children,
  className,
  showIndicator = true,
  ...props
}: Styled<ComponentPropsWithRef<typeof Menu.RadioItem>> & { showIndicator?: boolean }) {
  return (
    <Menu.RadioItem
      data-slot="dropdown-menu-radio-item"
      closeOnClick
      {...props}
      className={cn(listPopupItemClass, className)}
    >
      {children}
      {showIndicator && (
        <Menu.RadioItemIndicator className={listPopupIndicatorClass}>
          <Check className="size-4" />
        </Menu.RadioItemIndicator>
      )}
    </Menu.RadioItem>
  );
}

export function ActionMenuCheckboxItem({
  children,
  className,
  showIndicator = true,
  ...props
}: Styled<ComponentPropsWithRef<typeof Menu.CheckboxItem>> & { showIndicator?: boolean }) {
  return (
    <Menu.CheckboxItem data-slot="dropdown-menu-checkbox-item" {...props} className={cn(listPopupItemClass, className)}>
      {children}
      {showIndicator && (
        <Menu.CheckboxItemIndicator className={listPopupIndicatorClass}>
          <Check className="size-4" />
        </Menu.CheckboxItemIndicator>
      )}
    </Menu.CheckboxItem>
  );
}
