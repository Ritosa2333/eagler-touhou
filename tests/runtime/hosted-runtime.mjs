import assert from 'node:assert/strict';

export function hostedRuntime(game) {
  const window = new EventTarget();
  const epoch = 8;
  const location = new URL('https://test.invalid/?runtimeEpoch=' + epoch + '&runtimeVariant=multiplayer');
  const ready = Promise.withResolvers();
  const replies = new Map();
  const events = [];
  const parent = {
    postMessage(message) {
      if (message.event === 'ready') ready.resolve();
      if (message.event === 'error') ready.reject(new Error(message.error));
      if (message.event) events.push(message);
      replies.get(message.request)?.(message);
    },
  };
  if (['th11','th15','th17','th20'].includes(game)) {
    location.searchParams.set('saveOwner','1');
    const owner = new AbortController();
    parent.__eaglerSoloSaveSignalV1 = parent.__eaglerRoomSaveSignalV1 =
      (id, session) => id === game && session === epoch ? owner.signal : null;
  }
  async function send(command, fields = {}, expected = true) {
    const request = String(replies.size);
    const reply = Promise.withResolvers();
    replies.set(request, reply.resolve);
    const data = {protocol: 'eagler-touhou/1', game, epoch, request, command, ...fields};
    window.dispatchEvent(Object.assign(new Event('message'), {source: parent, origin: location.origin, data}));
    if (data.epoch !== epoch) {
      const response = await Promise.race([reply.promise, new Promise(resolve => setImmediate(resolve))]);
      assert.equal(response, undefined, 'Ignore a message from an earlier runtime');
      return;
    }
    const response = await reply.promise;
    assert.equal(response.ok, expected, response.error);
    return response;
  }
  return {window, parent, location, events, ready: ready.promise, send};
}
