import type {CloudSaveSync} from '../../services/cloud-save-sync';
import {useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent} from 'react';
import {Link, useLocation} from 'react-router';
import {ChevronLeft, ChevronRight, Eye, EyeOff, Gamepad2, Star, ImagePlus, LoaderCircle, Plus, Save, ShieldCheck, Trash2, UserRound} from 'lucide-react';
import {Input, Textarea} from '../../ui/input';
import {Button} from '../../ui/button';
import {Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger} from '../../ui/dialog';
import {Toggle} from '../../ui/controls';
import {Field, FieldContent, FieldGroup, FieldLabel} from '../../ui/field';
import {animateSurface} from '../../ui/surface-motion';
import {AccountRequestError,accountRequest,accountInputError,mailCaptchaError,notifyPublicProfileChange} from '../../services/account-client';
import {notifyAccountChange,notifyRoomProfileChange} from '../../services/account-session';
import {prepareCroppedProfileImage, prepareStoredAvatarThumbnail, validateProfileImage, ProfileImageError, type ProfileImageCrop, type ProfileImageKind} from '../../services/profile-image';
import {useLocale, type UiMessageKey} from '../../i18n';
import {useUnsavedChanges} from '../../navigation/unsaved-changes';
import {useSurfaceLayerState} from '../../navigation/surface-layer';
import {CloudSaves} from './CloudSaves';
import type {LocalSaveReader} from '../../services/local-save-storage';
import ProfileImageCropDialog from './ProfileImageCropDialog';
import {PlayerProfileCard} from './PlayerProfileCard';
import {GameDataIcon} from './ProfileGameDataCard';
import {ProfilePanelLoading} from './ProfileLoading';
import type {Profile, ProfileReview} from './ProfilePreview';
import {gameDataViews, gameDataViewLabel, normalizeProfileDisplay, type ProfileDisplay, type GameDataView} from '../../models/profile-display';
import {AppLink} from './AppLink';
import {launcherSectionHref} from './launcher-sections';
import {localeHome} from '../../../src/launcher/i18n.mts';
import {FieldError, PasswordStrengthMeter} from './AccountFieldFeedback';
import {passwordMin, passwordMax} from '../../../src/contracts/password-strength.mts';
import './account-settings.css';

type SaveProfile = (profile:Profile, display:ProfileDisplay, review?:ProfileReview) => void;
type ProfileDraft = {draft:Profile & {display:unknown}; review:ProfileReview};

export function AccountSettings({initialProfile, initialDisplay, reviewPending, panel, onSave,readLocalSaves,cloudSync,username}: {
  initialProfile:Profile; initialDisplay:ProfileDisplay; panel:string;
  reviewPending?:boolean; onSave:SaveProfile; username?: string;
  readLocalSaves?:LocalSaveReader;cloudSync?:CloudSaveSync|null;
}) {
  const {locale, t} = useLocale();
  const launcherHomeHref = launcherSectionHref(new URL(localeHome(locale), 'https://launcher.invalid/').pathname, 'home');
  const location = useLocation();
  const fromHome = location.state?.settingsFromHome === true;
  const editing = panel === '#edit';
  const gameSettings = panel === '#game-settings';
  const detail = panel !== '#settings';
  const content = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Panel navigation resets scroll and animates the new content.
  useLayoutEffect(() => {
    const node = content.current;
    if (!node) return;
    window.scrollTo(0,0);
    const animation = animateSurface(node, 'enter', {kind:'content'});
    return () => animation?.cancel();
  },[panel]);
  const address = (hash:string) => ({pathname:location.pathname,search:location.search,hash});
  const panelLink = {state: location.state, replace: true};
  return <main className="account-settings" data-detail={detail} aria-label={t('profile.settings')}>
    <AppLink className="account-settings-back" href={fromHome ? launcherHomeHref : location.pathname + location.search} replace returnToEntry>
      <ChevronLeft aria-hidden="true"/>{t(fromHome ? 'launcher.home' : location.state?.launcherEntryHref ? 'action.back' : 'profile.pageTitle')}
    </AppLink>
    <aside className="account-settings-nav">
      <h1>{t('profile.settings')}</h1>
      <nav aria-label={t('profile.settingsNavigation')}>
        <Link {...panelLink} to={address('#security')} aria-current={!editing&&!gameSettings?'page':undefined}><ShieldCheck aria-hidden="true"/><span>{t('profile.security')}</span><ChevronRight aria-hidden="true"/></Link>
        <Link {...panelLink} to={address('#edit')} aria-current={editing?'page':undefined}><UserRound aria-hidden="true"/><span>{t('profile.personalSettings')}</span><ChevronRight aria-hidden="true"/></Link>
        <Link {...panelLink} to={address('#game-settings')} aria-current={gameSettings?'page':undefined}><Gamepad2 aria-hidden="true"/><span>{t('room.gameSettingsGroup')}</span><ChevronRight aria-hidden="true"/></Link>
      </nav>
    </aside>
    <div className="account-settings-content" ref={content}>
      {editing ? reviewPending === undefined
        ? <ProfileSettings username={username} initialProfile={initialProfile} initialDisplay={initialDisplay} onSave={onSave}/>
        : <ProfileDraftSettings username={username} pending={reviewPending} onSave={onSave}/>
        : gameSettings ? <CloudSaves readLocalSaves={readLocalSaves} sync={cloudSync}/> : <SecuritySettings username={username}/>}
    </div>
  </main>;
}

