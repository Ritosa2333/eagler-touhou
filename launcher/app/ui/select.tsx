import { createContext, forwardRef, useCallback, useContext, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Select as Primitive } from '@base-ui/react/select';
import { Check, ChevronDown, ChevronUp } from 'lucide-react';
import { popupPositionMethod, uiPortalHost } from './portal';
import { cn } from './utils';
import { listPopupIndicatorClass } from './list-popup';
import './menu-motion.css';

type SelectContextValue = {
  trigger: RefObject<HTMLButtonElement | null>;
  host?: HTMLElement;
  surface?: string;
};

const SelectContext = createContext<SelectContextValue | null>(null);
const closers = new Set<() => void>();

export function closeSelectMenus(except?: () => void) {
  for (const close of closers) if (close !== except) close();
}

export const closeMainSelectMenus = closeSelectMenus;

function useSelectContext() {
  const context = useContext(SelectContext);
  if (!context) throw new Error('Select components must be nested under Select.');
  return context;
}

type SelectProps = Omit<Primitive.Root.Props<string>, 'onValueChange' | 'actionsRef'> & {
  onValueChange?(value: string): void;
};

/** Native form adapters and UI-kit fields share the same Base UI select. */
export function Select({ open: openProp, defaultOpen, onOpenChange, onValueChange, disabled, ...props }: SelectProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  const actions = useRef<Primitive.Root.Actions>(null);
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen ?? false);
  const open = openProp ?? uncontrolledOpen;
  const [host, setHost] = useState<HTMLElement>();
  const [surface, setSurface] = useState<string>();
  const close = useCallback(() => actions.current?.close(), []);

  useLayoutEffect(() => {
    if (!open) return;
    closeSelectMenus(close);
    const anchor = trigger.current;
    setHost(uiPortalHost(anchor));
    setSurface(anchor?.closest<HTMLElement>('[data-ui-surface]')?.dataset.uiSurface);
  }, [open, close]);

  useLayoutEffect(() => {
    if (disabled) return;
    closers.add(close);
    document.addEventListener('fullscreenchange', close);
    document.addEventListener('webkitfullscreenchange', close);
    return () => {
      closers.delete(close);
      document.removeEventListener('fullscreenchange', close);
      document.removeEventListener('webkitfullscreenchange', close);
    };
  }, [close, disabled]);

  useLayoutEffect(() => {
    if (disabled) return;
    // A tap can start on the backdrop and send compatibility mouse events
    // to the newly exposed trigger. Base UI activates on mousedown.
    let suppressRetargetedClick = false;
    const closeFromRetargetedTouch = (event: PointerEvent) => {
      suppressRetargetedClick = false;
      const anchor = trigger.current;
      if (event.pointerType !== 'touch' || event.button !== 0 || event.ctrlKey || anchor?.getAttribute('aria-expanded') !== 'true') return;
      if (event.target instanceof Node && anchor.contains(event.target)) return;
      const bounds = anchor.getBoundingClientRect();
      if (
        event.clientX < bounds.left ||
        event.clientX > bounds.right ||
        event.clientY < bounds.top ||
        event.clientY > bounds.bottom
      ) return;
      suppressRetargetedClick = true;
      event.preventDefault();
      close();
    };
    const consumeRetargetedClick = (event: MouseEvent) => {
      if (!suppressRetargetedClick || event.detail === 0) return;
      if (event.type === 'click') suppressRetargetedClick = false;
      if (!(event.target instanceof Node) || !trigger.current?.contains(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      trigger.current.focus();
    };
    document.addEventListener('pointerdown', closeFromRetargetedTouch, true);
    document.addEventListener('mousedown', consumeRetargetedClick, true);
    document.addEventListener('click', consumeRetargetedClick, true);
    return () => {
      document.removeEventListener('pointerdown', closeFromRetargetedTouch, true);
      document.removeEventListener('mousedown', consumeRetargetedClick, true);
      document.removeEventListener('click', consumeRetargetedClick, true);
    };
  }, [close, disabled]);

  return (
    <SelectContext.Provider value={{ trigger, host, surface }}>
      <Primitive.Root<string>
        {...props}
        actionsRef={actions}
        disabled={disabled}
        open={open}
        onOpenChange={(next, details) => {
          onOpenChange?.(next, details);
          if (openProp === undefined && !details.isCanceled) setUncontrolledOpen(next);
        }}
        onValueChange={value => {
          if (value !== null) onValueChange?.(value);
        }}
      />
    </SelectContext.Provider>
  );
}

export const SelectValue = Primitive.Value;

type WithClassName<Props> = Omit<Props, 'className'> & { className?: string };

export const SelectTrigger = forwardRef<HTMLButtonElement, WithClassName<Primitive.Trigger.Props>>(
  function SelectTrigger({ children, className, ...props }, forwardedRef) {
    const { trigger } = useSelectContext();
    const attach = useCallback((button: HTMLButtonElement | null) => {
      trigger.current = button;
      if (typeof forwardedRef === 'function') return forwardedRef(button);
      if (forwardedRef) forwardedRef.current = button;
    }, [forwardedRef, trigger]);

    return (
      <Primitive.Trigger
        {...props}
        ref={attach}
        data-slot="select-trigger"
        className={cn('ui-select-trigger ui-kit-select-trigger', className)}
      >
        {children}
        <ChevronDown aria-hidden="true" />
      </Primitive.Trigger>
    );
  },
);

type SelectContentProps = WithClassName<Primitive.Popup.Props>
  & Pick<Primitive.Positioner.Props, 'side' | 'align' | 'sideOffset' | 'alignOffset' | 'collisionPadding'>
  & { 'data-ui-surface'?: string };

export const SelectContent = forwardRef<HTMLDivElement, SelectContentProps>(
  function SelectContent({
    children, className, side = 'bottom', align = 'start', sideOffset = 6, alignOffset, collisionPadding = 12,
    'data-ui-surface': dataUiSurface, ...props
  }, ref) {
    const { host, surface } = useSelectContext();
    return (
      <Primitive.Portal container={host} data-slot="select-portal">
        <Primitive.Positioner
          data-slot="select-positioner"
          className="ui-positioner"
          positionMethod={popupPositionMethod(host)}
          alignItemWithTrigger={false}
          side={side}
          align={align}
          sideOffset={sideOffset}
          alignOffset={alignOffset}
          collisionPadding={collisionPadding}
        >
          <Primitive.Popup
            {...props}
            ref={ref}
            data-slot="select-content"
            data-ui-surface={dataUiSurface ?? surface}
            className={cn('ui-select-content ui-kit-select-content ui-dropdown-motion', className)}
          >
            <Primitive.ScrollUpArrow className="ui-select-scroll inset-x-0 top-0 z-10 bg-popover">
              <ChevronUp aria-hidden="true" />
            </Primitive.ScrollUpArrow>
            <Primitive.List className="ui-select-viewport" data-ui-surface={dataUiSurface ?? surface}>{children}</Primitive.List>
            <Primitive.ScrollDownArrow className="ui-select-scroll inset-x-0 bottom-0 z-10 bg-popover">
              <ChevronDown aria-hidden="true" />
            </Primitive.ScrollDownArrow>
          </Primitive.Popup>
        </Primitive.Positioner>
      </Primitive.Portal>
    );
  },
);

export const SelectItem = forwardRef<HTMLElement, WithClassName<Primitive.Item.Props>>(
  function SelectItem({ children, className, ...props }, ref) {
    return (
      <Primitive.Item
        {...props}
        ref={ref}
        data-slot="select-item"
        className={cn('ui-select-item', className)}
      >
        <Primitive.ItemText>{children}</Primitive.ItemText>
        <Primitive.ItemIndicator className={listPopupIndicatorClass}>
          <Check aria-hidden="true" />
        </Primitive.ItemIndicator>
      </Primitive.Item>
    );
  },
);
