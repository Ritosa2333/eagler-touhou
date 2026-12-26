import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type RefObject,
} from 'react';
import { Popover as Primitive } from '@base-ui/react/popover';
import { uiPortalHost } from './portal';
import { cn } from './utils';

const Context = createContext<{ trigger: RefObject<HTMLElement | null>; host?: HTMLElement }>({
  trigger: { current: null },
});
export const PopoverClose = Primitive.Close;
export function Popover({ onOpenChange, ...props }: ComponentPropsWithoutRef<typeof Primitive.Root>) {
  const trigger = useRef<HTMLElement>(null),
    [host, setHost] = useState<HTMLElement>();
  useEffect(() => {
    if (props.open) setHost(uiPortalHost(trigger.current));
  }, [props.open]);
  return (
    <Context value={{ trigger, host }}>
      <Primitive.Root
        {...props}
        onOpenChange={(open, details) => {
          if (open) setHost(uiPortalHost(trigger.current));
          onOpenChange?.(open, details);
        }}
      />
    </Context>
  );
}
export function PopoverTrigger(props: ComponentPropsWithoutRef<typeof Primitive.Trigger>) {
  const { trigger } = useContext(Context);
  const attach = useCallback(
    (element: HTMLElement | null) => {
      trigger.current = element;
    },
    [trigger],
  );
  return <Primitive.Trigger data-slot="popover-trigger" {...props} ref={attach} />;
}
type PopoverContentProps = Omit<Primitive.Popup.Props, 'className'> & { className?: string } & Pick<
    Primitive.Positioner.Props,
    'align' | 'side' | 'sideOffset' | 'collisionPadding'
  >;

export function PopoverContent({
  className,
  side = 'bottom',
  align = 'start',
  sideOffset = 6,
  collisionPadding = 12,
  ...props
}: PopoverContentProps) {
  return (
    <Primitive.Portal data-slot="popover-portal" container={useContext(Context).host}>
      <Primitive.Positioner
        className="ui-positioner"
        side={side}
        align={align}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
      >
        <Primitive.Popup {...props} data-slot="popover-content" className={cn('ui-menu', className)} />
      </Primitive.Positioner>
    </Primitive.Portal>
  );
}
