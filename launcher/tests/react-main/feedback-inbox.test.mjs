import {afterEach, expect, it, vi} from 'vitest';

afterEach(() => {vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules();});

const id = value => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const reminder = (value, unread = true) => ({id: id(value), postId: id(value + 100), title: 'Feedback',
  username: 'alice', parentContent: null, merged: false, unread, content: 'Reply', author: 'Admin', createdAt: '2026-12-01T00:00:00Z'});

async function fixture(pages, fail = () => false) {
  vi.stubEnv('VITE_ACCOUNTS_ENABLED', 'true');
  vi.stubEnv('VITE_FEEDBACK_INBOX_ENABLED', 'true');
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('location', {origin: 'https://launcher.invalid'});
  const reads = [], queries = [], changes = [];
  let concurrent = 0, maximum = 0;
  window.addEventListener('launcher-feedback-changed', event => changes.push(event instanceof CustomEvent ? event.detail : 'refresh'));
  vi.stubGlobal('fetch', vi.fn(async (input, init = {}) => {
    const url = new URL(String(input), location.origin);
    if (url.pathname === '/api/ready') return Response.json({ready: true});
    expect(url.pathname).toBe('/api/v1/feedback/replies');
    if (init.method === 'POST') {
      const body = JSON.parse(init.body);
      reads.push({post: url.searchParams.get('post'), reply: body.read});
      concurrent++; maximum = Math.max(maximum, concurrent);
      await new Promise(resolve => setTimeout(resolve, 0));
      concurrent--;
      return fail(body.read) ? Response.json({code: 'FEEDBACK_REQUEST_FAILED'}, {status: 500}) : Response.json({ok: true});
    }
    const cursor = url.searchParams.get('cursor') ?? '';
    queries.push(cursor);
    return Response.json(pages[cursor]);
  }));
  const service = await import('../../app/services/feedback-inbox.ts');
  return {...service, reads, queries, changes, maximum: () => maximum};
}

it('acknowledges all existing reply pages once with bounded writes and immediate badge clearing', async () => {
  const first = {items: [reminder(1), reminder(2, false)], nextCursor: 'older'};
  const older = {items: Array.from({length: 7}, (_, index) => reminder(index + 3)), nextCursor: null};
  const f = await fixture({'': first, older});
  const result = f.markFeedbackRepliesRead(first);
  expect(f.markFeedbackRepliesRead()).toBe(result);
  expect(f.changes).toEqual([0]);
  expect([...(await result)].sort()).toEqual([id(1), ...older.items.map(item => item.id)].sort());
  expect(f.queries).toEqual(['older']);
  expect(f.reads).toHaveLength(8);
  expect(f.reads.every(({post, reply}) => [first, older].flatMap(page => page.items).some(item => item.postId === post && item.id === reply))).toBe(true);
  expect(f.maximum()).toBeLessThanOrEqual(4);
  expect(f.changes).toEqual([0, 0]);
});

it('restores the server unread count after a failed acknowledgement and permits retry', async () => {
  let failing = true;
  const page = {items: [reminder(1)], nextCursor: null};
  const f = await fixture({'': page}, () => failing);
  await expect(f.markFeedbackRepliesRead()).rejects.toMatchObject({code: 'FEEDBACK_REQUEST_FAILED'});
  expect(f.changes).toEqual([0, 'refresh']);
  failing = false;
  await expect(f.markFeedbackRepliesRead()).resolves.toEqual(new Set([id(1)]));
  expect(f.changes).toEqual([0, 'refresh', 0, 0]);
});
