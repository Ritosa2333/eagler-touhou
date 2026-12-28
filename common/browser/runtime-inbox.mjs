// Live input stays synchronous. Queue background saves with the file and lifecycle commands.
export function installRuntimeInbox(target, host, {
  protocol, game, epoch, origin, initialized, command, error, immediateTouch = false,
}) {
  let pending = Promise.resolve();
  function enqueue(task) {
    pending = pending.then(task).catch(error);
  }

  async function dispatch(message) {
    const {request} = message;
    try {
      const result = await command(message);
      if (typeof request === 'string') {
        host.postMessage({protocol, game, epoch, request, ok: true, ...result}, origin);
      }
    } catch (reason) {
      if (typeof request === 'string') {
        host.postMessage({protocol, game, epoch, request, ok: false, error: String(reason), errno: reason?.errno}, origin);
      } else error(reason);
    }
  }

  if (Number.isSafeInteger(epoch) && epoch > 0) {
    target.addEventListener('message', event => {
      const message = event.data;
      if (event.source !== host || event.origin !== origin || message?.protocol !== protocol ||
          message.game !== game || message.epoch !== epoch || typeof message.command !== 'string') return;
      const name = message.command;
      if (name === 'keyboard' || name === 'keyboard-clear' ||
          (immediateTouch && (name === 'direct-touch' || name === 'touch-controls' || name === 'touch-cancel'))) {
        void dispatch(message);
        return;
      }
      enqueue(async () => {
        if (await initialized() !== false) await dispatch(message);
      });
    });
  }
  return enqueue;
}
