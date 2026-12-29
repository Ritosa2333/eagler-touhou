/** Main app.mts3114–3153 decision contract, plain-store adapter coverage. */
import {test} from 'vitest';
import assert from 'node:assert/strict';
import {createDecisionStore} from '../../app/models/decisions.ts';

test('one pending main decision: a second request cancels without replacing it', async () => {
  const store = createDecisionStore();
  const first = store.askDecision({message: 'original', secondaryText: 'background'});
  const snapshot = store.getSnapshot();
  assert.equal(await store.askDecision({message: 'new'}), 'cancel');
  assert.equal(store.getSnapshot(), snapshot);
  store.resolve('secondary');
  assert.equal(await first, 'secondary');
  assert.equal(store.getSnapshot(), null);
});
test('confirmation resolves true only for the original confirm choice', async () => {
  for (const choice of ['confirm', 'cancel', 'secondary']) {
    const store = createDecisionStore(), result = store.askConfirmation({message: choice});
    store.resolve(choice);
    assert.equal(await result, choice === 'confirm');
  }
});
test('a finished game waits for an explicit acknowledgement on the existing decision surface', async () => {
  const store = createDecisionStore(), controller = new AbortController();
  const first = store.askDecision({message: 'First'});
  const acknowledged = store.acknowledge({message: 'Game saved'}, controller.signal);
  assert.equal(store.getSnapshot().message, 'First');
  store.resolve('secondary');
  assert.equal(await first, 'secondary');
  const prompt = store.getSnapshot();
  assert.equal(prompt.message, 'Game saved');
  assert.equal(prompt.hideCancel, true);
  store.resolve('cancel');
  await Promise.resolve();
  assert.equal(store.getSnapshot().message, 'Game saved');
  assert.notEqual(store.getSnapshot().requestId, prompt.requestId);
  store.resolve('confirm');
  assert.equal(await acknowledged, true);
  assert.equal(store.getSnapshot(), null);
});
test('a queued acknowledgement is bound to its writer, including during navigation or teardown', async () => {
  for (const action of ['abort','dispose','answer']) {
    const store = createDecisionStore(), controller = new AbortController();
    store.setNavigationDecisionOpen(true);
    const result = store.acknowledge({message: 'Quit'}, controller.signal);
    assert.equal(store.getSnapshot(), null);
    if (action === 'abort') controller.abort();
    if (action === 'dispose') store.dispose();
    store.setNavigationDecisionOpen(false);
    await Promise.resolve();
    if (action === 'answer') {
      assert.equal(store.getSnapshot().message, 'Quit');
      store.resolve('confirm');
    }
    assert.equal(await result, action === 'answer');
    assert.equal(store.getSnapshot(), null);
  }
});
test('only the accepted request can cancel its own confirmation', async () => {
  const store = createDecisionStore();
  const first = new AbortController(), refused = new AbortController();
  const answer = store.askConfirmation({message: 'First'}, first.signal);
  assert.equal(await store.askConfirmation({message: 'Second'}, refused.signal), false);
  refused.abort();
  assert.equal(store.getSnapshot()?.message, 'First');
  first.abort();
  assert.equal(store.getSnapshot(), null);
  assert.equal(await answer, false);
  assert.equal(await store.askConfirmation({}, first.signal), false);

  const resolved = new AbortController();
  const done = store.askConfirmation({}, resolved.signal);
  store.resolve('confirm');
  const next = store.askDecision({message: 'Next'});
  resolved.abort();
  assert.equal(store.getSnapshot()?.message, 'Next');
  assert.equal(await done, true);
  store.resolve('confirm');
  assert.equal(await next, 'confirm');
});

test('navigation discard uses the same decision surface rather than queuing another prompt', async () => {
  const store = createDecisionStore();
  store.setNavigationDecisionOpen(true);
  assert.equal(await store.askDecision(), 'cancel');
  assert.equal(store.getSnapshot(), null);
  store.setNavigationDecisionOpen(false);
  const result = store.askDecision();
  store.resolve('confirm');
  assert.equal(await result, 'confirm');
});
test('dispose settles the outstanding promise as cancel and notifies once', async () => {
  const store = createDecisionStore(), snapshots = [];
  store.subscribe(() => snapshots.push(store.getSnapshot()));
  const result = store.askDecision();
  store.dispose();
  assert.equal(await result, 'cancel');
  assert.equal(snapshots.length, 2);
  assert.equal(snapshots[1], null);
});

test('disposed decisions reject late async requests without reopening or leaving a pending promise', async () => {
  const store = createDecisionStore(), snapshots = [];
  store.subscribe(() => snapshots.push(store.getSnapshot()));
  const original = store.askDecision({message: 'Original warning'});
  store.dispose();
  assert.equal(await original, 'cancel');
  const late = store.askDecision({message: 'Late async warning', confirmText: 'Use it'});
  assert.equal(store.getSnapshot(), null, 'teardown is terminal for the shared presentation owner');
  assert.equal(await late, 'cancel');
  assert.equal(await store.askConfirmation({message: 'Late destructive action', tone: 'danger'}), false);
  store.resolve('confirm'); store.dispose();
  assert.equal(store.getSnapshot(), null); assert.equal(snapshots.length, 2);
});

test('disposal rejects a reentrant warning requested by its cancellation subscriber', async () => {
  const store = createDecisionStore(); let reentrant;
  store.subscribe(() => {
    if (!store.getSnapshot()) reentrant = store.askDecision({message: 'Cancellation subscriber warning'});
  });
  const original = store.askDecision({message: 'Original warning'});
  store.dispose();
  assert.equal(await original, 'cancel');
  assert.equal(store.getSnapshot(), null, 'a cancellation notification cannot resurrect the surface');
  assert.equal(await reentrant, 'cancel');
});

test('text input shares the decision owner, preserves empty values and releases on cancel/disposal', async () => {
  const store = createDecisionStore(), options = {input: {label: 'File name', defaultValue: 'th10_01.rpy'}};
  const first = store.askText(options), snapshot = store.getSnapshot();
  assert.equal(await store.askText(options), null);
  assert.equal(store.getSnapshot(), snapshot);
  store.resolve('confirm', ''); assert.equal(await first, '');
  const cancelled = store.askText(options); store.resolve('cancel', 'ignored'); assert.equal(await cancelled, null);
  const disposed = store.askText(options); store.dispose(); assert.equal(await disposed, null);
  assert.equal(await store.askText(options), null);
});
