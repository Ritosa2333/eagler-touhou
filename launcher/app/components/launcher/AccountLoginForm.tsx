import {ArrowRight} from 'lucide-react';
import {useState, type FormEvent, type RefObject} from 'react';
import {useLocale, type UiMessageKey} from '../../i18n';
import {accountRequest, AccountRequestError, accountInputError, mailCaptchaError} from '../../services/account-client';
import {notifyAccountChange} from '../../services/account-session';
import {Button} from '../../ui/button';
import {FormCallout} from '../../ui/form-callout';
import {Input} from '../../ui/input';
import {AppLink} from './AppLink';
import {BookButton} from './BookButton';
import {PasswordField} from './PasswordField';
import './account-page.css';

type Mode = 'register' | 'reset';
type LoginProps = {
  inputRef?: RefObject<HTMLInputElement | null>;
  onSuccess: () => void;
} & ({onModeChange: (mode: Mode, keyboard: boolean) => void} |
     {links: Record<Mode, string>; nativeLinks?: boolean; onNavigate: () => void});

export function AccountLoginForm(props: LoginProps) {
  const {t} = useLocale();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<UiMessageKey | null>(null);
  const [identity, setIdentity] = useState('');
  const [password, setPassword] = useState('');
  const ticket = 'links' in props;
  const passwordId = ticket ? 'ticket-password' : 'account-password';
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (identity.includes('@')) await accountRequest('auth/sign-in/email', {email: identity.trim(), password});
      else await accountRequest('auth/sign-in/username', {username: identity.trim(), password});
      notifyAccountChange();
      props.onSuccess();
    } catch (cause) {
      const code = cause instanceof AccountRequestError ? cause.code : '';
      const invalid = cause instanceof AccountRequestError && cause.status === 401 ||
        code === 'INVALID_EMAIL_OR_PASSWORD' || code === 'INVALID_USERNAME_OR_PASSWORD';
      setError(mailCaptchaError(cause) ?? accountInputError(cause) ?? (invalid ? 'account.credentialsInvalid'
        : code === 'TOO_MANY_REQUESTS' ? 'account.tooManyRequests' : 'account.requestFailed'));
    } finally {setBusy(false);}
  }
  function action(mode: Mode) {
    const label = mode === 'register' ? t(ticket ? 'account.register' : 'account.registerTitle') : t('account.forgotPassword');
    const className = mode === 'register' ? 'account-switch account-text-action' : 'account-forgot account-text-action';
    if (ticket) return <AppLink className={className} href={props.links[mode]} rememberEntry
      reloadDocument={props.nativeLinks} onClick={props.onNavigate}>{label}</AppLink>;
    return <Button variant="link" size={mode === 'reset' ? 'sm' : undefined} type="button" disabled={busy}
      className={className + ' px-0 text-muted-foreground hover:no-underline'}
      onClick={event => props.onModeChange(mode, event.detail === 0)}>{label}</Button>;
  }
  return <>
    <form className="account-login-form" method="post" onSubmit={submit} aria-busy={busy}
      onChange={() => {if (error) setError(null);}}>
      {ticket && <h2>{t('account.login')}</h2>}
      <label className="account-identity-field"><span>{t('account.identity')}</span>
        <Input ref={props.inputRef} name="identity" autoComplete="username" required className="max-[959px]:text-base"
          value={identity} onChange={event => setIdentity(event.target.value)}/></label>
      <div className="account-password-field">
        <label htmlFor={passwordId}>{t('account.password')}</label>
        <PasswordField id={passwordId} name="password" autoComplete="current-password" maxLength={128}
          required disabled={busy} value={password} onChange={event => setPassword(event.target.value)}/>
        {!ticket && action('reset')}
      </div>
      {error && (ticket ? <span className="ticket-error" role="alert">{t(error)}</span> :
        <FormCallout type="error" role="alert">{t(error)}</FormCallout>)}
      {ticket && <div className="account-login-actions">{action('reset')}{action('register')}</div>}
      <BookButton variant={ticket ? 'unstyled' : 'primary'} type="submit" className="account-submit" disabled={busy}>
        {ticket ? <><span>{t('account.login')}</span><ArrowRight aria-hidden="true"/></> : t('account.login')}
      </BookButton>
    </form>
    {!ticket && <div className="account-form-actions">{action('register')}</div>}
  </>;
}
