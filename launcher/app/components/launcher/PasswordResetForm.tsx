import {useEffect, useRef, useState, type FormEvent, type Ref} from 'react';
import {ArrowLeft} from 'lucide-react';
import {accountRequest, AccountRequestError, mailCaptchaError, accountInputError} from '../../services/account-client';
import {useLocale, type UiMessageKey} from '../../i18n';
import {Input} from '../../ui/input';
import {FormCallout} from '../../ui/form-callout';
import {BookButton} from './BookButton';
import {FieldError, PasswordStrengthMeter} from './AccountFieldFeedback';
import {passwordMax, passwordMin} from '../../../src/contracts/password-strength.mts';
import {PasswordField} from './PasswordField';

export function PasswordResetForm({emailInputRef, onBack}: {emailInputRef: Ref<HTMLInputElement>; onBack(keyboard: boolean): void}) {
  const {t} = useLocale();
  const [email, setEmail] = useState(''), [code, setCode] = useState('');
  const [password, setPassword] = useState(''), [confirmation, setConfirmation] = useState('');
  const [sent, setSent] = useState(false), [done, setDone] = useState(false), [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState(0), [error, setError] = useState<UiMessageKey | null>(null);
  const passwordError = error === 'account.passwordWeak' || error === 'account.passwordLength' || error === 'account.passwordTooLong' ? error : undefined;
  const codeError = error === 'account.codeRequired' || error === 'account.codeInvalid' ? error : undefined;
  const emailError = error === 'account.emailInvalid' || error === 'account.disposableEmail' ? error : undefined;
  const mismatch = error === 'account.passwordMismatch' || (confirmation.length > 0 && password !== confirmation);
  const task = useRef<AbortController | null>(null), codeInput = useRef<HTMLInputElement>(null);
  useEffect(() => () => task.current?.abort(), []);
  useEffect(() => {
    if (!remaining) return;
    const timer = setTimeout(() => setRemaining(value => Math.max(0, value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [remaining]);
  useEffect(() => {if (sent) codeInput.current?.focus();}, [sent]);
  useEffect(() => {
    if (!error || busy) return;
    const field = passwordError ? 'password' : codeError ? 'code' : emailError ? 'email' : mismatch ? 'confirmation' : null;
    if (field) document.getElementById(`account-reset-${field}`)?.focus();
  }, [error, busy, passwordError, codeError, emailError, mismatch]);
  const request = async (reset: boolean) => {
    if (busy || (!reset && remaining)) return;
    setError(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {setError('account.emailInvalid');return;}
    if (reset) {
      if (!/^[0-9]{6}$/.test(code)) {setError('account.codeRequired');return;}
      if ([...password].length < passwordMin) {setError('account.passwordLength');return;}
      if (password !== confirmation) {setError('account.passwordMismatch');return;}
    }
    const controller = new AbortController();
    task.current = controller; setBusy(true);
    try {
      const result = await accountRequest<{success: boolean}>(`auth/email-otp/${reset ? 'reset-password' : 'request-password-reset'}`,
        reset ? {email: email.trim(), otp: code, password} : {email: email.trim()}, {signal: controller.signal, emailCaptcha: !reset});
      if (result?.success !== true) throw new AccountRequestError('ACCOUNT_RESPONSE_INVALID');
      if (reset) {setDone(true);setPassword('');setConfirmation('');setCode('');}
      else {setSent(true);setRemaining(60);}
    } catch (cause) {
      if (controller.signal.aborted || cause instanceof DOMException && cause.name === 'AbortError') return;
      const code = cause instanceof AccountRequestError ? cause.code : '';
      setError(mailCaptchaError(cause) ?? accountInputError(cause) ?? (cause instanceof AccountRequestError && cause.status === 429 || code === 'TOO_MANY_REQUESTS' ? 'account.tooManyRequests'
        : ['INVALID_OTP', 'INVALID_EMAIL_OTP', 'OTP_EXPIRED', 'VERIFICATION_CODE_EXPIRED'].includes(code) ? 'account.codeInvalid' : 'account.requestFailed'));
    } finally {if (!controller.signal.aborted) setBusy(false);}
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {event.preventDefault();void request(sent);};
  return <div className="account-mode-content">
    <BookButton variant="quiet" className="account-back" onClick={event => onBack(event.detail === 0)}><ArrowLeft aria-hidden="true"/>{t('account.backToLogin')}</BookButton>
    <header><h1 id="account-title">{t('account.resetPassword')}</h1></header>
    {done ? <div className="account-reset-success"><FormCallout type="success" role="status">{t('account.passwordResetDone')}</FormCallout><BookButton variant="primary" className="account-submit" onClick={event => onBack(event.detail === 0)}>{t('account.login')}</BookButton></div> :
      <form method="post" onSubmit={submit} aria-busy={busy}>
        <div className="grid gap-2"><label htmlFor="account-reset-email">{t('account.email')}</label>
          <Input id="account-reset-email" aria-invalid={!!emailError || undefined} aria-describedby={emailError && 'reset-email-error'} ref={emailInputRef} className="max-[959px]:text-base" name="email" type="email" autoComplete="email" required disabled={busy || sent} value={email} onChange={event => {setEmail(event.target.value);if (emailError) setError(null);}} placeholder="name@example.com"/>
          <FieldError id="reset-email-error" error={emailError}/>
        </div>
        {sent && <>
          <FormCallout type="success" role="status">{t('account.resetCodeSent')}</FormCallout>
          <div className="account-code-field">
            <label htmlFor="account-reset-code">{t('account.emailCode')}</label>
            <div className="account-code"><Input id="account-reset-code" aria-invalid={!!codeError || undefined} aria-describedby={codeError && 'reset-code-error'} ref={codeInput} className="max-[959px]:text-base" name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={event => setCode(event.target.value.replace(/\D/g, ''))} placeholder={t('account.codePlaceholder')}/><BookButton variant="action" type="button" disabled={busy || remaining > 0} onClick={() => void request(false)}>{remaining ? `${remaining}s` : t('account.resendCode')}</BookButton></div>
            <FieldError id="reset-code-error" error={codeError}/>
          </div>
          <div className="grid gap-2">
            <label htmlFor="account-reset-password">{t('account.newPassword')}</label>
            <PasswordField id="account-reset-password" name="password" autoComplete="new-password" minLength={passwordMin} maxLength={passwordMax} aria-invalid={!!passwordError || undefined} aria-describedby={passwordError && 'reset-password-error'} required disabled={busy} value={password} onChange={event => {setPassword(event.target.value);if (passwordError || error === 'account.passwordMismatch') setError(null);}} placeholder={t('account.newPasswordPlaceholder')}/>
            <PasswordStrengthMeter password={password} email={email}/>
            <FieldError id="reset-password-error" error={passwordError}/>
          </div>
          <div className="grid gap-2">
            <label htmlFor="account-reset-confirmation">{t('account.confirmPassword')}</label>
            <PasswordField id="account-reset-confirmation" name="confirmation" autoComplete="new-password" maxLength={passwordMax} required disabled={busy} value={confirmation} onChange={event => {setConfirmation(event.target.value);if (error === 'account.passwordMismatch') setError(null);}} aria-invalid={mismatch || undefined} aria-describedby={mismatch ? 'reset-confirmation-error' : undefined}/>
            <FieldError id="reset-confirmation-error" error={mismatch ? 'account.passwordMismatch' : undefined}/>
          </div>
        </>}
        {error && !passwordError && !codeError && !emailError && error !== 'account.passwordMismatch' && <FormCallout type="error" role="alert">{t(error)}</FormCallout>}
        <BookButton variant="primary" type="submit" className="account-submit" disabled={busy}>{sent ? t('account.resetPassword') : t('account.requestCode')}</BookButton>
        {sent && <BookButton variant="quiet" type="button" disabled={busy} onClick={() => {setSent(false);setRemaining(0);setCode('');setPassword('');setConfirmation('');setError(null);}}>{t('account.editDetails')}</BookButton>}
      </form>}
  </div>;
}
