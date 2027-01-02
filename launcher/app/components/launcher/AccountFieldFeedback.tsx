import {useEffect, useState} from 'react';
import {useLocale, type UiMessageKey} from '../../i18n';
import {FieldDescription} from '../../ui/field';
import {passwordMax, passwordMin, type PasswordStrength} from '../../../src/contracts/password-strength.mts';
import './account-field-feedback.css';

export function FieldError({id, error}: {id: string; error?: UiMessageKey}) {
  const {t} = useLocale();
  return error ? <FieldDescription id={id} className="account-field-error" role="alert">{t(error)}</FieldDescription> : null;
}

const levels = {
  PASSWORD_TOO_SHORT: [1, 'account.strengthShort'],
  PASSWORD_TOO_LONG: [1, 'account.passwordTooLong'],
  WEAK_PASSWORD: [2, 'account.strengthWeak'],
  acceptable: [3, 'account.strengthAcceptable'],
  strong: [4, 'account.strengthStrong'],
} as const;

export function PasswordStrengthMeter({password, email = '', username = ''}: {
  password: string; email?: string; username?: string;
}) {
  const {t} = useLocale();
  const [rating, setRating] = useState<PasswordStrength>();
  useEffect(() => {
    if (!password) {setRating(undefined);return;}
    if (password.length > passwordMax) {setRating('PASSWORD_TOO_LONG');return;}
    if ([...password].length < passwordMin) {setRating('PASSWORD_TOO_SHORT');return;}
    let current = true;
    const timer = window.setTimeout(async () => {
      try {
        const {estimate} = await import('../../services/password-strength');
        if (current) setRating(estimate(password, username, email));
      } catch {
        // A missing optional chunk must not prevent server-side validation.
        if (current) setRating(undefined);
      }
    }, 160);
    return () => {current = false; window.clearTimeout(timer);};
  }, [password, username, email]);
  if (!password) return null;
  const [level, label] = rating ? levels[rating] : [0, undefined];
  return <span className="password-strength" data-level={level} aria-live="polite">
    <span>{t('account.strength')}</span>
    <span className="password-strength-scale" aria-hidden="true">
      {[1,2,3,4].map(n => <i key={n} data-lit={n <= level || undefined}/>)}
    </span>
    <strong>{label && t(label)}</strong>
  </span>;
}
