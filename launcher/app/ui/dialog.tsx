import { useLocale } from '../i18n';
import type { ComponentPropsWithRef, ReactNode } from 'react';
import { Dialog as Primitive } from '@base-ui/react/dialog';
import { ArrowLeft, X } from 'lucide-react';
import { Button } from './button';
import { cn } from './utils';
import { useTransientHost } from '../components/FullscreenTransient';

export const Dialog = Primitive.Root;
export const DialogTrigger = Primitive.Trigger;
export const DialogClose = Primitive.Close;
export const DialogTitle = Primitive.Title;
export const DialogDescription = Primitive.Description;

export function DialogHeading({
  children,
  onBack,
  backLabel,
  disabled = false,
}: {
  children: ReactNode;
  onBack(): void;
  backLabel: string;
  disabled?: boolean;
}) {
  return (
    <header className="ui-kit-dialog-heading">
      <Button variant="ghost" size="icon-sm" onClick={onBack} disabled={disabled} aria-label={backLabel}>
        <ArrowLeft aria-hidden="true" />
      </Button>
      <Primitive.Title>{children}</Primitive.Title>
    </header>
  );
}

type DialogContentProps = Omit<ComponentPropsWithRef<typeof Primitive.Popup>, 'className'> & {
  className?: string;
  closeLabel?: string;
  showClose?: boolean;
  portalAnchor?: HTMLElement | null;
  overlayClassName?: string;
};

/** Keep the portal target stable as the player enters and exits fullscreen. */
export function DialogContent({
  children,
  className,
  closeLabel,
  showClose = true,
  portalAnchor,
  overlayClassName,
  ...props
}: DialogContentProps) {
  const { t } = useLocale();
  const host = useTransientHost(portalAnchor);
  if (!host) return null;
  return (
    <Primitive.Portal data-slot="dialog-portal" container={host}>
      <Primitive.Backdrop data-slot="dialog-overlay" className={cn('ui-kit-dialog-overlay', overlayClassName)} />
      <Primitive.Popup {...props} data-slot="dialog-content" className={cn('ui-kit-dialog', className)}>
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