function ProfileDraftSettings({pending,onSave,username}:{pending:boolean;onSave:SaveProfile;username?:string}) {
  const {t} = useLocale();
  const [draft,setDraft] = useState<ProfileDraft>();
  const [failed,setFailed] = useState(false);
  const [attempt,setAttempt] = useState(0);
  const loaded = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Retry reloads the private draft for this editor.
  useEffect(() => {
    if (pending && loaded.current) return;
    const controller = new AbortController();
    setFailed(false);
    void accountRequest<ProfileDraft>('v1/me/profile',undefined,{signal:controller.signal}).then(next => {
      if (controller.signal.aborted) return;
      loaded.current = true;
      setDraft(current => current ? {...current,review:next.review} : next);
    }).catch(() => {if (!controller.signal.aborted) setFailed(true);});
    return () => controller.abort();
  }, [pending,attempt]);
  if (!draft) return failed ? <p role="alert">{t('account.requestFailed')}{' '}
    <Button type="button" variant="outline" onClick={() => setAttempt(value=>value+1)}>{t('action.retry')}</Button></p> :
    <ProfilePanelLoading label={t('profile.personalSettings')}/>;
  const {display,...profile} = draft.draft;
  return <ProfileSettings username={username} initialProfile={profile} initialDisplay={display} review={draft.review}
    onSave={(next,visibility,review) => {
      setDraft({draft:{...next,display:visibility},review:review ?? {}});
      onSave(next,visibility,review);
    }}/>;
}

