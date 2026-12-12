import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {ArrowLeft, MessageCircle, RefreshCw} from 'lucide-react';
import {useLocation} from 'react-router';
import {useLocale, type UiMessageKey} from '../../i18n';
import {AccountRequestError} from '../../services/account-client';
import {feedbackChanged, fetchFeedbackList, fetchFeedbackThread, markFeedbackRepliesRead, updateFeedbackThread, type FeedbackReply, type FeedbackStatus} from '../../services/feedback-inbox';
import {observeMessageUpdates} from '../../services/launcher-messages';
import {Button} from '../../ui/button';
import {AppLink} from './AppLink';
import {PublicAccountAvatar} from './AccountAvatar';
import {feedbackPreview, FeedbackMarkdown} from './FeedbackMarkdown';
import {MessageComposer} from './MessageComposer';

const statusLabels = {
  open: 'feedback.open', planned: 'feedback.planned', in_progress: 'feedback.inProgress',
  done: 'feedback.done', closed: 'feedback.closed', works_as_intended: 'feedback.worksAsIntended',
} as const satisfies Record<FeedbackStatus, UiMessageKey>;
const refreshThread = 'launcher-feedback-thread-refresh';
type Page = {nextCursor: string | null};

function useFeedbackPages<T extends Page>(load: (cursor?: string, signal?: AbortSignal) => Promise<T>, event: string) {
  const [pages, setPages] = useState<T[]>([]);
  const [error, setError] = useState<UiMessageKey>();
  const [loadingMore, setLoadingMore] = useState(false);
  useEffect(() => {
    let pending: AbortController | undefined;
    function refresh() {
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      void load(undefined, controller.signal).then(page => {
        if (controller.signal.aborted) return;
        setPages(previous => [page, ...previous.slice(1)]);
        setError(undefined);
      }).catch(cause => {
        if (controller.signal.aborted) return;
        const status = cause instanceof AccountRequestError ? cause.status : undefined;
        if (status === 404 || status === 401 || status === 403) setPages([]);
        setError(status === 404 ? 'feedback.missing' : status === 401 ? 'feedback.verify' : 'messages.loadFailed');
      });
    }
    refresh();
    const dispose = observeMessageUpdates(event, refresh, 30_000);
    return () => {pending?.abort(); dispose();};
  }, [event, load]);
  const cursor = pages.at(-1)?.nextCursor;
  return {pages, error, loadingMore, cursor, refresh: () => window.dispatchEvent(new Event(event)), more: async () => {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    try {const page = await load(cursor); setPages(previous => [...previous, page]); setError(undefined);}
    catch {setError('messages.loadFailed');}
    finally {setLoadingMore(false);}
  }};
}

export function FeedbackReplies({post, reply, listHref}: {post?: string; reply?: string; listHref: string}) {
  return post ? <FeedbackThread key={post + ':' + (reply ?? '')} postId={post} replyId={reply} listHref={listHref}/> : <FeedbackList listHref={listHref}/>;
}

