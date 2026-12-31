import {Menu} from '@base-ui/react/menu';
import {useLocale} from '../../i18n';
import {feedbackInboxEnabled} from '../../release-features';
import {markFeedbackRepliesRead, useFeedbackUnread, usePublishedUpdates} from '../../services/feedback-inbox';
import {useInboxSummary} from '../../services/launcher-messages';
import {uiPortalHost} from '../../ui/portal';
import {AppLink} from './AppLink';
import {AnnouncementTimeline, useAnnouncementUnread} from './AnnouncementTimeline';
import {launcherSectionHref} from './launcher-sections';
import './message-center.css';

export function useMastheadInbox(username?: string) {
  const updates = usePublishedUpdates(!!username);
  const replies = useFeedbackUnread(username);
  const messages = useInboxSummary(username);
  const unread = useAnnouncementUnread(updates.items);
  const mail = (messages ?? 0) + (replies ?? 0);
  return {updates, replies, messages, unread, mail};
}

export function MastheadInbox({inbox, compact, homeHref, assetUrl, nativeLinks, onNavigate}: {
  inbox: ReturnType<typeof useMastheadInbox>;
  compact: boolean; homeHref: string; assetUrl: (path: string) => string; nativeLinks?: boolean; onNavigate(): void;
}) {
  const {t} = useLocale();
  const {updates, replies, messages, unread, mail} = inbox;
  const Link = nativeLinks ? 'a' : AppLink;
  const entryLink = nativeLinks ? {} : {rememberEntry:true};
  const items = [
    {id: 'announcements' as const, label: t('announcements.title'), count: unread, heading: t('announcements.latest')},
    {id: 'messages' as const, label: t(feedbackInboxEnabled ? 'messages.center' : 'messages.private'), count: mail,
      heading: t('messages.private')},
  ];
  return <Menu.Group className="masthead-inbox" aria-label={t('messages.center')}>
    {items.map(({id, label, count, heading}) => {
      const href = launcherSectionHref(homeHref, compact && id === 'messages' && (replies ?? 0) > 0 && !messages ? 'replies' : id);
      const contents = <>{t(id === 'announcements' ? 'nav.announcements' : 'nav.messages')}
        {count > 0 && <small aria-hidden="true">{count}</small>}</>;
      const accessible = count ? `${label} (${count})` : label;
      return compact
        ? <Menu.LinkItem key={id} className="ui-menu-item masthead-inbox-action" closeOnClick data-section={id} aria-label={accessible}
            data-unread={count > 0} render={<Link href={href} {...entryLink}/>}>{contents}</Menu.LinkItem>
        : <Menu.SubmenuRoot key={id} onOpenChange={open => {
          if (open && id === 'messages' && (replies ?? 0) > 0) void markFeedbackRepliesRead().catch(() => {});
        }}>
          <Menu.SubmenuTrigger className="ui-menu-item masthead-inbox-action" openOnHover={false}
            data-section={id} aria-label={accessible} data-unread={count > 0}>{contents}</Menu.SubmenuTrigger>
          <Menu.Portal container={uiPortalHost()}>
            <Menu.Positioner className="ui-positioner" side="left" align="start" sideOffset={18} collisionPadding={12}>
              <Menu.Popup className="masthead-inbox-panel ui-dropdown-motion" aria-label={heading}>
                <header><strong>{heading}</strong><Menu.LinkItem closeOnClick render={
                  <Link href={href} {...entryLink} onClick={onNavigate} className="masthead-inbox-all">{t('messages.viewAll')}</Link>
                }/></header>
                {id === 'announcements' ? updates.error && !updates.items.length ? <p role="alert">{t('messages.loadFailed')}</p>
                  : !updates.items.length ? <p className="masthead-inbox-empty">{t(updates.loading ? 'messages.loading' : 'announcements.empty')}</p>
                  : <AnnouncementTimeline recent assetUrl={assetUrl} published={updates.items}/> : <>
                  <p className="masthead-inbox-empty">{messages === undefined ? t('messages.viewInbox') : t('messages.unread', {count: messages})}</p>
                  {feedbackInboxEnabled && <Menu.LinkItem closeOnClick render={
                    <Link href={launcherSectionHref(homeHref, 'replies')} {...entryLink} onClick={onNavigate} className="masthead-inbox-all masthead-replies-link">
                      {t('feedback.replies')}{(replies ?? 0) > 0 && <small>{t('messages.unread', {count: replies ?? 0})}</small>}
                    </Link>
                  }/>}
                </>}
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.SubmenuRoot>;
    })}
  </Menu.Group>;
}
