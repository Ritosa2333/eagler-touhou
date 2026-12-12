import {useEffect, useState} from 'react';
import {z} from 'zod';
import {feedbackInboxEnabled} from '../release-features';
import {accountRequest} from './account-client';
import {observeMessageUpdates, useMessageCount, type AnnouncementEntry} from './launcher-messages';

const status = z.enum(['open', 'planned', 'in_progress', 'done', 'closed', 'works_as_intended']).catch('open');
export type FeedbackStatus = z.infer<typeof status>;
const unread = z.number().int().nonnegative();
const nextCursor = z.string().nullable();
const date = z.iso.datetime();
const reply = z.object({id: z.uuid(), content: z.string(), author: z.string().nullable(), createdAt: date});
const item = reply.extend({
  postId: z.uuid(), title: z.string(), username: z.string().nullable(), parentContent: z.string().nullable(),
  merged: z.boolean(), unread: z.boolean(),
});
export type FeedbackReply = z.infer<typeof item>;
const list = z.object({items: z.array(item), nextCursor});
const threadReply = reply.extend({outgoing: z.boolean()});
const thread = z.object({
  post: z.object({id: z.uuid(), title: z.string(), status, content: z.string(), merged: z.boolean()}),
  comments: z.array(threadReply),
  selected: threadReply.nullable(), nextCursor,
});
const ack = z.object({ok: z.literal(true)});
const updates = z.object({
  data: z.array(z.object({id: z.uuid(), content: z.string(), contentEn: z.string().nullable().optional(), publishedAt: date, author: z.object({name: z.string().nullable(), username: z.string().nullable().optional(), image: z.string().nullable()}).nullable().optional()})),
  pagination: z.object({nextCursor}),
});
export const feedbackChanged = 'launcher-feedback-changed';
export const validFeedbackPost = (value: string | null) => z.uuid().safeParse(value).data;
const repliesPath = 'v1/feedback/replies';

function replyQuery(post?: string, cursor?: string, reply?: string) {
  return new URLSearchParams({...post && {post}, ...cursor && {cursor}, ...reply && {reply}});
}
export async function fetchFeedbackList(cursor: string | undefined, signal?: AbortSignal) {
  return list.parse(await accountRequest(repliesPath, undefined, {query: replyQuery(undefined, cursor), signal}));
}
export async function fetchFeedbackThread(post: string, reply: string | undefined, cursor?: string, signal?: AbortSignal) {
  return thread.parse(await accountRequest(repliesPath, undefined, {query: replyQuery(post, cursor, reply), signal}));
}
export async function updateFeedbackThread(post: string, body: {read: string} | {content: string; requestId: string; replyTo?: string}, signal?: AbortSignal) {
  ack.parse(await accountRequest(repliesPath, body, {query: replyQuery(post), signal}));
  window.dispatchEvent(new Event(feedbackChanged));
}
let readingReplies: Promise<ReadonlySet<string>> | undefined;
/** A list visit acknowledges its existing reminders, including older pages. */
export function markFeedbackRepliesRead(firstPage?: Awaited<ReturnType<typeof fetchFeedbackList>>) {
  if (readingReplies) return readingReplies;
  readingReplies = (async () => {
    const read = new Set<string>();
    let page = firstPage ?? await fetchFeedbackList(undefined);
    for (;;) {
      const unread = page.items.filter(item => item.unread);
      for (let offset = 0; offset < unread.length; offset += 4) {
        const results = await Promise.allSettled(unread.slice(offset, offset + 4).map(async item => {
          ack.parse(await accountRequest(repliesPath, {read: item.id}, {query: replyQuery(item.postId)}));
          read.add(item.id);
        }));
        const failure = results.find(result => result.status === 'rejected');
        if (failure?.status === 'rejected') throw failure.reason;
      }
      if (!page.nextCursor) return read;
      page = await fetchFeedbackList(page.nextCursor);
    }
  })().then(read => {
    readingReplies = undefined;
    window.dispatchEvent(new CustomEvent(feedbackChanged, {detail: 0}));
    return read;
  }, cause => {
    readingReplies = undefined;
    window.dispatchEvent(new Event(feedbackChanged));
    throw cause;
  });
  window.dispatchEvent(new CustomEvent(feedbackChanged, {detail: 0}));
  return readingReplies;
}
async function fetchFeedbackCount(signal: AbortSignal) {
  if (readingReplies) return 0;
  const query = new URLSearchParams({summary: '1'});
  return z.object({unread}).parse(await accountRequest(repliesPath, undefined, {query, signal})).unread;
}
export function useFeedbackUnread(username?: string) {
  return useMessageCount(feedbackInboxEnabled ? username : undefined, feedbackChanged, fetchFeedbackCount);
}

export async function fetchPublishedUpdates(cursor?: string, signal?: AbortSignal) {
  const query = cursor ? new URLSearchParams({cursor}) : undefined;
  const {data, pagination} = updates.parse(await accountRequest('v1/feedback/updates', undefined, {signal, query, anonymous: true}));
  const items: AnnouncementEntry[] = data.map(({id, content, contentEn, publishedAt, author}) => ({
    id, body: content, bodyEn: contentEn ?? null, author: author?.name || author?.username || 'Touhou Online',
    authorUsername: author?.username, authorImage: author?.image, publishedAt: Date.parse(publishedAt),
  }));
  return {items, nextCursor: pagination.nextCursor};
}
export function usePublishedUpdates(enabled = true) {
  const [page, setPage] = useState<Awaited<ReturnType<typeof fetchPublishedUpdates>>>();
  const [pageCount, setPageCount] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!feedbackInboxEnabled || !enabled) return;
    let pending: AbortController | undefined;
    const refresh = async () => {
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      setLoading(true);
      try {
        // Replace all loaded pages from one fresh cursor chain so deletions also disappear.
        const items: AnnouncementEntry[] = [];
        let cursor: string | undefined;
        let nextCursor: string | null = null;
        for (let index = 0; index < pageCount; index++) {
          const result = await fetchPublishedUpdates(cursor, controller.signal);
          items.push(...result.items);
          nextCursor = result.nextCursor;
          if (!nextCursor) break;
          cursor = nextCursor;
        }
        if (!controller.signal.aborted) {setPage({items, nextCursor}); setError(false);}
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    const update = () => {void refresh();};
    update();
    const dispose = observeMessageUpdates('launcher-announcements-changed', update, 60_000);
    return () => {pending?.abort(); dispose();};
  }, [enabled, pageCount]);
  return {items: page?.items ?? [], nextCursor: page?.nextCursor, loading, error, loadMore: () => setPageCount(count => count + 1)};
}
