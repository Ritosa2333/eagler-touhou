import { useLocale } from '../i18n';
import { useCallback, type ComponentPropsWithRef, type RefObject } from 'react';
import { setDialogOrigin } from './surface-motion';
import { Dialog as Primitive } from '@base-ui/react/dialog';
import { X } from 'lucide-react';
import { Button } from './button';
import { cn } from './utils';
import { useTransientHost } from '../components/FullscreenTransient';

export const Dialog = Primitive.Root;
export const DialogTrigger = Primitive.Trigger;
export const DialogClose = Primitive.Close;
export const DialogTitle = Primitive.Title;
export const DialogDescription = Primitive.Description;

type DialogContentProps = Omit<ComponentPropsWithRef<typeof Primitive.Popup>, 'className'> & {
  className?: string;
  closeLabel?: string;
  showClose?: boolean;
  portalAnchor?: HTMLElement | null;
  originRef?: RefObject<HTMLElement | null>;
  overlayClassName?: string;
};

/** Keep the portal target stable as the player enters and exits fullscreen. */
export function DialogContent({
  children,
  className,
  closeLabel,
  showClose = true,
  portalAnchor,
  originRef,
  ref,
  overlayClassName,
  ...props
}: DialogContentProps) {
  const { t } = useLocale();
  const host = useTransientHost(portalAnchor);
  const anchorPopup = useCallback((node: HTMLDivElement | null) => {
    if (node && originRef) setDialogOrigin(node, originRef.current);
    if (typeof ref === 'function') return ref(node);
    if (ref) ref.current = node;
  }, [ref, originRef]);
  if (!host) return null;
  return (
    <Primitive.Portal data-slot="dialog-portal" container={host}>
      <Primitive.Backdrop data-slot="dialog-overlay" className={cn('ui-kit-dialog-overlay', overlayClassName)} />
      <Primitive.Popup {...props} ref={originRef ? anchorPopup : ref} data-anchored={originRef ? '' : undefined}
        data-slot="dialog-content" className={cn('ui-kit-dialog', className)}>
        {children}
        {showClose && (
          <Primitive.Close
            data-slot="dialog-close"
            render={
              <Button
                variant="ghost"
                size="icon"
                className="ui-kit-dialog-close"
                aria-label={closeLabel ?? t('action.close')}
              />
            }
          >
            <X aria-hidden="true" />
          </Primitive.Close>
        )}
      </Primitive.Popup>
    </Primitive.Portal>
  );
}
