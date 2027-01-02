import {loginDestination, notifyAccountChange, useAccountSession} from '../../services/account-session';
import {accountRequest, AccountRequestError, mailCaptchaError, accountInputError} from '../../services/account-client';
import {Input} from '../../ui/input';
import {Button} from '../../ui/button';
import {FormCallout} from '../../ui/form-callout';
import {FieldHelp} from '../../ui/field-help';
import {AccountFormLoading, AccountPageFrame} from './AccountPageLoading';
import {BookButton} from './BookButton';
import {useEffect, useLayoutEffect, useRef, useState, type FormEvent} from 'react';
import {AccountLoginForm} from './AccountLoginForm';
import {normalizePublicNickname} from '../../../src/contracts/public-nickname.mts';
import {passwordMax, passwordMin} from '../../../src/contracts/password-strength.mts';
import {FieldError, PasswordStrengthMeter} from './AccountFieldFeedback';
import {PasswordField} from './PasswordField';
import {PasswordResetForm} from './PasswordResetForm';
import {useHref, useLocation, useNavigate, useSearchParams} from 'react-router';
import {withUiLanguage} from '../../../src/launcher/i18n.mts';
import {RegistrationTerms} from './RegistrationTerms';
import {useLocale, type UiMessageKey} from '../../i18n';
import {LauncherBack} from './LauncherBack';
import {localeHome} from '../../../src/launcher/i18n.mts';

type RegistrationChallenge = {challengeId: string; expiresAt: number};
type RegistrationField = 'username' | 'nickname' | 'email' | 'password' | 'confirmation' | 'code';
type FieldErrors = Partial<Record<RegistrationField, UiMessageKey>>;
type AccountMode = 'login' | 'register' | 'reset';

