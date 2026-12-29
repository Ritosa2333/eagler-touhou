import {useRef} from 'react';
import {useHref} from 'react-router';
import {useSurfaceLayerState} from '../../navigation/surface-layer';
import {useLocale} from '../../i18n';
import {Button} from '../../ui/button';
import {Check} from '../../ui/controls';
import {Dialog, DialogClose, DialogContent, DialogTitle} from '../../ui/dialog';
import {renderHelpContent} from '../documents/content';
import '../../ui/document-body.css';

export function RegistrationTerms({accepted, disabled, onChange}: {
  accepted: boolean;
  disabled: boolean;
  onChange(accepted: boolean): void;
}) {
  const {locale, t} = useLocale();
  const termsHref = useHref('/terms.html');
  const checkbox = useRef<HTMLButtonElement>(null);
  const readingPane = useRef<HTMLElement>(null);
  const [open, setOpen] = useSurfaceLayerState<boolean>('registration-terms',false);

  return <>
    <label className="account-terms-check" htmlFor="registration-terms">
      <Check id="registration-terms" ref={checkbox} checked={accepted} disabled={disabled} aria-haspopup="dialog"
        onCheckedChange={checked => {
          if (checked) {
            setOpen(true);
          } else {
            onChange(false);
          }
        }}/>
      {t('account.termsConsent')}
    </label>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="account-terms-dialog" aria-describedby={undefined}
        onOpenAutoFocus={event => {
          event.preventDefault();
          readingPane.current?.focus({preventScroll: true});
        }}
        onCloseAutoFocus={event => {
          event.preventDefault();
          checkbox.current?.focus({preventScroll: true});
        }}>
        <DialogTitle>{t('document.terms')}</DialogTitle>
        <section className="account-terms-reading ui-document ui-document--fumadocs prose" lang={locale}
          aria-label={t('document.terms')} ref={readingPane}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: The scroll pane must be reachable by keyboard to read the terms.
          tabIndex={0}>
          {renderHelpContent(t('content.terms'), new URL(termsHref, 'https://eagler.invalid'), locale)}
          <div className="account-terms-actions">
            <DialogClose asChild><Button variant="outline">{t('action.cancel')}</Button></DialogClose>
            <Button onClick={() => {
              onChange(true);
              setOpen(false);
            }}>{t('account.termsAgree')}</Button>
          </div>
        </section>
      </DialogContent>
    </Dialog>
  </>;
}