function ProfileSettings({initialProfile,initialDisplay,review,onSave,username}: {
  initialProfile:Profile;initialDisplay:unknown;review?:ProfileReview;onSave:SaveProfile;username?:string;
}) {
  const {t} = useLocale();
  const [profile,setProfile] = useState(initialProfile);
  const [roomThumbnail,setRoomThumbnail] = useState<string>();
  const baseline = useMemo(() => normalizeProfileDisplay(initialDisplay), [initialDisplay]);
  const [visible,setVisible] = useState(baseline.visible);
  const [gameDataDefault,setGameDataDefault] = useState(baseline.gameDataDefault ?? 'th09');
  const enabled = {all: visible.career || visible.records, th03:visible.versus,th075:visible.versus,th09: visible.versus};
  const defaultView = enabled[gameDataDefault] ? gameDataDefault : gameDataViews.find(view => enabled[view]);
  const [busy,setBusy] = useState(false);
  const [processing,setProcessing] = useState<Partial<Record<ProfileImageKind,boolean>>>({});
  const uploadTasks = useRef<Partial<Record<ProfileImageKind,AbortController>>>({});
  const [cropRequest,setCropRequest]=useState<{file:File;kind:ProfileImageKind}>();
  const [cropOpen,setCropOpen]=useSurfaceLayerState<boolean>('profile-image-crop',false);
  const processingImages = !!processing.avatar || !!processing.cover;
  const [error,setError] = useState<UiMessageKey>();
  const [saved,setSaved] = useState(false);
  const avatarInput = useRef<HTMLInputElement>(null), coverInput = useRef<HTMLInputElement>(null);
  const nextId = useRef(0);
  const [linkIds,setLinkIds] = useState(() => initialProfile.links.map(() => nextId.current++));
  useEffect(() => () => {
    for (const task of Object.values(uploadTasks.current)) task?.abort();
    uploadTasks.current = {};
  }, []);
  const dirty = cropOpen || processingImages || profile.name !== initialProfile.name || profile.bio !== initialProfile.bio ||
    profile.avatar !== initialProfile.avatar || !!roomThumbnail || profile.cover !== initialProfile.cover ||
    Object.keys(visible).some(key=>visible[key as keyof typeof visible]!==baseline.visible[key as keyof typeof visible]) ||
    gameDataDefault !== (baseline.gameDataDefault ?? 'th09') || profile.links.length !== initialProfile.links.length ||
    profile.links.some((link,index) => link.label !== initialProfile.links[index]?.label || link.url !== initialProfile.links[index]?.url);
  useUnsavedChanges(dirty, () => {
    for (const task of Object.values(uploadTasks.current)) task?.abort();
    uploadTasks.current = {};setProcessing({});setError(undefined);
    setProfile(initialProfile);setRoomThumbnail(undefined);setVisible(baseline.visible);setGameDataDefault(baseline.gameDataDefault ?? 'th09');setSaved(false);setCropOpen(false);setCropRequest(undefined);
    setLinkIds(initialProfile.links.map(() => nextId.current++));
  });
  const showGameData = (view: GameDataView, value: boolean) => {
    setVisible(current => view === 'all' ? {...current, career:value, records:value} : {...current, versus:value});
    setSaved(false);
  };
  const change = (next:Profile) => {setProfile(next);setSaved(false);setError(undefined);};
  const chooseImage = (file:File|undefined,key:ProfileImageKind) => {
    if(!file)return;
    try {validateProfileImage(file);} catch(error) {setError(error instanceof ProfileImageError?`profile.image.${error.code}`:'profile.image.readFailed');return;}
    uploadTasks.current[key]?.abort();delete uploadTasks.current[key];setProcessing(current=>({...current,[key]:false}));
    setError(undefined);setCropRequest({file,kind:key});setCropOpen(true);
  };
  const stageImage = async (file:File,key:ProfileImageKind,crop:ProfileImageCrop,thumbnail?:string) => {
    uploadTasks.current[key]?.abort();
    const task = new AbortController();
    uploadTasks.current[key] = task;
    setProcessing(current=>({...current,[key]:true}));setSaved(false);setError(undefined);
    try {
      const image = await prepareCroppedProfileImage(file,key,crop,task.signal);
      if (task.signal.aborted || uploadTasks.current[key] !== task) return;
      setProfile(current=>({...current,[key]:image}));setError(undefined);
      if (key === 'avatar') setRoomThumbnail(thumbnail);
    } catch (error) {
      if (!task.signal.aborted && uploadTasks.current[key] === task)
        setError(error instanceof ProfileImageError ? `profile.image.${error.code}` : 'profile.image.readFailed');
    } finally {
      if (uploadTasks.current[key] === task) {
        delete uploadTasks.current[key];
        setProcessing(current=>({...current,[key]:false}));
      }
    }
  };
  const removeImage = (key:ProfileImageKind) => {
    uploadTasks.current[key]?.abort();delete uploadTasks.current[key];
    setProcessing(current=>({...current,[key]:false}));
    setProfile(current=>({...current,[key]:''}));setSaved(false);setError(undefined);
    if (key === 'avatar') setRoomThumbnail(undefined);
  };
  async function save(event:FormEvent) {
    event.preventDefault();
    if (busy || processingImages || cropOpen) return;
    if ([...profile.name.trim()].length > 12) {setError('account.nicknameLength');return;}
    const links = profile.links.map(link => ({label:link.label.trim(),url:link.url.trim()}));
    if (links.some(link => {
      try {return !link.label || !['https:','http:'].includes(new URL(link.url).protocol);} catch {return true;}
    })) {setError('profile.links.invalid');return;}
    setBusy(true);setError(undefined);setSaved(false);
    const {roomAvatarReady, ...fields} = profile;
    const next = {...fields,name:profile.name.trim(),links};
    const display = {visible,order:baseline.order,gameDataDefault:defaultView ?? gameDataDefault};
    try {
      let avatarThumbnail = roomThumbnail ?? (next.avatar && roomAvatarReady === false
        ? await prepareStoredAvatarThumbnail(next.avatar).catch(() => undefined)
        : undefined);
      const saveDetails = {...next,display};
      let result: {review?:ProfileReview} | undefined;
      try {
        result = await accountRequest<typeof result>('v1/me/profile',{...saveDetails,avatarThumbnail});
      } catch (error) {
        if (roomThumbnail || !avatarThumbnail || !(error instanceof AccountRequestError && error.code === 'SAVE_QUOTA_EXCEEDED')) throw error;
        avatarThumbnail = undefined;
        result = await accountRequest<typeof result>('v1/me/profile',saveDetails);
      }
      const savedProfile = {...next,roomAvatarReady:!!next.avatar && (!!avatarThumbnail || !!roomAvatarReady)};
      setProfile(current => current === profile ? savedProfile : current);
      setRoomThumbnail(undefined);
      onSave(savedProfile,display,result?.review);setSaved(true);
      if (username) notifyPublicProfileChange(username);
      if (next.name !== initialProfile.name || next.avatar !== initialProfile.avatar || avatarThumbnail ||
          visible.records !== baseline.visible.records) notifyRoomProfileChange();
    } catch(error) {setError(error instanceof AccountRequestError && error.code==='CONTENT_REJECTED'?'profile.contentRejected':error instanceof AccountRequestError && error.code==='REVIEW_UNAVAILABLE'?'profile.reviewUnavailable':error instanceof AccountRequestError && error.code==='SAVE_QUOTA_EXCEEDED'?'cloudSave.quota':'account.requestFailed');}
    finally {setBusy(false);}
  }
  const reviewStates = Object.values(review ?? {});
  const reviewMessage = reviewStates.includes('rejected') ? 'profile.contentRejected'
    : reviewStates.includes('pending') ? 'profile.reviewPending' : undefined;
  return <section aria-labelledby="profile-settings-title">
    {cropRequest&&<ProfileImageCropDialog open={cropOpen} file={cropRequest.file} kind={cropRequest.kind}
      onClose={()=>setCropOpen(false)}
      onClosed={()=>setCropRequest(current=>current===cropRequest?undefined:current)}
      onConfirm={(crop,thumbnail)=>{setCropOpen(false);void stageImage(cropRequest.file,cropRequest.kind,crop,thumbnail);}}/>}
    <header className="account-settings-heading"><h2 id="profile-settings-title">{t('profile.personalSettings')}</h2></header>
    <form onSubmit={save}>
      <div className="profile-settings-editor">
        <div className="settings-artwork">
          <PlayerProfileCard username={username} name={profile.name || t('profile.name.missing')}
            avatar={profile.avatar} cover={profile.cover} showRating={visible.versus} showTotal={visible.records}/>
          <FieldGroup>
            <Field orientation="horizontal" className="settings-artwork-upload"><FieldLabel htmlFor="settings-avatar">{t('profile.avatar')}</FieldLabel><FieldContent>
              <div className="settings-media-actions">
                <Button variant="outline" size="sm" type="button" disabled={busy} aria-busy={!!processing.avatar} onClick={()=>avatarInput.current?.click()}>{processing.avatar ? <LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden="true"/> : <ImagePlus aria-hidden="true"/>}{t('profile.image.choose')}</Button>
                <input ref={avatarInput} className="sr-only" id="settings-avatar" aria-label={t('profile.avatar')} type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={event=>{const file=event.target.files?.[0];event.target.value='';chooseImage(file,'avatar');}}/>
                {(profile.avatar || processing.avatar) && <Button variant="ghost" size="icon-sm" type="button" disabled={busy} aria-label={t('profile.avatar')+' | '+t('profile.remove')} onClick={()=>removeImage('avatar')}><Trash2 aria-hidden="true"/></Button>}
              </div>
            </FieldContent></Field>
            <Field orientation="horizontal" className="settings-artwork-upload"><FieldLabel htmlFor="settings-cover">{t('profile.cover')}</FieldLabel><FieldContent>
              <div className="settings-media-actions">
                <Button variant="outline" size="sm" type="button" disabled={busy} aria-busy={!!processing.cover} onClick={()=>coverInput.current?.click()}>{processing.cover ? <LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden="true"/> : <ImagePlus aria-hidden="true"/>}{t('profile.image.choose')}</Button>
                <input ref={coverInput} className="sr-only" id="settings-cover" aria-label={t('profile.cover')} type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={event=>{const file=event.target.files?.[0];event.target.value='';chooseImage(file,'cover');}}/>
                {(profile.cover || processing.cover) && <Button variant="ghost" size="icon-sm" type="button" disabled={busy} aria-label={t('profile.cover')+' | '+t('profile.remove')} onClick={()=>removeImage('cover')}><Trash2 aria-hidden="true"/></Button>}
              </div>
            </FieldContent></Field>
          </FieldGroup>
          <small className="settings-image-hint">{t('profile.image.formats')}</small>
          {processingImages && <span className="sr-only" role="status">{t('profile.image.processing')}</span>}
        </div>
        <div className="settings-text-fields">
          <FieldGroup>
            <Field><FieldLabel htmlFor="settings-name">{t('profile.name')}</FieldLabel><FieldContent>
              <Input id="settings-name" autoComplete="nickname" required maxLength={24} value={profile.name} onChange={event=>change({...profile,name:[...event.target.value].slice(0,12).join('')})} placeholder={t('profile.name.placeholder')}/>
            </FieldContent></Field>
            <Field><FieldLabel htmlFor="settings-bio">{t('profile.bio')}</FieldLabel><FieldContent>
              <Textarea id="settings-bio" maxLength={500} rows={4} value={profile.bio} onChange={event=>change({...profile,bio:event.target.value})} placeholder={t('profile.bio.placeholder')}/>
              <small className="settings-character-count">{profile.bio.length} / 500</small>
            </FieldContent></Field>
            <Field aria-labelledby="settings-links-label"><span id="settings-links-label" data-slot="field-label" className="ui-field-label">{t('profile.links')}</span><FieldContent>
              <div className="settings-links">{profile.links.map((link,index)=><div className="settings-link" key={linkIds[index]}>
                <Input aria-label={t('profile.links.name')} maxLength={40} value={link.label} placeholder={t('profile.links.name')} onChange={event=>change({...profile,links:profile.links.map((item,i)=>i===index?{...item,label:event.target.value}:item)})}/>
                <Input aria-label={t('profile.links.address')} type="url" value={link.url} placeholder="https://" onChange={event=>change({...profile,links:profile.links.map((item,i)=>i===index?{...item,url:event.target.value}:item)})}/>
                <Button variant="ghost" size="icon-sm" type="button" aria-label={t('profile.links.delete',{number:index+1})} onClick={()=>{change({...profile,links:profile.links.filter((_,i)=>i!==index)});setLinkIds(linkIds.filter((_,i)=>i!==index));}}><Trash2 aria-hidden="true"/></Button>
              </div>)}</div>
              <Button variant="outline" size="sm" type="button" disabled={profile.links.length>=12} onClick={()=>{change({...profile,links:[...profile.links,{label:'',url:''}]});setLinkIds([...linkIds,nextId.current++]);}}><Plus aria-hidden="true"/>{t('profile.links.add')}</Button>
            </FieldContent></Field>
          </FieldGroup>
          <section className="settings-section" aria-labelledby="settings-display-title">
            <h3 id="settings-display-title">{t('profile.display')}</h3>
            <fieldset className="settings-game-data" aria-label={t('profile.gameData')}>
              {gameDataViews.map(view => {
                const label = gameDataViewLabel(view,t);
                const isDefault = defaultView === view;
                const visibilityLabel = t(enabled[view] ? 'profile.gameDataHide' : 'profile.gameDataShow');
                return <div className="settings-game-data-row" key={view} data-hidden={!enabled[view] || undefined}>
                  <span className="settings-game-data-icon"><GameDataIcon view={view}/></span>
                  <span className="settings-game-data-label">{label}</span>
                  <Button type="button" variant="ghost" size="sm" className="settings-game-data-default"
                    id={'settings-game-data-default-'+view} disabled={busy || !enabled[view]} aria-pressed={isDefault}
                    aria-label={label + ' | ' + t('profile.gameDataDefault')}
                    onClick={()=>{setGameDataDefault(view);setSaved(false);}}>
                    <Star aria-hidden="true"/>{isDefault ? t('profile.gameDataDefault') : t('profile.gameDataMakeDefault')}
                  </Button>
                  <Button type="button" variant="ghost" size="icon-sm" id={'settings-game-data-'+view}
                    disabled={busy} title={visibilityLabel} aria-label={label + ' | ' + visibilityLabel}
                    onClick={()=>showGameData(view,!enabled[view])}>
                    {enabled[view] ? <Eye aria-hidden="true"/> : <EyeOff aria-hidden="true"/>}
                  </Button>
                </div>;
              })}
            </fieldset>
            <Field orientation="horizontal" className="settings-switch-row"><FieldLabel htmlFor="settings-friends">{t('profile.friendsVisibility')}</FieldLabel><FieldContent>
              <Toggle id="settings-friends" checked={visible.friends} disabled={busy} onCheckedChange={value=>{setVisible(current=>({...current,friends:value}));setSaved(false);}}/>
            </FieldContent></Field>
          </section>
        </div>
      </div>
      <div className="settings-form-actions settings-profile-actions">
        {error && <span role="alert">{t(error)}</span>}
        {!error && (reviewMessage || saved && !dirty) && <span role="status">{t(reviewMessage ?? 'profile.saved')}</span>}
        <Button type="submit" className="settings-save-profile" aria-busy={busy} disabled={busy || processingImages}>{busy?<LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden="true"/>:<Save aria-hidden="true"/>}{t('profile.save')}</Button>
      </div>
    </form>
  </section>;
}