export function AccountPage(props: {artworkSrc?:string}) {
  const {t, locale} = useLocale(), {state,retry} = useAccountSession();
  const [search] = useSearchParams();
  const resetFormVisible = state.status === 'guest' && search.get('mode') === 'reset';
  useEffect(() => {if (state.status === 'member') location.replace(loginDestination());}, [state.status]);
  return <AccountPageFrame artworkSrc={props.artworkSrc} busy={state.status === 'loading'}>
      {!resetFormVisible && <div className="account-toolbar">
        <LauncherBack href={localeHome(locale)} className="launcher-mobile-back" replace returnToEntry/>
      </div>}
      {state.status === 'guest' ? <AccountForm/> : state.status === 'error' ?
        <div className="account-content"><BookButton variant="action" className="account-submit" onClick={retry}>{t('account.requestFailed')}</BookButton></div> :
        <AccountFormLoading/>}
  </AccountPageFrame>;
}
function AccountForm() {
  const {locale, t} = useLocale();
  const privacyHref = useHref('/privacy.html');
  const [search, setSearch] = useSearchParams();
  const {state} = useLocation(), navigate = useNavigate();
  const registering = search.get('mode') === 'register';
  const resetting = search.get('mode') === 'reset';
  const entryInput = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const focusMode = useRef<AccountMode | null>(null);
  const activeMode = resetting ? 'reset' : registering ? 'register' : 'login';
  const changeMode = (mode: AccountMode, keyboard: boolean) => {
    focusMode.current = keyboard ? mode : null;
    if (resetting && mode === 'login' && state?.accountResetFromLogin === true) {
      void navigate(-1);
      return;
    }
    setSearch(previous => {
      const next = new URLSearchParams(previous);
      if (mode === 'login') next.delete('mode');
      else next.set('mode', mode);
      return next;
    }, {replace:mode !== 'reset',state:{...state,accountResetFromLogin:mode === 'reset'}});
  };
  useLayoutEffect(() => {
    if (focusMode.current !== activeMode) return;
    focusMode.current = null;
    (entryInput.current?.disabled ? codeInput.current : entryInput.current)?.focus({preventScroll: true});
  }, [activeMode]);
  const [username, setUsername] = useState(''), [email, setEmail] = useState('');
  const [registrationPassword, setRegistrationPassword] = useState(''), [confirmation, setConfirmation] = useState('');
  const [nickname, setNickname] = useState(''), [busy, setBusy] = useState(false), [apiError, setApiError] = useState<UiMessageKey | null>(null);
  const [challenge, setChallenge] = useState<RegistrationChallenge | null>(null);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const registrationLocked = challenge !== null;
  const [code, setCode] = useState('');
  useEffect(() => {if (registrationLocked) codeInput.current?.focus();}, [registrationLocked]);
  const [remaining, setRemaining] = useState(0), [registrationExpired, setRegistrationExpired] = useState(false);
  const [message, setMessage] = useState<UiMessageKey | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const form = useRef<HTMLFormElement>(null);
  const pendingFocus = useRef(false);
  const showErrors = (next: FieldErrors) => {
    pendingFocus.current = true;
    setErrors(next);
  };
  useLayoutEffect(() => {
    if (!pendingFocus.current || busy || !Object.keys(errors).length) return;
    pendingFocus.current = false;
    form.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]:enabled')?.focus();
  }, [errors, busy]);
  const clearError = (field: string) => {
    setApiError(null);
    setErrors(previous => {
      const next = {...previous};
      delete next[field as RegistrationField];
      if (field === 'password') delete next.confirmation;
      return next;
    });
  };
  const mismatch = confirmation.length > 0 && registrationPassword !== confirmation;
  const fieldError = (field: RegistrationField) =>
    field === 'confirmation' && mismatch ? 'account.passwordMismatch' : errors[field];
  const fieldProps = (field: RegistrationField, help?: string) => ({
    'aria-invalid': fieldError(field) ? true : undefined,
    'aria-describedby': [help, fieldError(field) && `register-${field}-error`].filter(Boolean).join(' ') || undefined,
  });
  const feedback = (field: RegistrationField) =>
    <FieldError id={`register-${field}-error`} error={fieldError(field)}/>;
  const normalizedNickname = normalizePublicNickname(nickname);
  useEffect(() => {
    if (!remaining) return;
    const timer = window.setTimeout(() => setRemaining(value => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [remaining]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: A sent registration draft stays bound to its challenge across modes.
  useEffect(() => {
    setApiError(null); setMessage(null); setErrors({});
    if (!registrationLocked) {
      setChallenge(null); setRemaining(0); setRegistrationPassword(''); setConfirmation(''); setCode(''); setRegistrationExpired(false); setTermsAccepted(false);
    }
  }, [registering, resetting]);
  const registrationError = (cause: unknown, operation: 'start' | 'resend' | 'verify') => {
    const code = cause instanceof AccountRequestError ? cause.code : '';
    const status = cause instanceof AccountRequestError ? cause.status : undefined;
    if (status === 410) {setRegistrationExpired(true);return;}
    const captcha = mailCaptchaError(cause);
    if (captcha) {setApiError(captcha);return;}
    const inputError = accountInputError(cause);
    const problem = (field: RegistrationField, key: UiMessageKey) => {
      if (field !== 'code' && registrationLocked) {
        setChallenge(null); setCode(''); setRemaining(0);
      }
      showErrors({[field]: key});
    };
    if (inputError) return problem(inputError === 'account.disposableEmail' ? 'email' : 'password', inputError);
    if (code === 'INVALID_EMAIL') return problem('email', 'account.emailInvalid');
    if (code === 'INVALID_USERNAME') return problem('username', 'account.usernameFormat');
    if (code === 'INVALID_NICKNAME') return problem('nickname', 'account.nicknameFormat');
    if (code === 'USERNAME_REJECTED') return problem('username', 'account.usernameRejected');
    if (code === 'NICKNAME_REJECTED') return problem('nickname', 'account.nicknameRejected');
    if (['USERNAME_IS_ALREADY_TAKEN', 'USERNAME_ALREADY_EXISTS'].includes(code)) return problem('username', 'account.usernameInUse');
    if (status === 409 || ['USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL', 'USER_ALREADY_EXISTS'].includes(code))
      return problem('email', 'account.emailInUse');
    if (code === 'CONTENT_REJECTED') {
      setChallenge(null); setCode(''); setRemaining(0);
      setApiError('account.nameRejected');
      return;
    }
    if (code === 'REVIEW_UNAVAILABLE') {setApiError('chat.reviewUnavailable');return;}
    if (status === 429 || code === 'TOO_MANY_REQUESTS') {setApiError('account.tooManyRequests');return;}
    if (operation === 'verify' && (status === 400 || ['INVALID_OTP', 'INVALID_EMAIL_OTP', 'OTP_EXPIRED', 'VERIFICATION_CODE_EXPIRED'].includes(code)))
      return problem('code', 'account.codeInvalid');
    setApiError('account.requestFailed');
  };
  const sendCode = async () => {
    if (busy || remaining || !termsAccepted) return;
    setErrors({}); setMessage(null); setApiError(null);
    const codeTarget = email.trim();
    if (!registrationLocked) {
      const invalid: FieldErrors = {};
      if (!username.trim()) invalid.username = 'account.usernameRequired';
      else if (!/^[A-Za-z0-9_.]{3,12}$/.test(username.trim())) invalid.username = 'account.usernameFormat';
      if (!nickname.trim()) invalid.nickname = 'account.nicknameRequired';
      else if ([...nickname.trim()].length > 12) invalid.nickname = 'account.nicknameLength';
      else if (normalizedNickname !== nickname.trim()) invalid.nickname = 'account.nicknameFormat';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(codeTarget) || codeTarget.length > 254 || form.current?.querySelector<HTMLInputElement>('[name=email]')?.validity.typeMismatch)
        invalid.email = 'account.emailInvalid';
      if (!registrationPassword) invalid.password = 'account.passwordRequired';
      else if ([...registrationPassword].length < passwordMin) invalid.password = 'account.passwordLength';
      else if (registrationPassword.length > passwordMax) invalid.password = 'account.passwordTooLong';
      if (registrationPassword !== confirmation) invalid.confirmation = 'account.passwordMismatch';
      if (Object.keys(invalid).length) {showErrors(invalid);return;}
    }
    setBusy(true);
    try {
      if (registrationLocked) {
        if (!challenge) throw new AccountRequestError('ACCOUNT_REQUEST_FAILED');
        const result = await accountRequest<{expiresAt: number}>('account/register/resend', {
          challengeId: challenge.challengeId, email: codeTarget, password: registrationPassword,
        }, {emailCaptcha: true});
        if (!Number.isFinite(result?.expiresAt)) throw new AccountRequestError('ACCOUNT_RESPONSE_INVALID');
        setChallenge({...challenge, expiresAt: result.expiresAt});
      } else {
        const result = await accountRequest<RegistrationChallenge>('account/register/start', {
          email: codeTarget, username: username.trim(), name: nickname.trim(), password: registrationPassword,
        }, {emailCaptcha: true});
        if (typeof result?.challengeId !== 'string' || !result.challengeId || !Number.isFinite(result.expiresAt))
          throw new AccountRequestError('ACCOUNT_RESPONSE_INVALID');
        setChallenge(result);
      }
      setRegistrationExpired(false); setRemaining(60); setMessage('account.codeSent');
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') return;
      registrationError(cause, registrationLocked ? 'resend' : 'start');
    }
    finally {setBusy(false);}
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !termsAccepted) return;
    if (!registrationLocked) {await sendCode(); return;}
    setErrors({}); setMessage(null); setApiError(null);
    if (!challenge || registrationExpired || code.length !== 6) {showErrors({code:'account.codeRequired'}); return;}
    setBusy(true);
    try {
      await accountRequest('account/register/verify', {
        challengeId: challenge.challengeId, email: email.trim(), otp: code, password: registrationPassword,
      });
      notifyAccountChange();
      window.location.replace(loginDestination());
    } catch (cause) {
      registrationError(cause, 'verify');
    }
    finally {setBusy(false);}
  };
  const [privacyBefore, privacyAfter] = t('account.registrationPrivacy', {policy: '{policy}'}).split('{policy}');
  if (resetting) return <div className="account-content"><PasswordResetForm emailInputRef={entryInput} onBack={keyboard => changeMode('login', keyboard)}/></div>;
  if (!registering) return <div className="account-content">
    <div className="account-mode-content">
      <header><h1 id="account-title">{t('account.login')}</h1></header>
      <AccountLoginForm inputRef={entryInput} onModeChange={changeMode} onSuccess={() => window.location.replace(loginDestination())}/>
    </div>
  </div>;
  return <><div className="account-content">
        <div key={activeMode} className="account-mode-content">
        <header><h1 id="account-title">{t('account.registerTitle')}</h1></header>
        <form ref={form} method="post" noValidate onSubmit={submit} aria-busy={busy}
          onChange={event => {if (event.target instanceof HTMLInputElement) clearError(event.target.name);}}>
          <div className="grid min-w-0 gap-2">
            <div className="flex items-center gap-1">
              <label htmlFor="account-username">{t('account.username')}</label>
              <FieldHelp id="account-username-help" label={t('account.username')}>{t('account.usernameHelp')}</FieldHelp>
            </div>
            <Input id="account-username" {...fieldProps('username', 'account-username-help')} ref={entryInput} className="max-[959px]:text-base" name="username" autoComplete="username" minLength={3} maxLength={12} pattern="[A-Za-z0-9_.]{3,12}" required disabled={busy || registrationLocked} value={username} onChange={event => setUsername(event.target.value)}/>
            {feedback('username')}
          </div>
          <div className="grid min-w-0 gap-2">
            <div className="flex items-center gap-1">
              <label htmlFor="account-nickname">{t('account.nickname')}</label>
              <FieldHelp id="account-nickname-help" label={t('account.nickname')}>{t('account.nicknameHelp')}</FieldHelp>
            </div>
            <Input id="account-nickname" {...fieldProps('nickname', 'account-nickname-help')} className="max-[959px]:text-base" name="nickname" required maxLength={24} disabled={busy || registrationLocked} value={nickname} onChange={event => setNickname(event.target.value)}/>
            {feedback('nickname')}
            {errors.nickname === 'account.nicknameFormat' && normalizedNickname && normalizedNickname !== nickname.trim() &&
              <BookButton variant="quiet" type="button" className="justify-self-start" onClick={() => {
                setNickname(normalizedNickname); clearError('nickname');
                form.current?.querySelector<HTMLInputElement>('[name=nickname]')?.focus();
              }}>{t('account.nicknameSuggestion', {name: normalizedNickname})}</BookButton>}
          </div>
          <div className="grid min-w-0 gap-2">
            <label htmlFor="account-email">{t('account.email')}</label>
            <Input id="account-email" {...fieldProps('email')} className="max-[959px]:text-base" name="email" type="email" autoComplete="email" required disabled={busy || registrationLocked} value={email} onChange={event => setEmail(event.target.value)} placeholder="name@example.com"/>
            {feedback('email')}
          </div>
          <div className="grid min-w-0 gap-2">
            <label htmlFor="account-password">{t('account.password')}</label>
            <PasswordField id="account-password" {...fieldProps('password')} name="password" autoComplete="new-password" minLength={passwordMin} maxLength={passwordMax} required disabled={busy || registrationLocked} value={registrationPassword} onChange={event => setRegistrationPassword(event.target.value)} placeholder={t('account.newPasswordPlaceholder')}/>
            {!registrationLocked && <PasswordStrengthMeter password={registrationPassword} username={username} email={email}/>}
            {feedback('password')}
          </div>
          <div className="grid min-w-0 gap-2">
            <label htmlFor="account-password-confirmation">{t('account.confirmPassword')}</label>
            <PasswordField id="account-password-confirmation" {...fieldProps('confirmation')} name="confirmation" autoComplete="new-password" maxLength={passwordMax} required disabled={busy || registrationLocked} value={confirmation} onChange={event => setConfirmation(event.target.value)}/>
            {feedback('confirmation')}
          </div>
          {registrationLocked && <div className="account-code-field">
            <label htmlFor="account-registration-code">{t('account.emailCode')}</label>
            <div className="account-code"><Input id="account-registration-code" {...fieldProps('code')} ref={codeInput} className="max-[959px]:text-base" name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required disabled={busy || registrationExpired} value={code} onChange={event => setCode(event.target.value.replace(/\D/g, ''))} placeholder={t('account.codePlaceholder')}/><BookButton variant="action" type="button" disabled={busy || registrationExpired || remaining > 0 || !termsAccepted} onClick={sendCode}>{remaining ? `${remaining}s` : t('account.resendCode')}</BookButton></div>
            {feedback('code')}
          </div>}
          {apiError && <FormCallout type="error" role="alert">{t(apiError)}</FormCallout>}
          {registrationExpired && <><FormCallout type="warning" role="status">{t('account.codeExpired')}</FormCallout><BookButton variant="action" type="button" className="account-edit-details" disabled={busy} onClick={() => {setChallenge(null); setRegistrationExpired(false); setRemaining(0); setCode(''); setApiError(null); setErrors({}); setMessage(null);}}>{t('account.editDetails')}</BookButton></>}
          {message && <FormCallout type="success" role="status">{t(message)}</FormCallout>}
          <RegistrationTerms accepted={termsAccepted} disabled={busy} onChange={setTermsAccepted}/>
          <BookButton variant="primary" type="submit" className="account-submit" disabled={busy || registrationExpired || !termsAccepted}>{t(registrationLocked ? 'account.register' : 'account.requestCode')}</BookButton>
        </form>
        <div className="account-form-actions">
          <Button variant="link" className="account-switch account-text-action px-0 text-muted-foreground hover:no-underline" disabled={busy} onClick={event => changeMode('login', event.detail === 0)}>{t('account.backToLogin')}</Button>
        </div>
        </div>
  </div>
  <p className="account-privacy">
    {privacyBefore}<a href={withUiLanguage(privacyHref, locale)} target="_blank" rel="noopener noreferrer">{t('document.privacy')}</a>{privacyAfter}
  </p>
  </>;
}