function FeedbackList({listHref}: {listHref: string}) {
  const {t} = useLocale();
  const {pages, error, refresh, cursor, more, loadingMore} = useFeedbackPages(fetchFeedbackList, feedbackChanged);
  const [read, setRead] = useState<ReadonlySet<string>>(new Set());
  const acknowledged = useRef(false);
  useEffect(() => {
    if (!pages[0] || acknowledged.current) return;
    acknowledged.current = true;
    void markFeedbackRepliesRead(pages[0]).then(setRead).catch(() => {acknowledged.current = false;});
  }, [pages]);
  const unique = new Map(pages.slice().reverse().flatMap(page => page.items).map(item => [item.id, item]));
  const items = [...unique.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  return <div className="private-inbox">
    {error && <p role="status" className="message-request-error">{t(error)}{' '}
      <Button variant="link" onClick={refresh}>{t('messages.refresh')}</Button></p>}
    {!error && !pages.length && <p role="status">{t('messages.loading')}</p>}
    {!error && pages.length > 0 && !items.length && <div className="message-empty"><MessageCircle aria-hidden="true"/><p>{t('feedback.empty')}</p></div>}
    <ul className="feedback-reply-list">
      {items.map(item => <ReplyReminder key={item.id} item={read.has(item.id) ? {...item, unread: false} : item} listHref={listHref}/>)}
    </ul>
    {cursor && <Button variant="outline" disabled={loadingMore} onClick={more}>{t('messages.older')}</Button>}
  </div>;
}

function ReplyReminder({item, listHref}: {item: FeedbackReply; listHref: string}) {
  const {t, locale} = useLocale();
  const {state} = useLocation();
  const [replying, setReplying] = useState(false);
  const [sent, setSent] = useState(false);
  const [read, setRead] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const preview = useMemo(() => feedbackPreview(item.content), [item.content]);
  const href = listHref + '&' + new URLSearchParams({post: item.postId, reply: item.id});
  const dates = new Intl.DateTimeFormat(locale, {dateStyle: 'medium', timeStyle: 'short'});
  return <li className="feedback-reminder">
    <PublicAccountAvatar username={item.username} loading="lazy"/>
    <div className="feedback-reminder-copy">
      <header>
        <strong>{item.author ?? t('feedback.unknownAuthor')}</strong>
        {item.unread && !read && <span className="feedback-unread-dot"><span className="sr-only">{t('messages.unread', {count: 1})}</span></span>}
      </header>
      <details className="feedback-reply-preview" onToggle={event => setExpanded(event.currentTarget.open)}>
        <summary>{preview || t('feedback.replies')}</summary>
        {expanded && <>
          <FeedbackMarkdown body={item.content}/>
          {item.parentContent !== null && <p className="feedback-reply-quote">{item.parentContent}</p>}
        </>}
      </details>
      <footer>
        <time dateTime={item.createdAt}>{dates.format(new Date(item.createdAt))}</time>
        {!item.merged && <Button variant="ghost" size="sm" aria-expanded={replying} onClick={() => {
          setReplying(!replying);
          if (!replying && item.unread && !read) void updateFeedbackThread(item.postId, {read: item.id}).then(() => setRead(true)).catch(() => {});
        }}><MessageCircle aria-hidden="true"/>{t('feedback.replies')}</Button>}
        {sent && <span role="status">{t('feedback.replySent')}</span>}
      </footer>
      {replying && <MessageComposer label="feedback.writeReply" action="feedback.sendReply" limit={5000}
        send={async (content, requestId) => {
          await updateFeedbackThread(item.postId, {content, requestId, replyTo: item.id});
          setReplying(false);
          setSent(true);
        }}/>}
    </div>
    <AppLink className="feedback-reply-context" href={href} state={state}>{item.title}</AppLink>
  </li>;
}

function FeedbackThread({postId, replyId, listHref}: {postId: string; replyId?: string; listHref: string}) {
  const {t, locale} = useLocale();
  const {state} = useLocation();
  const load = useCallback((cursor?: string, signal?: AbortSignal) => fetchFeedbackThread(postId, replyId, cursor, signal), [postId, replyId]);
  const {pages, error, refresh, cursor, more, loadingMore} = useFeedbackPages(load, refreshThread);
  const first = pages[0];
  const read = useRef(false);
  useEffect(() => {
    if (!first?.selected || !replyId || read.current || document.hidden) return;
    const controller = new AbortController();
    void updateFeedbackThread(postId, {read: replyId}, controller.signal).then(() => {read.current = true;}).catch(() => {});
    return () => controller.abort();
  }, [postId, replyId, first]);
  const comments = [...new Map([...(first?.selected ? [first.selected] : []), ...pages.flatMap(page => page.comments).reverse()]
    .map(comment => [comment.id, comment])).values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const dates = new Intl.DateTimeFormat(locale, {dateStyle: 'medium', timeStyle: 'short'});
  return <div className="private-conversation feedback-thread">
    <header className="private-message-controls">
      <Button variant="ghost" size="icon" asChild><AppLink href={listHref} state={state} replace aria-label={t('action.back')}><ArrowLeft aria-hidden="true"/></AppLink></Button>
      <h2>{first?.post.title ?? t('feedback.replies')}</h2>
      <Button variant="ghost" size="icon" onClick={refresh} aria-label={t('messages.refresh')}><RefreshCw aria-hidden="true"/></Button>
    </header>
    {error && <p role="status" className="message-request-error">{t(error)}</p>}
    {!first && !error && <p role="status">{t('messages.loading')}</p>}
    {first && <>
      <div className="feedback-original">
        <p className="feedback-status">{t(statusLabels[first.post.status])}</p>
        <FeedbackMarkdown body={first.post.content}/>
      </div>
      {cursor && <Button variant="outline" disabled={loadingMore} onClick={more}>{t('messages.older')}</Button>}
      <ol className="private-message-list">
        {comments.map(reply => <li key={reply.id} data-outgoing={reply.outgoing} data-selected={reply.id === replyId}>
          <strong>{reply.author ?? t('feedback.unknownAuthor')}</strong>
          <FeedbackMarkdown body={reply.content}/>
          <time dateTime={reply.createdAt}>{dates.format(new Date(reply.createdAt))}</time>
        </li>)}
      </ol>
      {first.post.merged ? <p className="message-request-error">{t('feedback.merged')}</p> :
        <MessageComposer label="feedback.writeReply" action="feedback.sendReply" limit={5000}
          send={async (content, requestId) => {await updateFeedbackThread(postId, {content, requestId, replyTo: replyId}); refresh();}}/>}
    </>}
  </div>;
}