function SecuritySettings({username}: {username?: string}) {
  const {t} = useLocale();
  const [email,setEmail] = useState(''), [otp,setOtp] = useState(''), [sentTo,setSentTo] = useState('');
  const [current,setCurrent] = useState(''), [password,setPassword] = useState(''), [confirmation,setConfirmation] = useState('');
  const [passwordError,setPasswordError] = useState<UiMessageKey>();
  const mismatch = confirmation.length > 0 && password !== confirmation;
  const [feedback,setFeedback] = useState<UiMessageKey>(), [failure,setFailure] = useState<UiMessageKey>(), [pending,setPending] = useState(false);
  const [remaining,setRemaining] = useState(0);
  useEffect(()=>{
    if (!remaining) return;
    const timer=window.setTimeout(()=>setRemaining(remaining-1),1000);
    return ()=>window.clearTimeout(timer);
  },[remaining]);
  async function send(path:string,body:Record<string,unknown>,message:UiMessageKey) {
    if (pending) return false;
    setFailure(undefined);setFeedback(undefined);setPending(true);
    try {
      await accountRequest('auth/'+path,body,{emailCaptcha:path==='email-otp/request-email-change'});
      setFeedback(message);return true;
    } catch (cause) {
      const invalidPassword = path === 'change-password' && accountInputError(cause);
      if (invalidPassword) {
        setPasswordError(invalidPassword);
        document.getElementById('settings-new-password')?.focus();
      } else if (!(cause instanceof DOMException && cause.name === 'AbortError')) setFailure(mailCaptchaError(cause) ?? 'account.requestFailed');
      return false;
    }
    finally {setPending(false);}
  }
  return <section aria-labelledby="security-settings-title">
    <header className="account-settings-heading"><h2 id="security-settings-title">{t('profile.security')}</h2></header>
    <section className="settings-section settings-section-first"><h3>{t('profile.security.changeEmail')}</h3>
      <form onSubmit={async event=>{
        event.preventDefault();
        if (sentTo!==email.trim()) {setFeedback('profile.security.emailCodeRequired');return;}
        if (await send('email-otp/change-email',{newEmail:email.trim(),otp},'profile.security.emailDone')) {setOtp('');setSentTo('');}
      }}>
        <FieldGroup>
          <Field orientation="responsive"><FieldLabel htmlFor="settings-email">{t('profile.security.newEmail')}</FieldLabel><FieldContent>
            <Input id="settings-email" type="email" autoComplete="email" required value={email} onChange={event=>{setEmail(event.target.value);setOtp('');setSentTo('');}}/>
          </FieldContent></Field>
          <Field orientation="responsive"><FieldLabel htmlFor="settings-email-code">{t('profile.security.emailCode')}</FieldLabel><FieldContent>
            <div className="settings-email-code"><Input id="settings-email-code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required value={otp} onChange={event=>setOtp(event.target.value.replace(/\D/g,''))}/>
              <Button variant="outline" type="button" disabled={pending||remaining>0} onClick={async()=>{
                if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {setFeedback('profile.security.emailInvalid');return;}
                if (await send('email-otp/request-email-change',{newEmail:email.trim()},'account.codeSent')) {setSentTo(email.trim());setRemaining(60);}
              }}>{remaining?remaining+'s':t('profile.security.getCode')}</Button></div>
          </FieldContent></Field>
        </FieldGroup>
        <div className="settings-form-actions"><Button type="submit" variant="outline" disabled={pending}>{t('profile.security.changeEmail')}</Button></div>
      </form>
    </section>
    <section className="settings-section"><h3>{t('profile.security.changePassword')}</h3>
      <form onSubmit={async event=>{
        event.preventDefault();
        if (mismatch) {document.getElementById('settings-confirm-password')?.focus();return;}
        setPasswordError(undefined);
        if (await send('change-password',{currentPassword:current,newPassword:password,revokeOtherSessions:true},'profile.security.passwordDone')) {setCurrent('');setPassword('');setConfirmation('');}
      }}>
        <FieldGroup>
          <Field orientation="responsive"><FieldLabel htmlFor="settings-current-password">{t('profile.security.currentPassword')}</FieldLabel><FieldContent>
            <Input id="settings-current-password" type="password" autoComplete="current-password" required value={current} onChange={event=>setCurrent(event.target.value)}/>
          </FieldContent></Field>
          <Field orientation="responsive"><FieldLabel htmlFor="settings-new-password">{t('profile.security.newPassword')}</FieldLabel><FieldContent>
            <Input id="settings-new-password" type="password" autoComplete="new-password" minLength={passwordMin} maxLength={passwordMax} required value={password} aria-invalid={!!passwordError || undefined} aria-describedby={passwordError && 'settings-password-error'} onChange={event=>{setPassword(event.target.value);setPasswordError(undefined);}}/>
            <PasswordStrengthMeter password={password}/>
            <FieldError id="settings-password-error" error={passwordError}/>
          </FieldContent></Field>
          <Field orientation="responsive"><FieldLabel htmlFor="settings-confirm-password">{t('profile.security.confirmPassword')}</FieldLabel><FieldContent>
            <Input id="settings-confirm-password" type="password" autoComplete="new-password" maxLength={passwordMax} required value={confirmation} aria-invalid={mismatch || undefined} aria-describedby={mismatch ? 'settings-confirm-error' : undefined} onChange={event=>setConfirmation(event.target.value)}/>
            <FieldError id="settings-confirm-error" error={mismatch ? 'account.passwordMismatch' : undefined}/>
          </FieldContent></Field>
        </FieldGroup>
        <div className="settings-form-actions"><Button type="submit" variant="outline" disabled={pending}>{t('profile.security.changePassword')}</Button></div>
      </form>
    </section>
    {failure && <p className="settings-feedback" role="alert">{t(failure)}</p>}
    {feedback && <p className="settings-feedback" role="status">{t(feedback)}</p>}
    {username && <CloseAccount username={username}/>}
  </section>;
}

