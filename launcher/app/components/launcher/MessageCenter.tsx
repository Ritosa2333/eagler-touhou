import {lazy, Suspense, useState} from 'react';
import {Mail, Megaphone, MessageCircle} from 'lucide-react';
import {useLocation} from 'react-router';
import {useLocale} from '../../i18n';
import {accountsEnabled, feedbackInboxEnabled} from '../../release-features';
import {fetchPublishedUpdates, useFeedbackUnread, usePublishedUpdates, validFeedbackPost} from '../../services/feedback-inbox';
import {
  fetchAnnouncements, publishAnnouncement, useInboxSummary, useMessageIdentity,
  usePublishedAnnouncements, validMessageUsername, type PublishedAnnouncement,
} from '../../services/launcher-messages';
import {Button} from '../../ui/button';
import {useAccountLinks} from './AccountIdentity';
import {AppLink} from './AppLink';
import {LauncherBack} from './LauncherBack';
import {AnnouncementTimeline, useAnnouncementUnread} from './AnnouncementTimeline';
import {MessageComposer} from './MessageComposer';
import {PrivateMessages} from './PrivateMessages';
import {launcherSectionHref, type MessageSection} from './launcher-sections';
import './message-center.css';

const FeedbackReplies = lazy(() => import('./FeedbackReplies').then(module => ({default: module.FeedbackReplies})));

export function MessageCenter({section, homeHref, assetUrl}: {
  section: MessageSection; homeHref: string; assetUrl: (path: string) => string;
}) {
  const {t} = useLocale();
  const {state: navigation, search} = useLocation();
  const {state, retry} = useMessageIdentity();
  const {loginHref} = useAccountLinks();
  const member = state.status === 'member' ? state.user.username : undefined;
  const feed = usePublishedAnnouncements(member);
  const updates = usePublishedUpdates();
  const announcementUnread = useAnnouncementUnread([...feed?.items ?? [], ...updates?.items ?? []]);
  const messageUnread = useInboxSummary(section === 'messages' ? undefined : member);
  const replyUnread = useFeedbackUnread(member);
  const tabs = [
    {id: 'announcements', title: t('announcements.title'), Icon: Megaphone, unread: announcementUnread},
    {id: 'messages', title: t('messages.private'), Icon: Mail, unread: messageUnread ?? 0},
    {id: 'replies', title: t('feedback.replies'), Icon: MessageCircle, unread: replyUnread ?? 0},
  ] as const;
  const params = new URLSearchParams(search);
  const target = params.get('to')?.toLowerCase() ?? '';
  const initialPeer = target !== member && validMessageUsername(target) ? target : undefined;
  const activeTab = tabs.find(tab => tab.id === section)!;
  const post = validFeedbackPost(params.get('post'));
  const reply = validFeedbackPost(params.get('reply'));
  return <main id="main" className="message-center" aria-labelledby="message-center-heading">
    <aside className="message-center-navigation">
      <header><LauncherBack href={homeHref} replace returnToEntry/><h1 id="message-center-heading">{t('messages.center')}</h1></header>
      <nav aria-label={t('messages.center')} data-replies={feedbackInboxEnabled}>
        {tabs.filter(tab => tab.id !== 'replies' || feedbackInboxEnabled).map(({id, title, Icon, unread}) => <AppLink key={id} href={launcherSectionHref(homeHref, id)} state={navigation} replace
          aria-current={section === id ? 'page' : undefined}>
          <Icon aria-hidden="true"/><span>{title}</span>{unread > 0 && <small>{unread}</small>}
        </AppLink>)}
      </nav>
    </aside>
    <section className="message-center-content" key={section} aria-label={activeTab.title}>
      {section === 'announcements' ? <Announcements key={member ?? 'guest'} feed={feed} updates={updates} assetUrl={assetUrl}/> :
        member ? (section === 'replies' ? <Suspense fallback={<p role="status">{t('messages.loading')}</p>}>
          <FeedbackReplies key={member} post={post} reply={reply} listHref={launcherSectionHref(homeHref, 'replies')}/>
        </Suspense> :
          <PrivateMessages key={member + ':' + (initialPeer ?? '')} initialPeer={initialPeer}/>) :
          <div className="message-empty">
            <Mail aria-hidden="true"/>
            <p role="status">{t(!accountsEnabled ? 'messages.unavailable' : state.status === 'error'
              ? 'messages.loadFailed' : state.status === 'loading' ? 'messages.loading' : 'messages.signIn')}</p>
            {accountsEnabled && state.status === 'guest' && <Button asChild><AppLink href={loginHref} rememberEntry>{t('account.login')}</AppLink></Button>}
            {accountsEnabled && state.status === 'error' && <Button variant="outline" onClick={retry}>{t('messages.refresh')}</Button>}
          </div>}
    </section>
  </main>;
}

function Announcements({feed, updates, assetUrl}: {
  feed: ReturnType<typeof usePublishedAnnouncements>; updates: ReturnType<typeof usePublishedUpdates>; assetUrl: (path: string) => string;
}) {
  const {t} = useLocale();
  const [older, setOlder] = useState<{items: PublishedAnnouncement[]; nextBefore: number | null}>();
  const [olderUpdates, setOlderUpdates] = useState<NonNullable<typeof updates>>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [published, setPublished] = useState(false);
  const next = older ? older.nextBefore : feed?.nextBefore;
  const nextUpdate = olderUpdates ? olderUpdates.nextCursor : updates?.nextCursor;
  const entries = [...new Map([...older?.items ?? [], ...olderUpdates?.items ?? [], ...feed?.items ?? [], ...updates?.items ?? []]
    .map(item => [item.id, item] as const)).values()];
  return <div className="message-announcements">
    {feed?.canPublish && <>
      <MessageComposer label="announcements.write" action="announcements.publish" limit={4000} markdown
        send={async (body, requestId) => {setPublished(false); await publishAnnouncement(body, requestId); setPublished(true);}}/>
      {published && <p role="status">{t('announcements.published')}</p>}
    </>}
    <AnnouncementTimeline assetUrl={assetUrl} published={entries}/>
    {error && <p role="status" className="message-request-error">{t('messages.loadFailed')}</p>}
    {(next || nextUpdate) && <Button variant="outline" disabled={loading} onClick={async () => {
      setLoading(true);
      try {
        const [site, published] = await Promise.allSettled([
          next ? fetchAnnouncements(next) : undefined, nextUpdate ? fetchPublishedUpdates(nextUpdate) : undefined,
        ]);
        const sitePage = site.status === 'fulfilled' ? site.value : undefined;
        const updatePage = published.status === 'fulfilled' ? published.value : undefined;
        if (sitePage) setOlder(previous => ({items: [...previous?.items ?? [], ...sitePage.items], nextBefore: sitePage.nextBefore}));
        if (updatePage) setOlderUpdates(previous => ({items: [...previous?.items ?? [], ...updatePage.items], nextCursor: updatePage.nextCursor}));
        setError(site.status === 'rejected' || published.status === 'rejected');
      }
      finally {setLoading(false);}
    }}>{t('messages.older')}</Button>}
  </div>;
}