function CloseAccount({username}: {username: string}) {
  const {t} = useLocale();
  const [open,setOpen] = useSurfaceLayerState<boolean>('close-account',false);
  const [password,setPassword] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState<UiMessageKey>();
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);setError(undefined);
    try {
      await accountRequest('v1/me/close-account',{password});
      notifyPublicProfileChange(username);notifyAccountChange();
      window.location.replace(window.location.pathname+window.location.search);
    } catch (cause) {
      setError(cause instanceof AccountRequestError && cause.code==='INVALID_PASSWORD' ? 'account.credentialsInvalid' : 'account.requestFailed');
    } finally { setBusy(false); }
  }
  return <section className="settings-section"><Dialog open={open} onOpenChange={next=>{
    if (!busy) {setPassword('');setError(undefined);setOpen(next);}
  }}>
    <DialogTrigger render={<Button variant="destructive">{t('account.closeAccount')}</Button>}/>
    <DialogContent>
      <DialogTitle>{t('account.closeAccount')}</DialogTitle>
      <DialogDescription>{t('account.closeConsequences')}</DialogDescription>
      <form onSubmit={submit}>
        <Field><FieldLabel htmlFor="close-account-password">{t('profile.security.currentPassword')}</FieldLabel>
          <Input id="close-account-password" type="password" required autoComplete="current-password" value={password} onChange={event=>setPassword(event.target.value)}/>
        </Field>
        {error && <p role="alert">{t(error)}</p>}
        <div className="settings-form-actions"><Button type="submit" variant="destructive" disabled={busy || !password}>{t('account.closeAccount')}</Button></div>
      </form>
    </DialogContent>
  </Dialog></section>;
}
